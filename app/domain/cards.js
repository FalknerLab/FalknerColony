// Card readings -> proposed changes to the cages table. Pure functions: no DOM, no network.
//
// The reader function returns, per photo, either cards (kind "add") or cage IDs (kind "remove"),
// in the shape of reader/schemas.py. Nothing is written from here: the browser shows the plan on
// the review screen, the user edits or unticks rows, and only then are rows written.
//
// Card rules (from v1, docs/FRAMEWORK.md §4):
//   - Cage IDs are normalised to C + 8 digits.
//   - Re-reading a cage that's already in the table updates it, but keeps its room/rack/column
//     (the batch location only fills a location that's still blank), and a blank reading never
//     erases a value that's already there.
//   - A cage read twice in one batch is merged (later non-blank values win).
//   - A handwritten contact over a crossed-out printed one is handled by the reader's prompt.
import { normCageId, isStandardCageId } from './cages.js';
import { normDate } from './dates.js';

// Fields a card reading fills, in review-screen order. `notes` carries the per-animal results
// until the animals table gets its own screen.
export const CARD_FIELDS = ['cage_id', 'contact', 'sex_num', 'strain', 'dob', 'wean_date', 'genotype', 'tbg', 'protocol', 'room', 'rack', 'column', 'notes'];
const LOCATION = ['room', 'rack', 'column'];
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// One card as read -> cage fields, plus warnings about anything that needs a look.
export function normaliseCard(raw = {}) {
  const warnings = [];
  const f = {
    cage_id: normCageId(raw.cage_id),
    contact: clean(raw.contact),
    sex_num: clean(raw.sex_num).toUpperCase().replace(/\s+/g, ''),
    strain: clean(raw.strain),
    dob: '',
    wean_date: '',
    genotype: clean(raw.genotype),
    tbg: clean(raw.tbg),
    protocol: clean(raw.protocol),
    room: clean(raw.location),
    rack: '',
    column: '',
    notes: clean(raw.animals) ? `Animals: ${clean(raw.animals)}` : '',
  };
  for (const [key, from, name] of [['dob', raw.dob, 'DOB'], ['wean_date', raw.wean, 'Wean date']]) {
    const d = normDate(from);
    if (d === null) { warnings.push(`${name} "${clean(from)}" isn't a date; left blank.`); } else f[key] = d;
  }
  if (!f.cage_id) warnings.push('Cage ID not readable: type it in, or untick this card.');
  else if (!isStandardCageId(f.cage_id)) warnings.push(`Cage ID "${f.cage_id}" isn't C + 8 digits: check it.`);
  return { fields: f, warnings };
}

// Plan for Add from photos.
//   readings: [{ source: 'photo name', cards: [raw card, …] }]
//   cages:    current rows of the cages table (archived ones included)
//   location: { room, rack, column } for the batch ('' = not given)
// -> [{ key, action: 'add' | 'update' | 'same', cage_id, fields, current, changes, warnings, sources }]
//   fields:  what a new cage would get (add), or the full proposed values (update/same)
//   changes: { column: [old, new] } for an update
export function planAdd(readings, cages, location = {}) {
  const merged = new Map(); // cage_id (or a placeholder for unreadable IDs) -> entry
  let blankN = 0;
  for (const { source, cards } of readings) {
    for (const raw of cards || []) {
      const { fields, warnings } = normaliseCard(raw);
      const key = fields.cage_id || `?${++blankN}`;
      const prev = merged.get(key);
      if (!prev) { merged.set(key, { fields, warnings, sources: [source] }); continue; }
      for (const k of CARD_FIELDS) if (fields[k]) prev.fields[k] = fields[k];
      prev.warnings.push(...warnings, `Read more than once (${[...prev.sources, source].join(', ')}); merged.`);
      prev.sources.push(source);
    }
  }
  const out = [];
  for (const [key, { fields, warnings, sources }] of merged) {
    const current = fields.cage_id ? cages.find((r) => !r.archived_at && r.cage_id === fields.cage_id) : null;
    const archived = fields.cage_id && !current && cages.some((r) => r.archived_at && r.cage_id === fields.cage_id);
    if (archived) warnings.push('An archived cage has this ID; this adds a new one and the archived one stays archived.');
    const source_photo = sources.join(', ');
    if (!current) {
      const f = { ...fields, source_photo };
      for (const k of LOCATION) if (location[k]) f[k] = location[k];
      out.push({ key, action: 'add', cage_id: f.cage_id, fields: f, current: null, changes: {}, warnings, sources });
      continue;
    }
    const proposed = {};
    for (const k of CARD_FIELDS) {
      if (k === 'cage_id') continue;
      const old = String(current[k] ?? '');
      let next = fields[k];
      if (LOCATION.includes(k)) next = old || location[k] || next; // re-reading keeps the location
      if (k === 'notes') next = mergeNotes(old, next);             // keep what people typed in Notes
      if (!next) next = old;                                       // a blank reading never erases
      proposed[k] = next;
    }
    const changes = {};
    for (const [k, v] of Object.entries(proposed)) if (v !== String(current[k] ?? '')) changes[k] = [String(current[k] ?? ''), v];
    if (Object.keys(changes).length) changes.source_photo = [String(current.source_photo ?? ''), source_photo];
    out.push({
      key, action: Object.keys(changes).length ? 'update' : 'same', cage_id: current.cage_id,
      fields: { cage_id: current.cage_id, ...proposed }, current, changes, warnings, sources,
    });
  }
  return out;
}

// Notes keep whatever people typed; only the "Animals: …" part (always last) is replaced by a
// new reading. "Mean male; Animals: L +/-" + "Animals: L -/-" -> "Mean male; Animals: L -/-".
export function mergeNotes(old, animals) {
  const text = String(old || '');
  if (!animals) return text;
  const at = text.indexOf('Animals:');
  const kept = (at >= 0 ? text.slice(0, at) : text).replace(/[;\s]+$/, '');
  return kept ? `${kept}; ${animals}` : animals;
}

// Plan for Remove from photos: which read IDs match active cages.
//   readings: [{ source, cage_ids: ['C…', …] }]
// -> { matches: [{ row, sources }], unmatched: [{ cage_id, sources, archived }] }
export function planRemove(readings, cages) {
  const seen = new Map();
  for (const { source, cage_ids } of readings) {
    for (const raw of cage_ids || []) {
      const id = normCageId(raw);
      if (!id) continue;
      if (!seen.has(id)) seen.set(id, []);
      if (!seen.get(id).includes(source)) seen.get(id).push(source);
    }
  }
  const matches = [];
  const unmatched = [];
  for (const [id, sources] of seen) {
    const row = cages.find((r) => !r.archived_at && r.cage_id === id);
    if (row) matches.push({ row, sources });
    else unmatched.push({ cage_id: id, sources, archived: cages.some((r) => r.archived_at && r.cage_id === id) });
  }
  return { matches, unmatched };
}
