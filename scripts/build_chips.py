#!/usr/bin/env python3
"""Build data/chips.json: chipset family (and an exact name, when one is
actually recorded) for each model, plus per-code families where codes differ.

Family is inferred ONLY from route mode strings already in the brand JSON.
A mode is read as a list of words. These words are unambiguous, and they
match the legend in index.html (EDL/Diag/Firehose = Qualcomm emergency
download, BROM/Preloader/MTK/Meta = MediaTek, UNISOC = Unisoc, EUB = Exynos):

    edl, firehose -> qualcomm
    brom, preloader, mtk, meta -> mediatek
    unisoc -> unisoc
    eub -> exynos

"Diag" is NOT a family signal on its own. UnlockTool uses "Diag" for Unisoc
phones as well as Qualcomm ones, so a model whose only signal is "Diag" has no
badge. It still sits next to EDL or Firehose on Qualcomm models, where it adds
nothing the stronger word has not already said.

Anything else (Download Mode, Test Point, Modem, Fastboot, ADB, …) assigns
no family. A mode string that names two families ("EDL / MTK", "UNISOC / MTK")
is mixed. A model whose modes resolve to zero families or to more than one
is unknown: it gets no badge and matches no chipset filter.

When the codes outvote the model-level label (it is not among the most common
families the codes point to), the label is contradicted by the codes. The
codes then decide: a family held by a strict majority of the codes that have a signal
wins; with no such majority the model is unknown. A label that is one of the
top families among the codes (including a tie) is kept: the differing codes are
stored as per-code splits, as for Galaxy A12.

Exact chip names are NOT guessed and NOT looked up from memory. The only
names written here are literal names found in route notes in this repo:

    xiaomi.json routes for xiaomi-pad-7-ultra and xiaomi-pad-7s-pro-12-5:
    "Xiaomi Xring O1 chip, not Qualcomm." -> family xring, name "Xring O1".
    That note also blocks a Qualcomm inference for those models.

Per-code families come from vdetail (chimera.modes, tsm.mode, eub, comm.mode).
The model family stays what the model-level modes say. A code is stored only
when its own modes resolve to a different family (Galaxy A12 is MediaTek, but
SM-A127F / SM-A127M are Exynos). Codes overturn a clean model-level family
only in the contradiction case above. If the model-level modes have no signal
and do not conflict, and every code that has a signal agrees, the model takes that
family. A model-level mix ("EDL" and "BROM", or "EDL / MTK") stays unknown.

    python3 scripts/build_chips.py
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "chips.json")
SKIP = {
    "index.json", "search.json", "routes-lite.json", "photos-lite.json",
    "duplicates.json", "chips.json",
}

# Whole-word signals only. "modem" must not match "meta"; "download" is not a family.
TOKEN = {
    "edl": "qualcomm",
    "firehose": "qualcomm",
    "brom": "mediatek",
    "preloader": "mediatek",
    "mtk": "mediatek",
    "meta": "mediatek",
    "unisoc": "unisoc",
    "eub": "exynos",
}

# Models whose family is forced to unknown because the source data is known to
# be wrong for them (checked by hand against the real phone).
FORCE_UNKNOWN = {
    # Fujitsu Disney Mobile F-08D (Qualcomm). The route and its BLAZE code
    # (MTK + UNISOC) belong to a different, mismatched phone.
    "qsmart/disney-mobile-f-08d",
}

# Words that are read but never decide a family alone (see the module docstring).
WEAK = {"diag"}

# Display order. A family is omitted from the file when nothing maps to it
# (Kirin has no unambiguous mode, so it is not invented here).
FAMILY_ORDER = [
    ("mediatek", "MediaTek"),
    ("qualcomm", "Qualcomm"),
    ("exynos", "Exynos"),
    ("unisoc", "Unisoc"),
    ("kirin", "Kirin"),
    ("xring", "Xring"),
]

WORD = re.compile(r"[a-z0-9]+")
XRING_O1 = re.compile(r"\bxring\s+o1\b", re.I)


def families_in(text):
    """Set of families named by one mode string. Empty if none."""
    if not text:
        return set()
    return {TOKEN[w] for w in WORD.findall(str(text).lower()) if w in TOKEN}


def classify(texts):
    """One family, or None when there is no signal or the signals conflict.

    A single string that names two families ("EDL / MTK") is mixed on its own.
    """
    found = set()
    for text in texts:
        fams = families_in(text)
        if len(fams) > 1:
            return None
        found |= fams
    if len(found) == 1:
        return next(iter(found))
    return None


def model_modes(route):
    if not isinstance(route, dict):
        return []
    texts = []
    if route.get("mode"):
        texts.append(route["mode"])
    for alt in route.get("alts") or []:
        if isinstance(alt, dict) and alt.get("mode"):
            texts.append(alt["mode"])
    return texts


def code_modes(det):
    if not isinstance(det, dict):
        return []
    texts = []
    chimera = det.get("chimera") or {}
    if isinstance(chimera, dict):
        texts.extend(chimera.get("modes") or [])
    tsm = det.get("tsm") or {}
    if isinstance(tsm, dict) and tsm.get("mode"):
        texts.append(tsm["mode"])
    if det.get("eub"):
        texts.append("EUB")
    for cm in det.get("comm") or []:
        if isinstance(cm, dict) and cm.get("mode"):
            texts.append(cm["mode"])
    return texts


def exact_name(route):
    """Return (family, name) when a route note literally names a chip, else None."""
    note = (route or {}).get("note") if isinstance(route, dict) else None
    if note and XRING_O1.search(note):
        return "xring", "Xring O1"
    return None


def main():
    models = {}
    names = {}
    codes = {}
    stats = {
        "models": 0,
        "with_route": 0,
        "family": 0,
        "unknown_no_signal": 0,
        "unknown_mixed": 0,
        "named": 0,
        "code_entries": 0,
        "models_with_code_split": 0,
        "code_override": 0,
        "code_conflict_unknown": 0,
        "tie_kept_label": 0,
    }
    by_family = {fid: 0 for fid, _ in FAMILY_ORDER}

    for path in sorted(glob.glob(os.path.join(DATA, "*.json"))):
        base = os.path.basename(path)
        if base in SKIP or not base.endswith(".json"):
            continue
        brand = base[:-5]
        with open(path) as fh:
            data = json.load(fh)
        routes = data.get("routes") or {}
        vdetail = data.get("vdetail") or {}
        for series in data["brand"]["series"]:
            for model in series["models"]:
                stats["models"] += 1
                mid = model["id"]
                key = brand + "/" + mid
                route = routes.get(mid) or {}
                if route:
                    stats["with_route"] += 1
                texts = model_modes(route)
                # Track whether the model-level strings themselves conflict,
                # before code-level agreement is allowed to fill a gap.
                model_signal = set()
                mixed_string = False
                for text in texts:
                    fams = families_in(text)
                    if len(fams) > 1:
                        mixed_string = True
                    model_signal |= fams
                model_mixed = mixed_string or len(model_signal) > 1
                model_f = None if model_mixed else (next(iter(model_signal)) if len(model_signal) == 1 else None)

                named = exact_name(route)
                if named:
                    # The note is explicit and overrides a mode inference.
                    model_f = named[0]
                    names[key] = named[1]
                    stats["named"] += 1
                    model_mixed = False

                code_f = {}
                det_map = vdetail.get(mid) or {}
                if isinstance(det_map, dict):
                    for code, det in det_map.items():
                        cf = classify(code_modes(det))
                        if cf:
                            code_f[code] = cf
                known_codes = set(code_f.values())
                if model_f and not named and code_f:
                    tally = {}
                    for f in code_f.values():
                        tally[f] = tally.get(f, 0) + 1
                    best = max(tally.values())
                    leaders = [f for f, n in tally.items() if n == best]
                    if model_f not in leaders:
                        # The codes outvote the model-level label. A family
                        # held by more than half of the codes that have a
                        # signal wins; otherwise there is no clear answer.
                        if len(leaders) == 1 and best * 2 > len(code_f):
                            model_f = leaders[0]
                            stats["code_override"] += 1
                        else:
                            model_f = None
                            model_mixed = True
                            stats["code_conflict_unknown"] += 1
                    elif len(leaders) > 1:
                        stats["tie_kept_label"] += 1
                if not model_f and not model_mixed and len(known_codes) == 1:
                    # No model-level signal at all; the codes agree.
                    model_f = next(iter(known_codes))

                if key in FORCE_UNKNOWN:
                    model_f = None
                    model_mixed = False
                    code_f = {}

                if model_f:
                    models[key] = model_f
                    stats["family"] += 1
                    by_family[model_f] = by_family.get(model_f, 0) + 1
                elif model_mixed or (texts and not model_f and not known_codes):
                    # Had mode text that did not resolve, or a conflict.
                    if model_mixed or len(model_signal) > 1 or mixed_string:
                        stats["unknown_mixed"] += 1
                    else:
                        stats["unknown_no_signal"] += 1
                else:
                    stats["unknown_no_signal"] += 1

                differ = {c: f for c, f in code_f.items() if f != model_f}
                if differ:
                    codes[key] = differ
                    stats["code_entries"] += len(differ)
                    stats["models_with_code_split"] += 1

    present = [(fid, name) for fid, name in FAMILY_ORDER if by_family.get(fid)]
    # A family that exists only as a per-code split (no model-level hit) still
    # has to be listed so those variant pages can name it.
    code_fams = set()
    for cmap in codes.values():
        code_fams.update(cmap.values())
    for fid, name in FAMILY_ORDER:
        if fid in code_fams and not any(x[0] == fid for x in present):
            present.append((fid, name))

    out = {
        "families": [{"id": fid, "name": name} for fid, name in present],
        "models": models,
        "names": names,
        "codes": codes,
    }
    with open(OUT, "w") as fh:
        json.dump(out, fh, separators=(",", ":"), sort_keys=True)
        fh.write("\n")

    print(f"wrote {OUT}")
    print(f"models: {stats['models']}")
    print(f"with a route record: {stats['with_route']}")
    print(f"family known: {stats['family']} ({100.0 * stats['family'] / max(stats['models'], 1):.1f}%)")
    print(f"unknown, no signal: {stats['unknown_no_signal']}")
    print(f"unknown, mixed: {stats['unknown_mixed']}")
    print(f"label overturned by code majority: {stats['code_override']}")
    print(f"label contradicted by codes, no majority -> unknown: {stats['code_conflict_unknown']}")
    print(f"label tied with another family among codes (label kept): {stats['tie_kept_label']}")
    print(f"exact names (from route notes): {stats['named']}")
    print(f"per-code families stored: {stats['code_entries']} codes on {stats['models_with_code_split']} models")
    print("by family (model-level):")
    for fid, name in present:
        print(f"  {name}: {by_family.get(fid, 0)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
