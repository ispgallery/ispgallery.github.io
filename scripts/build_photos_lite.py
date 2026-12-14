#!/usr/bin/env python3
"""Build data/photos-lite.json: { "<brand>/<model-slug>": photoCount } for
every model with at least one photo, from the per-brand data files.

The shell uses it for the "Has photos" route-filter chip before a brand
file is opened. gallery_split.py regenerates the same file on every split;
this script exists so it can also be rebuilt standalone:

    python3 scripts/build_photos_lite.py
"""
import glob
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SKIP = {"index.json", "search.json", "routes-lite.json", "photos-lite.json", "duplicates.json", "chips.json"}


def main():
    plite = {}
    for path in sorted(glob.glob(os.path.join(DATA, "*.json"))):
        base = os.path.basename(path)
        if base in SKIP:
            continue
        brand = base[:-5]
        with open(path) as f:
            data = json.load(f)
        for mid, cats in (data.get("photos") or {}).items():
            n = sum(len(v) for v in cats.values())
            if n:
                plite[f"{brand}/{mid}"] = n
    out = os.path.join(DATA, "photos-lite.json")
    with open(out, "w") as f:
        json.dump(plite, f, separators=(",", ":"), sort_keys=True)
    print(f"wrote {out}: {len(plite)} models with photos")


if __name__ == "__main__":
    main()
