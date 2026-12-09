# Falkner Colony v2 — framework outline

Status: draft, revised 2026-12-10. The v1 code in `index.html`, `js/`, `css/` is kept as a **reference spec**, not as code to port line by line.

## 1. Requirements

- **Users open the app from GitHub Pages** (e.g. `https://<account>.github.io/falkner-colony/`). Pages only serves the static files; nothing runs on GitHub.
- **Everything runs in the browser.** All screens, rules (upsert, archive, wean, split, lineage, derived dates) and exports run client-side. There is no app server, and no colony data ever goes to GitHub.
- **The colony database lives on Google Drive** and is shared by the lab.
- **Photo reading is the only hosted piece.** A small cloud function calls the Claude API, so the API key never reaches a browser.

What replaces each part of v1's artifact runtime (`window.claude`):

| v1 relied on | v2 replaces it with |
|---|---|
| `claude.use("db")`: shared live store | A Google Sheet on Drive, read and written from the browser with Google's APIs |
| `claude.use("user")`: identity, can edit, admin | Google sign-in. Edit rights are the Sheet's own Drive sharing (viewer / editor / owner) |
| `claude.use("sample")`: Claude reads photos | Hosted reader function → Claude API |
| `claude.use("downloads")` | Client-side `.xlsx` / `.csv` generation (SheetJS, kept in the repo instead of loaded from a CDN) |
| Share menu on claude.ai | Sharing the Google Sheet (and the app files) with lab members |

## 2. Architecture

```
 Lab member's computer                          Google                              Hosted (one function)
 ┌──────────────────────────────────┐   OAuth   ┌───────────────────────────┐
 │ Browser, <account>.github.io     │ ────────▶ │ Google sign-in            │
 │                                  │           └───────────────────────────┘
 │  ui/       tabs, tables, review  │  Sheets   ┌───────────────────────────┐
 │  domain/   colony rules (pure)   │ ◀───────▶ │ "Falkner Colony DB" Sheet │
 │  store/    SheetsStore           │  + Drive  │ + Drive folder for photos │
 │  reader/   client for the reader │           └───────────────────────────┘
 │                                  │  photo + Google token                     ┌──────────────────────┐
 │                                  │ ────────────────────────────────────────▶ │ Reader function      │
 │                                  │ ◀──────────────────────────────────────── │  checks caller, calls│──▶ Claude API
 └──────────────────────────────────┘   card JSON                               │  Claude, returns JSON│
        ▲ static files downloaded from GitHub Pages                              └──────────────────────┘
```

### Served from GitHub Pages, run in the browser
- GitHub Pages hands the browser `app/` (HTML, JS, CSS) and nothing else. From then on the browser talks directly to Google and to the reader function. GitHub never sees colony data, tokens or photos.
- Nothing to install for lab members: they open a bookmark.
- Google sign-in only works from registered web origins, so the OAuth client lists two: `https://<account>.github.io` (production) and `http://localhost:8642` (development). Opening the files with `file://` won't work.
- A GitHub Actions workflow publishes **only the `app/` folder** to Pages on every push to `main`.

### One public repo, no data in it
- **Pages on a free account requires a public repository**, and anyone with the URL can load the app's code. That's fine: the code and its config (Google client ID, reader URL) aren't secrets. Access control lives in Google (who the Sheet is shared with) and the reader function (who it accepts).
- **The repo never holds colony data, real cage cards or lab members' details.** All of that lives only on Google Drive. `.gitignore` blocks `data/`, spreadsheets and photos so nothing is committed by accident. Tests use made-up cages and names.

## 3. The database: one Google Sheet

**Recommendation: a Google Sheet, not a JSON or SQLite file on Drive.**

| Option | Concurrent editors | Readable by people | Built-in history | Verdict |
|---|---|---|---|---|
| Google Sheet (Sheets API) | Row-level writes; two people editing different cages don't collide | Yes: open it in Sheets | Yes (version history) | **Use this** |
| JSON file on Drive | Whole-file rewrite; the last writer wins unless you add version checks | Barely | File revisions | Fragile with several editors |
| SQLite file on Drive (sql.js) | Whole-file rewrite, binary | No | File revisions | Worst for sharing |

### Layout: one tab per table, row 1 = column names

```
cages      id, cage_id, contact, sex_num, strain, dob, wean_date, genotype, tbg, protocol,
           room, rack, column, notes, parent_cage_id, litter_id, source_photo,
           archived_at, archived_by, created_at, created_by, updated_at, updated_by, version
animals    id, cage_row_id, ear_tag, sex, dob, genotype_result, …audit cols
matings    id, cage_id, start_date, moc, foc, male_genotype, female_genotype, lineage_note, contact, …audit cols
litters    id, mating_id, litter_no, dob, weaned_on, contact, strain, genotype, …audit cols
contacts   id, name, aliases
events     at, user, table, row_id, action, changes_json        -- append-only audit log
meta       key, value     (schema_version, room/rack/column choices, genotype colours)
```

