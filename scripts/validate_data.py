#!/usr/bin/env python3
"""Validate gallery data for mis-filed models (Task 2).

Flags any model whose NAME starts with a name-prefix that belongs to a
different brand (e.g. a model named "Galaxy ..." filed under Acer — Galaxy
is Samsung's line). Also reports model slugs that exist under more than
one brand (slug collisions).

Usage: python3 scripts/validate_data.py
Exit code: 0 when clean, 1 when any mis-filed model is found.
"""
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SKIP_FILES = {"index.json", "search.json", "routes-lite.json"}

# Model-name prefix -> brand id that owns that line. Only prefixes that
# unambiguously belong to one brand are listed.
PREFIX_OWNER = {
    "galaxy": "samsung",
    "onetouch": "alcatel",
    "alcatel": "alcatel",
    "xperia": "sony",
    "pixel": "google-pixel",
    "redmi": "redmi",
    "poco": "xiaomi",
    "iphone": "apple",
    "ipad": "apple",
    "lumia": "nokia",
    "aquaris": "bq",
    "enjoy": "huawei",
    "mate": "huawei",
    "nova": "huawei",
    "honor": "honor",
    "realme": "realme",
    "infinix": "infinix",
    "tecno": "tecno",
    "itel": "itel",
    "oppo": "oppo",
    "vivo": "vivo",
    "oneplus": "oneplus",
    "motorola": "motorola",
    "moto": "motorola",
    "nokia": "nokia",
    "zte": "zte",
    "blade": "zte",
    "axon": "zte",
    " nubia": "nubia",
    "black shark": "blackshark",
    "blackshark": "blackshark",
    "rog phone": "asus",
    "zenfone": "asus",
    "ulefone": "ulefone",
    "doogee": "doogee",
    "cubot": "cubot",
    "oukitel": "oukitel",
    "blackview": "blackview",
    "umidigi": "umidigi",
    "wiko": "wiko",
    "tcl": "tcl",
    "hisense": "hisense",
    "lenovo": "lenovo",
    "legion": "lenovo",
    "meizu": "meizu",
    "gionee": "gionee",
    "coolpad": "coolpad",
    "micromax": "micromax",
    "lava": "lava",
    "walton": "walton",
    "symphony": "symphony",
    "huawei": "huawei",
    "samsung": "samsung",
}


def first_word_key(name):
    n = name.strip().lower()
    for prefix in sorted(PREFIX_OWNER, key=len, reverse=True):
        p = prefix.strip()
        if n == p or n.startswith(p + " ") or n.startswith(p + "-"):
            return prefix
    return None


def main():
    misfiled = []
    by_slug = defaultdict(set)
    total = 0
    for fn in sorted(os.listdir(DATA)):
        if not fn.endswith(".json") or fn in SKIP_FILES:
            continue
        brand_id = fn[:-5]
        with open(os.path.join(DATA, fn)) as fh:
            d = json.load(fh)
        for s in d["brand"]["series"]:
            for m in s["models"]:
                total += 1
                by_slug[m["id"]].add(brand_id)
                key = first_word_key(m["name"])
                if key and PREFIX_OWNER[key] != brand_id:
                    misfiled.append((brand_id, m["id"], m["name"],
                                     PREFIX_OWNER[key]))
    print(f"models scanned: {total}")
    print(f"\nMIS-FILED MODELS ({len(misfiled)}):")
    for brand_id, mid, name, owner in sorted(misfiled):
        print(f"  {brand_id}/{mid}  \"{name}\" -> belongs to {owner}")
    collisions = {k: v for k, v in by_slug.items() if len(v) > 1}
    print(f"\nSLUG COLLISIONS ({len(collisions)} slugs in >1 brand):")
    for slug in sorted(collisions):
        print(f"  {slug}: {', '.join(sorted(collisions[slug]))}")
    return 1 if misfiled else 0


if __name__ == "__main__":
    sys.exit(main())
