#!/usr/bin/env python3
"""Find byte-identical photos inside the same model + category.

Hashes every file under photos/ and photos/remote/ (md5), then walks the
per-brand data files: within one model's one category list, any photo
whose file hash was already seen earlier in that same list is a duplicate
card. Writes data/duplicates.json with the render-time skip list:

    { "dupes": ["<brand>/<model>|<category>|<src>", ...] }

The shell (index.html) skips those entries in photosOf(), so each image
shows once per category without hand-editing the brand JSON files.
Re-run after any photo data change:

    python3 scripts/find_duplicate_photos.py
"""
import glob
import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SKIP = {"index.json", "search.json", "routes-lite.json", "photos-lite.json", "duplicates.json", "chips.json"}


def md5_of(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    hashes = {}
    for base in (os.path.join(ROOT, "photos"), os.path.join(ROOT, "photos", "remote")):
        for name in sorted(os.listdir(base)):
            p = os.path.join(base, name)
            if os.path.isfile(p):
                hashes[os.path.relpath(p, ROOT)] = md5_of(p)

    dupes = []
    groups = 0
    for path in sorted(glob.glob(os.path.join(DATA, "*.json"))):
        base = os.path.basename(path)
        if base in SKIP:
            continue
        brand = base[:-5]
        with open(path) as f:
            data = json.load(f)
        for mid, cats in (data.get("photos") or {}).items():
            for cat, arr in cats.items():
                seen = {}
                local = []
                for photo in arr:
                    digest = hashes.get(photo["src"])
                    if digest is None:
                        continue
                    if digest in seen:
                        local.append(f"{brand}/{mid}|{cat}|{photo['src']}")
                    else:
                        seen[digest] = photo["src"]
                if local:
                    groups += 1
                    dupes.extend(local)
                    print(f"{brand}/{mid} [{cat}]: {len(arr)} photos, {len(local)} duplicate(s)")

    out = os.path.join(DATA, "duplicates.json")
    with open(out, "w") as f:
        json.dump({"dupes": sorted(dupes)}, f, separators=(",", ":"), indent=1)
    print(f"\n{groups} model+category lists with duplicates; {len(dupes)} duplicate cards -> {out}")


if __name__ == "__main__":
    main()