- **`id`** is a random ID made by the client. It never changes, so it isn't tied to a row number.
- **Archive is a soft delete.** Rows are never physically removed by the app. `archived_at` hides them, Restore clears it, and "delete forever" (owner only) removes the row.
- **Derived values are never stored** (same as v1): age, wean status, weeks since start, weeks since last litter, litter counts.
- **"Last updated … by …"** comes from the newest `events` row. Per-cage history comes from the same log.
- **People must not reorder or insert rows by hand** in the Sheet. The app checks this (see below), and the `meta` tab warns against it. Protected ranges can enforce it.

### Reading, writing and staying live
- **Load:** one `values.batchGet` reads every tab into memory and builds an index of `id → row number`. The last copy is cached in IndexedDB so the app opens instantly.
- **Write:**
  1. Re-read the target row.
  2. Check that its `id` matches and its `version` is unchanged.
  3. Write with `values.batchUpdate`, bumping `version`.
  4. Append to `events`.
  - New rows use `values.append`, which is atomic.
  - If the `version` changed, the user sees "X changed this cage a moment ago" with both values, instead of a silent overwrite.
- **Live updates:** browsers can't receive push messages from Sheets. Every ~15 s, the app makes a cheap Drive request for the file's `modifiedTime`, and reloads the data only when that time has changed. This stays well inside Google's per-user limit (60 Sheets requests a minute).
- **Multi-step actions** (wean: create cages + mark litter; split; new mating from MOC/FOC) write all their rows in one `batchUpdate` where possible, then one `events` entry. Sheets has no transactions, so the code orders steps so that a half-finished action can be seen and finished on retry.

### Sign-in and permissions
- Google Identity Services, in the browser, asks for a token with the **`drive.file`** scope. That scope covers only files the app created or the user picked, so the app can't see the rest of anyone's Drive. Each user picks the colony Sheet once with the Google Picker, and the app remembers the file ID.
- **Roles come from Drive sharing:** viewers can read and download, editors can change data, the owner (lab admin) can also permanently delete archived rows. The app reads `capabilities.canEdit` for the file and hides edit controls for viewers. Google enforces this anyway.
- Setup needs one Google Cloud project with an OAuth **Web** client ID whose authorized JavaScript origins are `https://<account>.github.io` and `http://localhost:8642`. If Princeton's Google Workspace allows "Internal" apps, use that type and Google's app-verification review isn't needed.

### Photos
Original photos are uploaded to a `photos/` folder next to the Sheet, and each row stores the Drive file ID. This is optional per lab preference, since photos use Drive quota.

## 4. Photo reading (the hosted part)

```
browser: resize ≤1800 px, fix rotation ─▶ POST {image, kind} + Google access token ─▶ reader function
reader:  verify token → caller allowed? ─▶ Claude API (structured output) ─▶ card JSON ─▶ browser
browser: review screen (proposed rows / diffs, editable) ─▶ Apply ─▶ Sheet writes + events
```

