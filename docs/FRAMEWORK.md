# Falkner Colony v2 — framework outline

Status: draft, revised 2026-12-22. Live at `https://falknerlab.github.io/FalknerColony/`: Google sign-in, the colony Sheet (fixed in `config.js`), setting up an empty Sheet, and the **Cages tab (M2)**: editable table saved through `SheetsStore` with version checks, Add cage, filters and search, sorting, genotype colours, archive / restore, owner-only permanent delete, Excel / CSV export. The other tables still have a plain read-only view. The v1 code in `index.html`, `js/`, `css/` is kept as a **reference spec**, not as code to port line by line.

## 1. Requirements

- **Users open the app from GitHub Pages** (e.g. `https://<account>.github.io/falkner-colony/`). Pages only serves the static files; nothing runs on GitHub.
- **Everything runs in the browser.** All screens, rules (upsert, archive, wean, split, lineage, derived dates) and exports run client-side. There is no app server, and no colony data ever goes to GitHub.
- **The colony database lives on Google Drive** and is shared by the lab.
- **Photo reading is the only hosted piece.** A small cloud function calls the Claude API, so the API key never reaches a browser.

What replaces each part of v1's artifact runtime (`window.claude`):

| v1 relied on | v2 replaces it with |
|---|---|
| `claude.use("db")`: shared live store | A Google Sheet on Drive, read and written from the browser with Google's APIs |
| `claude.use("user")`: identity, can edit, admin | Google sign-in (any Google account). Edit rights come from the Sheet's Drive sharing: members of the lab's Google Group can edit; the owner is the admin |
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
- **Load:** one `values.batchGet` reads every tab into memory and builds an index of `id → row number`. Columns are found by their name in row 1, so their order in the Sheet doesn't matter. *Not built yet:* caching the last copy in IndexedDB so the app opens instantly.
- **Write:**
  1. Re-read the target row.
  2. Check that its `id` matches and its `version` is unchanged.
  3. Write with `values.batchUpdate`, bumping `version`.
  4. Append to `events`.
  - New rows use `values.append`, which is atomic.
  - If the `version` changed, the user sees "X changed this cage a moment ago" with both values, instead of a silent overwrite.
- **Live updates:** browsers can't receive push messages from Sheets. Every ~15 s, the app makes a cheap Drive request for the file's `modifiedTime`, and reloads the data only when that time has changed. This stays well inside Google's per-user limit (60 Sheets requests a minute).
- **Multi-step actions** (wean: create cages + mark litter; split; new mating from MOC/FOC) write all their rows in one `batchUpdate` where possible, then one `events` entry. Sheets has no transactions, so the code orders steps so that a half-finished action can be seen and finished on retry.

### Sharing (decided 2026-12-10)
The colony Sheet is owned by the lab's Google account, which is not a Princeton account. The Sheet is **private, with link sharing off**. It is shared by name with a **Google Group** for the lab (made at groups.google.com, which is free with any Google account), and the group has editor access.

