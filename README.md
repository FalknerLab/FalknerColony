# Falkner Lab Animal Colony

**Open the app: [falknerlab.github.io/FalknerColony](https://falknerlab.github.io/FalknerColony/)**
(sign in with the Google account you use for the lab group).

> The text below describes v1, the original Claude artifact. The v2 app at the link above is being rebuilt;
> see [docs/FRAMEWORK.md](docs/FRAMEWORK.md).

A web app for tracking mouse cages from photos of cage cards. It runs entirely in the browser as a Claude artifact:
no server, no install, nothing to run locally. Everyone with access sees the same data, live.

## Tabs
- **Overview** (slate) – for each contact: mice, cages, breeders and litters, counted live from the other tabs.
- **Colony cages** – the main cage table. Drop cage card photos; Claude reads each card into a row.
- **Breeder cages** (green) – a separate table. A photo with `MOC:` and `FOC:` cage IDs splits one male out of the
  MOC cage and one female out of the FOC cage into the new breeder cage. If a parent cage isn't in the colony
  table, the breeder cage is still created and its lineage (MOC, FOC and a Lineage note) is recorded.
  Columns: Cage ID, Start Date (read from the date after "Start:" on the card; left empty if there is none), Weeks Since Start, MOC, Male Genotype (read from after "Strain:" on the card, else from the MOC cage), FOC,
  Female Genotype, Weeks Since Last Litter, Number of Litters (the last three are calculated from the
  New Litters tab), then Contact, Room, Rack, Column and Lineage.
- **Update genotype** (Cages tab, next to Add / Remove) – drop a photo of a genotype chart; Claude shows what would change in
  existing cages (genotype, and individual animal results) and updates them only after you confirm.
- **Lineage** – type a cage ID to see its ancestors and progeny (matings, litters, weaned cages and splits are followed).
- **Archive** (brown) – every cage, mating or litter you remove (✕, Remove from photos, Clear all) is copied here first.
  **Restore** puts it back where it came from. Archive rows are read-only. Admins (people who can edit the artifact) also get a two-click **Delete** to remove an archived row for good.
- **New Litters** (amber) – litters recorded from a breeder cage's **New litter** button. Wean date = DOB + 21 days,
  shown green on the day and red once past.

## Features
Add / Remove cages from photos · editable cells · Room / Rack / Column dropdowns · Age (weeks) from DOB ·
whole-row genotype colors (Esr1-Cre is light purple) · search and filters · Split a cage · Excel / CSV download.

## Project layout
```
index.html          page markup, loads the files below in order
css/styles.css      all styles (colony = blue, breeders = green, litters = amber)
js/config.js        columns, shared state, current view, helpers
js/dates.js         age in weeks, wean date, calculated cells
js/genotype.js      genotype row colors and legend
js/filters.js       search and filters (view only)
js/table.js         table header and keyed row rendering
js/store.js         edit, save, delete, add, upsert in shared storage
js/split.js         split a cage into a new cage
js/litters.js       new litter dialog
js/overview.js      Overview tab: per-contact counts
js/location.js      optional room / rack / column prompt after a photo upload
js/wean.js          wean a litter: read new cage cards, add them to Colony cages
js/genotype_update.js  update genotype from a chart photo
js/stamp.js          "Last updated" line at the top: time and person of the latest change
js/lineage.js      lineage search
js/archive.js       archive of removed rows, restore
js/breeders.js      new breeder cage from MOC / FOC photo
js/photos.js        photo reading, Add / Remove modes, drag and drop
js/export.js        Excel / CSV download
js/main.js          start-up, tabs, live subscription
```
Scripts are plain (non-module) files that share one global scope, so **load order in `index.html` matters**.

## Data (artifact database)
| Collection | Holds |
|---|---|
| `cages` | colony cages |
| `breeders` | breeder cages (adds `moc`, `foc`, `start`, `male_genotype`, `female_genotype`) |
| `litters` | litters: `breeder`, `litter`, `dob`, `contact`, `strain`, `genotype` |

Age, and in New Litters the wean date and status, are calculated when rows are drawn and never stored.

## Runtime capabilities the page declares
`db` (shared live storage) · `user` (who can edit) · `sample` with images (Claude reads photos) · `downloads` (Excel / CSV).

## Notes
- The Excel export loads SheetJS from cdnjs.
- Photo reading needs the viewer's consent the first time.
- Sharing (who can view or edit) is set from the Share menu on the artifact's page in Claude.

## Photo reading without Claude
`js/ocr_cloud.js` sends each photo to a cloud OCR service and gets back words with positions. The API key you paste (asked once, kept in the browser) decides the service: a key like `K1234…` uses OCR.space (free, no card, 1 MB per image, 25,000 requests a month); a key starting `AIza` uses Google Cloud Vision (first 1,000 images a month free, billing must be enabled). `js/parse_cards.js` turns the words into card fields (blue breeding card + white cage card are merged by cage number). This is the default; add `?reader=claude` to the address to use Claude instead. To change the key, clear this site's data in the browser.