- **Hosting recommendation:** a Python **Cloud Run function** in the same Google Cloud project as the OAuth client. The Anthropic API key is stored in Secret Manager. Lab volume fits in the free tier, but the project needs a billing account. *Alternative:* Google Apps Script (no billing account, but weaker tooling, and it can't use the Anthropic SDK).
- **Not an open proxy:** the function checks the caller's Google token, and accepts them only if they're on a lab allowlist (or can edit the colony Sheet). It also enforces a per-day request cap. Its CORS settings allow only the Pages origin and `http://localhost:8642`. CORS alone isn't protection (any script can call it from outside a browser), which is why the token check matters.
- **Claude call:** the `anthropic` SDK with model `claude-opus-5-5`. The response format is a Pydantic schema per `kind` (`add`, `remove`, `mating`, `genotype`, `wean`). The prompts start from v1's `PROMPT`, `RM_PROMPT` and `BREEDER_PROMPT` in `js/photos.js` and the chart prompt in `js/genotype_update.js`.
- **Stateless:** the function stores nothing. Photos and results go back to the browser, which writes to Drive.
- **Every photo action is reviewed before anything changes, including Add** (in v1 only Remove and Genotype were). Card rules from v1 stay:
  - A blue breeding card and a white cage card with the same number merge into one mating.
  - A handwritten contact overrides a crossed-out printed one.
  - Cage IDs are normalised to `C` + 8 digits.
  - Re-reading a cage keeps its room/rack/column.
- **Accuracy check:** `reader/eval.py` reads a handful of real card photos and their expected readings from a folder on the lab's Drive (never from the repo). It runs by hand before any prompt change ships, since it costs money.

## 5. Client code

- **No build step.** Plain ES modules (`<script type="module">`), so the files that are served are the files in the repo. Third-party libraries (SheetJS, a small date helper if needed) are vendored under `app/vendor/`.
- **Layers, each in its own folder:**
  - `domain/`: pure functions: card normalisation, upsert/merge, wean, split, lineage graph, derived dates, genotype colours. No DOM, no network, so it's easy to test.
  - `store/`: a `Store` interface (`load`, `subscribe`, `insert`, `update`, `archive`, `restore`, `purge`). It has two implementations: `SheetsStore` (Google) and `MemoryStore` (tests and offline demo).
  - `reader/`: posts photos to the reader function. `FakeReader` returns fixture JSON for tests and demos.
  - `ui/`: one module per tab (Overview, Cages, Matings, Litters, Lineage, Archive), the review screen and the shared table component. v1's `table.js`, `filters.js` and `genotype.js` are the visual reference.
- **Config** (`app/config.js`): Google client ID, colony Sheet ID (after Picker) and reader URL. None of these are secrets.

## 6. Project layout

```
app/                     everything the browser loads
  index.html, config.js
  domain/  store/  reader/  ui/  styles/  vendor/
reader/                  hosted function (Python)
  main.py, prompts.py, schemas.py, requirements.txt, eval.py
.github/workflows/
  pages.yml                   publishes app/ to GitHub Pages on push to main
  test.yml                    runs the tests on every push and pull request
tools/
  serve                       development server: app/ on http://localhost:8642
  init_sheet.js               creates a new, empty colony Sheet with all tabs and headers
tests/                   domain unit tests, store tests against MemoryStore, a few Playwright e2e
docs/
legacy/                  v1 code, moved here once v2 reaches parity
```

## 7. Running it

- **Lab users:** they open the GitHub Pages URL, sign in with Google and, the first time, pick the colony Sheet. Nothing is installed.
- **Releasing:** merge to `main`. The Pages workflow publishes `app/` within a minute or two. Because there's no build step, what's in `app/` is exactly what users get.
- **Developers:** serve `app/` on `http://localhost:8642` (any static server). Node.js is needed only for tests and linting (`npm test`, Playwright), not to run the app. The reader function needs Python and the Google Cloud CLI to deploy.
- **Test data:** development should point at a separate test Sheet, never the real colony Sheet. `config.js` picks the Sheet from what the user chose in the Picker, so a developer just picks the test one.

## 8. Testing

- **Domain unit tests** (most coverage): wean, split, upsert-with-kept-location, lineage, date maths, card merging. These replace most of v1's Playwright scripts.
- **Store tests:** the same suite runs against `MemoryStore`, plus a manual check against a throwaway test Sheet.
- **E2E:** Playwright drives the app with `MemoryStore` + `FakeReader` through photo drop → review → row appears.
- **Reader:** pytest for schema/normalisation, plus the paid `eval.py` against real photos.

## 9. Build order

| Milestone | Delivers | v1 reference |
|---|---|---|
| M0 Skeleton | GitHub repo(s), `app/` shell, MemoryStore, test setup, Pages workflow publishing a "hello" page | — |
| M1 Google | Cloud project + OAuth client, sign-in, Picker, `init_sheet`, SheetsStore load/write/poll, roles from Drive | `main.js`, `store.js`, `stamp.js` |
| M2 Cages | Cages tab: table, inline edit, filters, genotype colours, export, archive/restore | `table.js`, `filters.js`, `genotype.js`, `export.js`, `archive.js` |
| M3 Photos | Reader function deployed, Add/Remove from photos with review, location prompt, eval | `photos.js`, `location.js` |
| M4 Breeding | Matings (MOC/FOC photos), litters, wean, split | `breeders.js`, `litters.js`, `wean.js`, `split.js` |
| M5 Views | Overview, Lineage, genotype-chart update | `overview.js`, `lineage.js`, `genotype_update.js` |
| M6 Rollout | Share the Sheet with the lab, announce the Pages URL, v1 → `legacy/` | — |

The colony starts from a **fresh, empty Sheet** made by `init_sheet.js`. Nothing is imported from v1; cages are added by hand or, from M3, from photos. After M2 the lab can already start entering cages, even before photo reading exists.

## 10. Open questions

- Does Princeton's Google Workspace allow creating a Cloud project and an "Internal" OAuth app? If not, a personal Google Cloud project works, but users see an "unverified app" screen until it's verified.
- Who owns the colony Sheet (the PI or a lab account) and the Cloud project's billing for the reader? Is a monthly cap wanted?
- Should original photos be kept on Drive, or discarded after reading?
- Which GitHub account or organization owns the Pages site? That sets the URL (`<account>.github.io`) registered with Google.
- Should individual animals (ear tags) be searchable records, or stay as text per cage?
