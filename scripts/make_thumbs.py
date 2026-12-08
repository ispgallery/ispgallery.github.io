#!/usr/bin/env python3
"""Generate photos/thumb/<stem>.webp thumbnails for every gallery photo.

For each file in photos/ and photos/remote/, write a WebP thumbnail with
the long edge capped at 480 px, quality 72 (about 24 KB average vs about
265 KB for the full remote files). Cards load the thumbnail by convention
(photos/remote/21.webp -> photos/thumb/21.webp, photos/p001.jpg ->
photos/thumb/p001.webp) and fall back to the full file on error; the
lightbox always uses the full file.

    python3 scripts/make_thumbs.py
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIRS = [os.path.join(ROOT, "photos"), os.path.join(ROOT, "photos", "remote")]
OUT_DIR = os.path.join(ROOT, "photos", "thumb")
MAX_EDGE = 480
QUALITY = 72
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
    print(f"thumbs: {n} files ({made} new, {skipped} up to date), "
          f"total {total_bytes / 1048576:.1f} MB, avg {total_bytes / max(n, 1) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