- **Adding or removing someone** means adding them to the group or removing them from it. The Sheet's sharing never changes. Members can use any Google account, Princeton or personal.
- **Why:** only people in the group can open the Sheet, so a leaked link is harmless, and every edit in version history carries a name.
- **Rejected:**
  - **"Anyone at Princeton with the link can edit":** the Sheet isn't on a Princeton account, so that option isn't available.
  - **A public "anyone with the link can edit" Sheet:** the app needs Google sign-in to write anyway (the Sheets API only writes with a user's OAuth token, never with an API key), so a public link would only help people editing the Sheet directly without signing in. It would also expose lab members' names, protocols and room/rack locations to anyone who gets the link, and backups can't undo that.
- **Read-only access**, if anyone needs it, means sharing the Sheet with them by name as a viewer, or with a second group.
- **Group settings:** only the group's owners can add members, and nobody can join without approval.
- **The Sheet ID** isn't a key on its own: only accounts in the lab group can open the Sheet. It is set in `config.js` (`SHEET_ID`), so the app always opens the colony Sheet; the user decided this (2026-12-16) over keeping it per browser.

### Sign-in and permissions
- Google Identity Services, in the browser, asks for a token with the **`drive.file`** scope. That scope covers only files the app created or the user picked, so the app can't see the rest of anyone's Drive.
- **First run:** the app goes straight to the colony Sheet from `config.js`. The first time, the user confirms it in the Google Picker (a pasted link or `#sheet=<id>` is only used when `SHEET_ID` is blank). Picking it is what grants the app `drive.file` access to that one file, so later visits only need sign-in.
  - **The picker has three tabs:** "From link" (`DocsView.setFileIds` with the pasted ID), "Shared with me" and "All my Sheets".
  - **The browse tabs are required.** Tested 2026-12-16: for the group-shared colony Sheet, the "From link" tab showed "No spreadsheets", even though the signed-in account could open the Sheet. The user found it under the browse tabs. Don't go back to a preset-only picker.
  - **No API key:** the Picker runs with the user's OAuth token plus the app ID (the Cloud project number). `setDeveloperKey` is called only if `config.js` sets an `API_KEY`. A key made for this project was rejected by the Picker as "The API developer key is invalid", and the Picker worked once the key was removed. That key has since been deleted.
- **Roles:**
  - **Group members** are editors and can change data.
  - **Viewers**, if any, can read and download. The app reads `capabilities.canEdit` for the file and hides edit controls when it's false.
  - **The owner** (the lab's Google account) can also permanently delete archived rows. The app checks `ownedByMe` for that.
  - Google enforces all of this anyway.
- **No access:** if the Sheet won't open for a signed-in user (Google returns 403 or 404), the app says "You don't have access to the colony Sheet: ask the lab admin to add you to the lab group" and shows which account is signed in. That covers someone who signed in with the wrong account.
- **Cloud project:** setup needs one Google Cloud project, owned by the lab's Google account, with an OAuth **Web** client ID whose authorized JavaScript origins are `https://<account>.github.io` and `http://localhost:8642`. An origin has no path: the Pages site is served at `https://falknerlab.github.io/FalknerColony/`, but the origin to register is `https://falknerlab.github.io`.
  - Enabled APIs: Google Drive API, Google Sheets API, Google Picker API. No API key is needed (see "First run").
  - Because it's not a Workspace account, the OAuth app is "External".
  - Leave it in "Testing" only while developing, since Testing mode needs every user listed as a test user (up to 100).
  - Then publish it to "In production". `drive.file` is a non-sensitive scope, so this shouldn't need Google's security review, but confirm it during M1.

### Backups
Any editor can make a mistake, so the owner runs a nightly backup that editors can't touch. The script is `tools/backup_sheet.gs`, a Google Apps Script set up in the owner's account. Setup steps are at the top of the file.

- Every night (~2 am) it copies the Sheet into a backup folder only the owner can access, and sets each copy to private. It skips the copy when the Sheet hasn't changed since the last backup.
- It keeps every copy for 30 days, then the oldest copy of each month for 24 months. Pruned copies go to the owner's Drive trash, which keeps them another 30 days.
- If a run fails, Apps Script emails the owner (the trigger's default failure notification).
- **Restoring:**
  - For a few cells or rows, use the live Sheet's version history (File → Version history), or copy the values over from a backup.
  - For the whole Sheet, copy each tab's values from a backup into the live Sheet. Don't swap the live file for a backup copy: that changes the Sheet ID, and everyone would have to pick the Sheet again.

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
- **Claude call:** the `anthropic` SDK, model `claude-opus-5-6` by default (the `MODEL` setting; it needs the Anthropic organization on 30-day data retention), effort `medium`, with the server-side refusal fallback. The response format is a JSON schema per `kind` (structured outputs, `reader/schemas.py`): `add` and `remove` are written (M3); `mating`, `genotype` and `wean` come with M4 and M5. The prompts start from v1's `PROMPT`, `RM_PROMPT` and `BREEDER_PROMPT` in `js/photos.js` and the chart prompt in `js/genotype_update.js`.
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
- **Config** (`app/config.js`): Google client ID, Cloud project number (the Picker's app ID) and, from M3, the reader URL. These aren't secrets. `API_KEY` stays empty (see §3 "First run"). `SHEET_ID` is the colony Sheet: when set, the app always opens it and hides "Use a different Sheet".

## 6. Project layout

```
app/                     everything the browser loads
  index.html, config.js
  schema.js, init_sheet.js    tab/column layout, and in-app setup of an empty colony Sheet
  domain/  store/  reader/  ui/  styles/  vendor/
reader/                  hosted function (Python)
  main.py, prompts.py, schemas.py, requirements.txt, eval.py
.github/workflows/
  pages.yml                   publishes app/ to GitHub Pages on push to main
  test.yml                    runs the tests on every push and pull request
tools/
  serve.ps1                   development server (PowerShell, no Node needed): the repo on http://localhost:8642, app at /app/, tests at /tests/
  backup_sheet.gs             Apps Script, run by the Sheet owner: nightly private backups
tests/                   in-browser runner (index.html, harness.js), store tests, fake Sheets API, domain tests, Cages tab UI tests; later a few Playwright e2e
docs/
legacy/                  v1 code, moved here once v2 reaches parity
```

## 7. Running it

- **Lab users:** they open the GitHub Pages URL, sign in with Google and, the first time, pick the colony Sheet. Nothing is installed.
- **Releasing:** merge to `main`. The Pages workflow publishes `app/` within a minute or two. Because there's no build step, what's in `app/` is exactly what users get.
- **Developers:** run `tools/serve.ps1` and open `http://localhost:8642/app/` (any static server on that port works). Node.js is needed only for tests and linting (`npm test`, Playwright), not to run the app. The reader function needs Python and the Google Cloud CLI to deploy.
- **Test data:** development should point at a separate test Sheet, never the real colony Sheet. `config.js` picks the Sheet from what the user chose in the Picker, so a developer just picks the test one.

## 8. Testing

- **Domain unit tests** (most coverage): wean, split, upsert-with-kept-location, lineage, date maths, card merging. These replace most of v1's Playwright scripts.
- **Store tests** (`tests/store.test.js`): the same suite runs against `MemoryStore` and against `SheetsStore` on a fake Sheets API (`tests/fake_sheets_api.js`), plus a manual check against a throwaway test Sheet. Until Node is installed, the tests run in a browser: start `tools/serve.ps1` and open `http://localhost:8642/tests/` (or load it in headless Edge with `--dump-dom`). `tests/harness.js` is a tiny runner that will also work under Node.
- **Cages tab tests** (`tests/domain.test.js`, `tests/cages_ui.test.js`): the domain rules (dates, genotype colours, Cage ID and date cleaning, duplicates, filters, sorting, export), and the real Cages UI module on a `MemoryStore` in the browser DOM: add, edit, two quick edits in one row, refused values, a conflicting change by someone else, archive / restore, owner-only delete, viewers, filters, sorting, CSV and Excel export.
- **Photo tests** (`tests/cards.test.js`, `tests/photos_ui.test.js`): the card rules (normalising a reading, new vs update, kept location, never erasing, merging a cage read twice, remove matching), the reader client's requests and error codes, and the Add / Remove review flow on a `MemoryStore` with a fake reader, including a conflicting change made before Apply. `reader/test_main.py` tests the function with Google and Claude faked (pytest; not run yet, no Python on the dev machine).
- **E2E:** Playwright drives the app with `MemoryStore` + `FakeReader` through photo drop → review → row appears.
- **Reader:** pytest for schema/normalisation, plus the paid `eval.py` against real photos.

## 9. Build order

| Milestone | Delivers | v1 reference |
|---|---|---|
| M0 Skeleton | GitHub repo(s), `app/` shell, MemoryStore, test setup, Pages workflow publishing a "hello" page | — |
| M1 Google | Cloud project + OAuth client, sign-in, Picker, `init_sheet`, SheetsStore load/write/poll, roles from Drive, nightly backup script installed by the owner | `main.js`, `store.js`, `stamp.js` |
| M2 Cages | Cages tab: table, inline edit, filters, genotype colours, export, archive/restore (built 2026-12-22: `app/domain/`, `app/ui/cages.js`; tried on the colony Sheet the same day) | `table.js`, `filters.js`, `genotype.js`, `export.js`, `archive.js` |
| M3 Photos | Reader function deployed, Add/Remove from photos with review, location prompt, eval (written 2026-12-22, not deployed: `reader/`, `app/reader/`, `app/domain/cards.js`, `app/ui/photos.js`; deploying waits on §10) | `photos.js`, `location.js` |
| M4 Breeding | Matings (MOC/FOC photos), litters, wean, split | `breeders.js`, `litters.js`, `wean.js`, `split.js` |
| M5 Views | Overview, Lineage, genotype-chart update | `overview.js`, `lineage.js`, `genotype_update.js` |
| M6 Rollout | Share the Sheet with the lab, announce the Pages URL, v1 → `legacy/` | — |

The colony starts from a **fresh, empty Sheet**. When the app opens a Sheet with no data in it, an editor can click **Set up colony tabs**: `app/init_sheet.js` creates every tab from `app/schema.js` with its column names in one atomic `batchUpdate`, and refuses if any tab has data. It runs in the browser rather than as a Node tool, because the app already has the user's `drive.file` access to the picked Sheet. Nothing is imported from v1; cages are added by hand or, from M3, from photos. After M2 the lab can already start entering cages, even before photo reading exists.

## 10. Open questions

- Can the External OAuth app be published with `drive.file` alone, without an "unverified app" screen? Still to check in M1. ~~Does the Picker need its own API key?~~ Answered 2026-12-16: no, only the app ID (project number). See §3 "First run".
- The lab's Google account owns the Sheet and the Cloud project. Who pays the Cloud project's billing for the reader, and is a monthly cap wanted?
- Before the reader is deployed (M3): which Anthropic account holds the API key (with a monthly spend limit); who may use the reader (default: anyone who can edit the colony Sheet, or an `ALLOWED_EMAILS` list); daily photo caps (defaults 200 for the lab, 100 per person); region; how to deploy (Google Cloud CLI on the dev machine, the Cloud Console, or a GitHub Action); and the model (default `claude-opus-5-6`; a cheaper one can be tried once `reader/eval.py` and sample photos exist).
- Should original photos be kept on Drive, or discarded after reading?
- ~~Which GitHub account owns the Pages site?~~ Decided: `FalknerLab`, so the origin registered with Google is `https://falknerlab.github.io`.
- Should individual animals (ear tags) be searchable records, or stay as text per cage?
