#!/usr/bin/env python3
"""Generate photos/mid/<stem>.webp mid-size images for every gallery photo.

The model page shows one large inline photo (full width on a phone, up
to ~720 px on desktop). Loading the full file (~265 KB, ~1470 px) for
that is wasteful, so this writes a WebP copy with the long edge capped
at 800 px (enough for a 390 px phone at 2x), quality 64. The page loads
photos/mid/<stem>.webp inline, uses photos/thumb/<stem>.webp as the
placeholder, and keeps the full file for the zoomable viewer only.
Falls back to the full file if a mid image is missing.

    python3 scripts/make_mids.py
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIRS = [os.path.join(ROOT, "photos"), os.path.join(ROOT, "photos", "remote")]
OUT_DIR = os.path.join(ROOT, "photos", "mid")
MAX_EDGE = 800
QUALITY = 64
EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    made, skipped, total_bytes = 0, 0, 0
    for src_dir in SRC_DIRS:
        for name in sorted(os.listdir(src_dir)):
            src = os.path.join(src_dir, name)
            if not os.path.isfile(src) or os.path.splitext(name)[1].lower() not in EXTS:
                continue
            stem = os.path.splitext(name)[0]
            out = os.path.join(OUT_DIR, stem + ".webp")
            if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(src):
                skipped += 1
                total_bytes += os.path.getsize(out)
                continue
            with Image.open(src) as im:
                im = im.convert("RGB")
                im.thumbnail((MAX_EDGE, MAX_EDGE), Image.LANCZOS)
                im.save(out, "WEBP", quality=QUALITY)
            made += 1
            total_bytes += os.path.getsize(out)
    n = made + skipped
    print(f"mids: {n} files ({made} new, {skipped} up to date), "
          f"total {total_bytes / 1048576:.1f} MB, avg {total_bytes / max(n, 1) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
