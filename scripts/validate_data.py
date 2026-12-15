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
SKIP_FILES = {"index.json", "search.json", "routes-lite.json",
              "photos-lite.json", "duplicates.json", "chips.json", "coverage.json"}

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


# Confirmed-legit cross-listings (verified 2026-12-08): models whose name
# starts with another brand's name but are correctly filed - sub-brand and
# licence relationships (Alcatel<->TCL, Black Shark/Xiaomi, Lenovo/Motorola),
# brands' own product lines that reuse a word (BLU Vivo, Doogee/Nubia Blade,
# Cubot Nova), carrier-branded listings, and source-faithful Chimera group
# entries (Stylo "Pixel Watch 2"). The validator reports these separately
# and does not fail on them.
ALLOWLIST = {
    ('alcatel', 'tcl'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('alcatel', 'tcl-lx'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('blu', 'vivo-8'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('blu', 'vivo-one'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('blu', 'vivo-one-plus'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('blu', 'vivo-x'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('blu', 'vivo-xi'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('blu', 'vivo-xi-plus'): "BLU's own Vivo product line (BLU Vivo series), not the vivo brand",
    ('cubot', 'nova'): "Cubot Nova is Cubot's own real model (2018); Nova is not Huawei-exclusive",
    ('doogee', 'blade-10'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-10-energy'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-10-max'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-10-power'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-10-ultra'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-10-ultra-energy'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-20'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-20-pro'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('doogee', 'blade-20-ultra'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('lenovo', 'moto-tab'): 'Lenovo owns Motorola; Chimera cross-lists shared Lenovo/Moto models under both',
    ('motorola', 'lenovo-k10'): 'Lenovo owns Motorola; Chimera cross-lists shared Lenovo/Moto models under both',
    ('motorola', 'lenovo-k12'): 'Lenovo owns Motorola; Chimera cross-lists shared Lenovo/Moto models under both',
    ('motorola', 'lenovo-k13'): 'Lenovo owns Motorola; Chimera cross-lists shared Lenovo/Moto models under both',
    ('nubia', 'blade-a36-pro'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('nubia', 'blade-a56'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('nubia', 'blade-a75-5g-s'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('nubia', 'blade-v70'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('orange', 'alcatel-3'): 'carrier-branded listing of an Alcatel model, as Chimera files it',
    ('sbm', 'blade-a521'): "this brand's own Blade model line (ZTE-family / own series), not a ZTE filing error",
    ('stylo', 'pixel-watch-2'): "Chimera's own Stylo group lists this Pixel Watch 2 (UNISOC route) - a white-label watch in that group, not Google's Qualcomm watch; filed as the source lists it",
    ('tcl', 'alcatel-1'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1-2021'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1-2022'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1b'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1c'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1s'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1s-2020'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1v'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1v-2020'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1x'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-1x-2019'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3l'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3l-2020'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3t-10'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3t-8'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-3x'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-5'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-5085c'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-5v'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-5x'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-a30'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-a31-pro'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-apprise'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-axel'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-idol-4'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-joy-tab'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-joy-tab-kids'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-lumos'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-onetouch-pop-3-5-5'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'alcatel-volta'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'onetouch-pixi-3-7'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'onetouch-pixi-3-8'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('tcl', 'onetouch-pop-3-5'): "Alcatel is TCL's licensed brand; Chimera cross-lists their shared models under both",
    ('xiaomi', 'xiaomi-black-shark-2-pro'): "Black Shark is Xiaomi's gaming sub-brand line",
    ('xiaomi', 'xiaomi-black-shark-3'): "Black Shark is Xiaomi's gaming sub-brand line",
    ('xiaomi', 'xiaomi-black-shark-4'): "Black Shark is Xiaomi's gaming sub-brand line",
    ('xiaomi', 'xiaomi-redmi-k30s-ultra-mi-10t-pro'): 'verified legitimate cross-listing (checked 2026-12-08)',
    ('xiaomi', 'xiaomi-redmi-note-8t'): 'verified legitimate cross-listing (checked 2026-12-08)',
    ('zte', 'zte-nubia'): 'verified legitimate cross-listing (checked 2026-12-08)',
}


def check_index_counts():
    """index.json model/series totals must match the brand files.

    Home and the brand tiles read these numbers before a brand file is
    opened. The external splitter has shipped stale totals (home said
    7,033 while the brand files held 7,076).
    """
    with open(os.path.join(DATA, "index.json")) as fh:
        idx = json.load(fh)
    problems = []
    listed = set()
    for b in idx.get("brands") or []:
        bid = b.get("id")
        listed.add(bid)
        path = os.path.join(DATA, bid + ".json")
        if not os.path.isfile(path):
            problems.append(f"{bid}: listed in index.json but data/{bid}.json is missing")
            continue
        with open(path) as fh:
            d = json.load(fh)
        series = d["brand"]["series"]
        n = sum(len(s["models"]) for s in series)
        if b.get("models") != n:
            problems.append(f"{bid}: index models {b.get('models')} != {n} in data/{bid}.json")
        if b.get("series") != len(series):
            problems.append(f"{bid}: index series {b.get('series')} != {len(series)} in data/{bid}.json")
    for fn in sorted(os.listdir(DATA)):
        if not fn.endswith(".json") or fn in SKIP_FILES:
            continue
        bid = fn[:-5]
        if bid not in listed:
            problems.append(f"{bid}: data/{fn} is not listed in index.json")
    return problems


def check_mids():
    """Every referenced photo needs the mid-size file the model page requests."""
    missing = []
    for fn in sorted(os.listdir(DATA)):
        if not fn.endswith(".json") or fn in SKIP_FILES:
            continue
        with open(os.path.join(DATA, fn)) as fh:
            d = json.load(fh)
        for cats in (d.get("photos") or {}).values():
            for arr in cats.values():
                for ph in arr:
                    src = ph.get("src") or ""
                    stem = os.path.splitext(os.path.basename(src))[0]
                    if not stem:
                        continue
                    mid = os.path.join(ROOT, "photos", "mid", stem + ".webp")
                    if not os.path.isfile(mid):
                        missing.append(src)
    # Same file can be referenced twice; report unique stems.
    uniq = sorted(set(missing))
    return uniq


def main():
    misfiled, allowed = [], []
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
                    entry = (brand_id, m["id"], m["name"], PREFIX_OWNER[key])
                    if (brand_id, m["id"]) in ALLOWLIST:
                        allowed.append(entry)
                    else:
                        misfiled.append(entry)
    print(f"models scanned: {total}")
    print(f"\nALLOWLISTED CROSS-LISTINGS ({len(allowed)}, verified legit):")
    for brand, slug, name, owner in allowed:
        print(f"  {brand} / {slug} ({name}) -> name suggests: {owner} [allowlisted]")

    print(f"\nMIS-FILED MODELS ({len(misfiled)}):")
    for brand_id, mid, name, owner in sorted(misfiled):
        print(f"  {brand_id}/{mid}  \"{name}\" -> belongs to {owner}")
    collisions = {k: v for k, v in by_slug.items() if len(v) > 1}
    print(f"\nSLUG COLLISIONS ({len(collisions)} slugs in >1 brand):")
    for slug in sorted(collisions):
        print(f"  {slug}: {', '.join(sorted(collisions[slug]))}")

    count_problems = check_index_counts()
    print(f"\nINDEX COUNTS ({len(count_problems)} mismatches):")
    for line in count_problems:
        print(f"  {line}")

    missing_mids = check_mids()
    print(f"\nMISSING MIDS ({len(missing_mids)}):")
    for src in missing_mids[:20]:
        print(f"  {src}")
    if len(missing_mids) > 20:
        print(f"  … and {len(missing_mids) - 20} more")

    return 1 if (misfiled or count_problems or missing_mids) else 0


if __name__ == "__main__":
    sys.exit(main())
