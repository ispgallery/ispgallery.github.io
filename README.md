# ISP Gallery

A publish-only static gallery of phone **test point**, **ISP pinout** and
**UFS ISP pinout** photos for mobile technicians, plus per-model tool-route
proof for FRP work (which tool, which mode, proven security patch / bit).

Live site: https://ispgallery.github.io/

Plain HTML/CSS/JS — no framework, no build step. One `index.html` with
inline CSS/JS and hash routing (`#/b/<brand>/<series>/<model>`, variant
pages at `#/b/<brand>/<series>/<model>/v/<code>`).

> Search engines are intentionally blocked: `robots.txt` disallows all
> crawlers and the page carries noindex meta tags. Do not "fix" this.

## Data layout

All data is JSON under `data/`, loaded on demand:

| File | Contents |
| --- | --- |
| `data/index.json` | Brand list only (id, name, series/model counts, route flags). Loaded at boot. |
| `data/<brand>.json` | One brand's catalogue (series → models), its photos, and its slices of the routes / codes / vsplit / vdetail maps. Loaded when the brand is opened. |
| `data/search.json` | Flat model list for search: brand/series/model names and slugs, a namespaced `id` (`<brand>/<slug>`), and a compact `c` list of model codes (e.g. `SM-A055F`) for code search. Loaded lazily. |
| `data/routes-lite.json` | Compact per-model route summary keyed by the namespaced `<brand>/<slug>` id, used for badges/filters before a brand file loads. Loaded lazily. |

Photos live in `photos/` (local files) — most photo entries still hotlink
their source; `scripts/mirror_images.py` can mirror them locally (see
below). Tool logos are in `assets/`.

## How to update

The JSON files are **generated** — do not hand-edit the generated fields
(`routes-lite.json`, the `id`/`c` fields in `search.json`, brand counts in
`index.json`). The generator scripts live outside this repo; the flow is:

1. Assemble the split data files back into a monolith.
2. Run the merge/proof scripts against the monolith.
3. Split again — this regenerates `index.json`, `search.json` and
   `routes-lite.json` and re-slices routes/codes/vsplit/vdetail into the
   per-brand files.
4. Commit and push to `main`; GitHub Pages deploys automatically.

Small data corrections (e.g. removing a mis-filed model from a brand's
series list) can be edited directly in `data/<brand>.json` — run
`scripts/validate_data.py` afterwards.

## Scripts

- `scripts/validate_data.py` — flags models filed under the wrong brand
  (name-prefix rules, e.g. "Galaxy …" outside Samsung) and lists model
  slugs that collide across brands.
- `scripts/mirror_images.py` — downloads every hotlinked photo into
  `photos/remote/`, converts to WebP and rewrites the JSON srcs.
  `--dry-run` prints a count and size estimate only.
  **Do not run the real mirror without the repo owner's permission to
  rehost the source content.**

## License

TODO: license type to be chosen by the repo owner — see `LICENSE`.
