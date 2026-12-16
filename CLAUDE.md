# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status: imported artifact, rewrite planned

This code was exported from a Claude artifact (claude.ai); only its app code (`index.html`, `js/`, `css/`) is kept, as a reference. It does **not** run as a standalone local app: every data, user and photo-reading call goes through `window.claude`, the artifact runtime, which only exists on claude.ai. Opened locally, the page stays on "Connecting…".

The plan is to rebuild the tool mostly from scratch on a framework that works fully locally/self-hosted, using this code as the reference for features, data shapes and card-reading prompts. When working on the rewrite, treat the existing `js/` as a spec, not as code to preserve. The v2 plan is in `docs/FRAMEWORK.md`. Its fixed constraints: users open the app from GitHub Pages, but everything runs client-side in the browser (Pages only serves static files from `app/`; no app server, no colony data in the repo or on GitHub); the shared colony database is a Google Sheet on Google Drive; the only hosted piece is the photo-reading function that calls the Claude API.

## What the app does

A mouse colony tracker for the Falkner Lab. Users drop photos of cage cards; the cards are read into table rows. Tabs: Overview (per-contact counts), Cages, Matings (breeder cages), Litters, Lineage (ancestors/progeny of a cage), Archive (removed rows, restorable). README.md has the full feature list and column definitions.

## Architecture (current code)

- **No build, no modules.** `index.html` loads `js/*.js` as plain scripts sharing one global scope, so **script order in `index.html` matters**. `config.js` must come first (globals: `COLS`, `COLL`, `rows`, `db`, `$`, etc.); `main.js` last (start-up and subscriptions).
- **One table renderer, many views.** `COLL` is the current view (`cages`, `breeders`, `litters`, `overview`, `lineage`, `archive`), taken from the URL hash. `applyCols()` in `config.js` swaps the column set in place; `table.js` and `store.js` operate on whichever collection is showing. Overview and Lineage instead subscribe to all three data collections at once (the `OV` maps) and draw their own views.
- **Storage is a Firestore-like API** from `claude.use("db")`: `db.collection(c).onSnapshot`, `db.doc("coll/id").set/update/delete`. Collections: `cages`, `breeders`, `litters`, `archive`, plus `meta/last` (last-updated stamp). `stamp.js` wraps the db so every write to cages/breeders/litters also updates `meta/last`. Cage docs are keyed by `safeId(cage_id)` (`c-<id>`), so re-reading a card upserts the row.
- **Derived values are never stored**: age, wean date/status, weeks since start/last litter, litter counts are computed at render time (`dates.js`, `breeders.js`).
- **Removal always archives first** (`archive.js`): the row is copied into `archive` with `arc_from`/`arc_id`/`arc_*` fields, then deleted; Restore writes it back to its original collection and id.
- **Photo reading has two paths** (`photos.js`):
  - Claude (`?reader=claude`): `claude.use("sample")` with the prompts `PROMPT`, `RM_PROMPT`, `BREEDER_PROMPT` in `photos.js`, returning a JSON array of card objects. These prompts are the best reference for what fields a card has.
  - Default: `ocr_cloud.js` sends the image to OCR.space or Google Vision (chosen by API key prefix, key kept in localStorage), and `parse_cards.js` turns positioned text boxes into the same card objects using label rules. A blue breeding card and white cage card with the same number are merged into one mating.
- Other runtime capabilities used: `user` (id, `can("data.write")`, `canEdit()` for admin-only archive purge, `profiles()` for names) and `downloads` (Excel/CSV via SheetJS from cdnjs).

## No data in the repo

The repo will be public (GitHub Pages), so it must never contain colony data, real cage-card photos, or lab members' names or contact details. The v1 sample data, example readings, OCR debug pages and v1 tests were deleted for this reason. The colony starts from a fresh, empty Google Sheet. Tests and examples use made-up cages and names. `.gitignore` blocks `data/`, spreadsheets and photos.

## Tests

v2 tests live in `tests/` (v1's were removed). Python and Node aren't installed on this machine, so the tests run in a browser: start `tools/serve.ps1` (serves the repo on http://localhost:8642) and open `http://localhost:8642/tests/`, or load that URL in headless Edge with `--dump-dom` and read the `<pre id="out">` text. Details in `docs/FRAMEWORK.md` §8.
