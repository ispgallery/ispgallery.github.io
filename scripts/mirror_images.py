#!/usr/bin/env python3
"""Mirror hotlinked gallery photos into the repo (Task 1b; rehost
permission from egsmtool confirmed by the repo owner 2026-12-08).

What it does (real run):
  - Scans data/<brand>.json photo objects for remote (http...) srcs.
  - Downloads each unique URL once into photos/remote/<id>.<ext>, where <id>
    is the numeric id in an egsmtool /image/<id> URL, else a short hash of
    the URL.
  - Converts every download to WebP (quality 80) -> photos/remote/<id>.webp.
  - Rewrites the src in the brand JSON files to the local path.
  - Skips files already mirrored; failures are logged to
    scripts/mirror-failures.log and their srcs are left untouched.

Usage:
  python3 scripts/mirror_images.py --dry-run   # count + size estimate only
  python3 scripts/mirror_images.py             # real mirror (all images)
  python3 scripts/mirror_images.py --offset 0 --limit 200   # one batch slice

Politeness: sequential requests (below the 2-concurrent cap), a short delay
between downloads, and up to 3 retries with backoff per image. Only the
photo's src changes; the source/credit field is kept as-is.

Requires: Pillow (pip install pillow). Network access for downloads.
"""
import concurrent.futures
import hashlib
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT_DIR = os.path.join(ROOT, "photos", "remote")
FAIL_LOG = os.path.join(ROOT, "scripts", "mirror-failures.log")
SKIP_FILES = {"index.json", "search.json", "routes-lite.json", "photos-lite.json", "duplicates.json", "chips.json"}
UA = {"User-Agent": "Mozilla/5.0 (isp-gallery mirror script)"}


def brand_files():
    return [os.path.join(DATA, f) for f in sorted(os.listdir(DATA))
            if f.endswith(".json") and f not in SKIP_FILES]


def collect():
    """Return (per-file photo objects, {url: [photo dicts]}) for remote srcs."""
    per_file = {}
    by_url = {}
    for path in brand_files():
        with open(path) as fh:
            d = json.load(fh)
        photos = d.get("photos") or {}
        per_file[path] = photos
        for cats in photos.values():
            for arr in cats.values():
                for p in arr:
                    src = p.get("src") or ""
                    if src.startswith("http"):
                        by_url.setdefault(src, []).append(p)
    return per_file, by_url


def local_name(url):
    import re
    m = re.search(r"/image/(\d+)", url)
    if m:
        return m.group(1)
    return "u" + hashlib.sha1(url.encode()).hexdigest()[:12]


def head_size(url):
    try:
        req = urllib.request.Request(url, method="HEAD", headers=UA)
        with urllib.request.urlopen(req, timeout=8) as r:
            n = r.headers.get("Content-Length")
            return int(n) if n else None
    except Exception:
        return None


def dry_run(by_url):
    urls = sorted(by_url)
    print(f"unique remote images: {len(urls)}")
    print(f"photo objects referencing them: {sum(len(v) for v in by_url.values())}")
    known, unknown = 0, 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        for url, size in zip(urls, ex.map(head_size, urls)):
            if size:
                known += size
            else:
                unknown += 1
    got = len(urls) - unknown
    if got:
        avg = known / got
        est = avg * len(urls)
        print(f"HEAD answered for {got}/{len(urls)} images, total {known/1e6:.1f} MB")
        print(f"average size {avg/1024:.0f} KB -> estimated full total ~{est/1e6:.1f} MB")
        print("WebP q80 typically lands at 40-70% of the JPEG size, so the "
              "mirrored set will likely be noticeably smaller.")
    else:
        print("No HEAD request succeeded (host may block HEAD); "
              "size estimate unavailable.")
    return 0


def fetch(url):
    """Download with up to 3 retries and exponential backoff. The body is
    read in chunks against a hard 25s deadline: a slow-drip response that
    never finishes must fail and be logged, not hang the run."""
    import time
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=15) as r:
                chunks, got, t0 = [], 0, time.time()
                while True:
                    chunk = r.read(65536)
                    if not chunk:
                        break
                    chunks.append(chunk)
                    got += len(chunk)
                    if time.time() - t0 > 25:
                        raise TimeoutError(f"download exceeded 25s ({got} bytes)")
                return b"".join(chunks)
        except Exception as e:  # noqa: BLE001 - retry, then report
            last = e
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise last


def mirror(per_file, by_url, offset=0, limit=None):
    from PIL import Image
    import io
    import time
    os.makedirs(OUT_DIR, exist_ok=True)
    urls = sorted(by_url)
    todo = set(urls[offset:offset + limit] if limit else urls[offset:])
    failures = []
    done = 0
    for url in urls:
        name = local_name(url)
        out = os.path.join(OUT_DIR, name + ".webp")
        rel = f"photos/remote/{name}.webp"
        if os.path.exists(out):
            for p in by_url[url]:
                p["src"] = rel
            done += 1
            continue
        if url not in todo:
            continue
        try:
            raw = fetch(url)
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            quality = 80
            im.save(out, "WEBP", quality=quality)
            while os.path.getsize(out) > 5 * 1024 * 1024 and quality > 30:
                quality -= 15
                im.save(out, "WEBP", quality=quality)
            for p in by_url[url]:
                p["src"] = rel
            done += 1
        except Exception as e:  # noqa: BLE001 - log and continue
            failures.append(f"{url}\t{e}")
        time.sleep(0.35)  # be polite to the host
    for path, photos in per_file.items():
        with open(path) as fh:
            d = json.load(fh)
        d["photos"] = photos
        with open(path, "w") as fh:
            json.dump(d, fh, separators=(",", ":"), ensure_ascii=False)
    with open(FAIL_LOG, "a") as fh:
        for f in failures:
            fh.write(f + "\n")
    print(f"mirrored total so far: {done} | failed this run: {len(failures)} "
          f"(see {FAIL_LOG})")
    return 0 if not failures else 1


def main():
    per_file, by_url = collect()
    if "--dry-run" in sys.argv:
        return dry_run(by_url)
    args = sys.argv[1:]
    offset = int(args[args.index("--offset") + 1]) if "--offset" in args else 0
    limit = int(args[args.index("--limit") + 1]) if "--limit" in args else None
    return mirror(per_file, by_url, offset, limit)


if __name__ == "__main__":
    sys.exit(main())
