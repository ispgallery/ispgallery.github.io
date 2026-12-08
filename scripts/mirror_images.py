#!/usr/bin/env python3
"""Mirror hotlinked gallery photos into the repo (Task 1b — DO NOT RUN the
real mirror until the repo owner confirms permission to rehost egsmtool
content; only --dry-run has been run so far).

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
  python3 scripts/mirror_images.py             # real mirror (needs permission)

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
SKIP_FILES = {"index.json", "search.json", "routes-lite.json"}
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


def mirror(per_file, by_url):
    from PIL import Image
    import io
    os.makedirs(OUT_DIR, exist_ok=True)
    failures = []
    done = 0
    for url in sorted(by_url):
        name = local_name(url)
        out = os.path.join(OUT_DIR, name + ".webp")
        rel = f"photos/remote/{name}.webp"
        if os.path.exists(out):
            for p in by_url[url]:
                p["src"] = rel
            done += 1
            continue
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            im.save(out, "WEBP", quality=80)
            for p in by_url[url]:
                p["src"] = rel
            done += 1
        except Exception as e:  # noqa: BLE001 - log and continue
            failures.append(f"{url}\t{e}")
    for path, photos in per_file.items():
        with open(path) as fh:
            d = json.load(fh)
        d["photos"] = photos
        with open(path, "w") as fh:
            json.dump(d, fh, separators=(",", ":"), ensure_ascii=False)
    with open(FAIL_LOG, "w") as fh:
        fh.write("\n".join(failures))
    print(f"mirrored: {done} | failed: {len(failures)} (see {FAIL_LOG})")
    return 0 if not failures else 1


def main():
    per_file, by_url = collect()
    if "--dry-run" in sys.argv:
        return dry_run(by_url)
    return mirror(per_file, by_url)


if __name__ == "__main__":
    sys.exit(main())
