# Free patterns (/patterns)

The factory's patterns (`\SynologyNAS\Axiom Siam\Artwork\PT_*.ai` and the two Kobayashi files), split into
one file per size and given away on `/patterns`. Made 2026-11-30.

1. Copy the source `.ai` files into `<S>/art/src` (`S` = the work folder named at the top of `dump.jsx`,
   `build.jsx`; `plan.py` and `tile_a4.py` work next to themselves). Illustrator must be installed.
2. `cscript run.vbs dump.jsx`: every top-level item of each pattern and the size texts inside it, to `art/dump/*.json`.
3. `python -P plan.py`: which pieces go in which size (a piece's own size text; shared parts like `S-2L`,
   `110-160`, `Free size` go in every size of their range; unlabelled bits follow the nearest piece; size charts,
   sample customer art and frames are dropped), packed 1.5 m wide, to `art/plan.json`. Per-file rules are in `PRODUCTS`.
4. `cscript run.vbs build.jsx`: `<Product>_<size>.ai` + `.pdf` at 1:1 with an "Info" layer (title, 100 mm square),
   into `Desktop\Axiom Free Patterns\<nn_Product>\`.
   The drawstring bag has no source pattern: `cscript run.vbs build_bag.jsx` draws it into `<out>\07_Drawstring-Bag\`.
5. `python -P tile_a4.py "<out>"`: `A4\<name>_A4.pdf`, a map page then numbered A4 sheets at 1:1.
6. `python -P sheet.py "<out>" "<out>\00_Overview"`: an overview picture per product.
7. From `platform/`: `python -P scripts/free-patterns/publish.py "<out>"` copies the files to
   `apps/web/public/patterns/<slug>/` (keeping each `examples/` folder of hand-picked pictures) and writes
   `apps/web/lib/free-patterns.data.ts`.
   Names and texts on the page: `apps/web/lib/free-patterns.ts`.

Illustrator's canvas is about 5.78 m, centred on a new document's first artboard: `build.jsx` centres each
layout before sizing the artboard (a tall layout from y=0 fails with error AOoC).
