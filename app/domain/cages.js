// Cage rules for the Cages tab: columns, cleaning what the user typed, duplicate checks,
// filters, sorting and export. Pure functions: no DOM, no network.
import { ageWeeks, normDate, parseDate, showDate } from './dates.js';
import { genoKey, genoLabel } from './genotype.js';

// Columns shown in the Cages tab, in order. type: text | date | calc (computed, read-only).
// `list`: suggest values already used in this column (plus `extra`).
export const CAGE_COLUMNS = [
  { key: 'cage_id', label: 'Cage ID', type: 'text', width: 9 },
  { key: 'contact', label: 'Contact', type: 'text', width: 10, list: true },
  { key: 'sex_num', label: 'Sex & #', type: 'text', width: 5 },
  { key: 'strain', label: 'Strain', type: 'text', width: 7, list: true },
  { key: 'dob', label: 'DOB', type: 'date', width: 8 },
  { key: 'age', label: 'Age (weeks)', type: 'calc', width: 5 },
  { key: 'genotype', label: 'Genotype', type: 'text', width: 14, list: true },
  { key: 'tbg', label: 'TBG', type: 'text', width: 5, list: true },
  { key: 'protocol', label: 'Protocol', type: 'text', width: 6, list: true },
  { key: 'room', label: 'Room', type: 'text', width: 6, list: true },
  { key: 'rack', label: 'Rack', type: 'text', width: 4, list: true, extra: ['R1', 'R2'] },
  { key: 'column', label: 'Column', type: 'text', width: 4, list: true, extra: 'ABCDEFGHIJ'.split('') },
  { key: 'notes', label: 'Notes', type: 'text', width: 14 },
];
export const EDITABLE = CAGE_COLUMNS.filter((c) => c.type !== 'calc').map((c) => c.key);

// Cage IDs are C + 8 digits. "202378", "c202378" and "C00202378" all become "C00202378".
// Anything else is kept as typed (trimmed, upper case) so unusual IDs aren't lost.
export function normCageId(s) {
  const t = String(s ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const m = t.match(/^C?0*(\d{1,8})$/);
  return m ? `C${m[1].padStart(8, '0')}` : t;
}
export const isStandardCageId = (s) => /^C\d{8}$/.test(s);

// Cleans one typed value for a column. Returns { value } or { error }.
export function cleanValue(key, raw) {
  if (key === 'cage_id') {
    const v = normCageId(raw);
    return v ? { value: v } : { error: 'Cage ID is required.' };
  }
  if (key === 'dob') {
    const v = normDate(raw);
    return v === null ? { error: `"${raw}" isn't a date. Use M/D/YYYY or YYYY-MM-DD.` } : { value: v };
  }
  if (key === 'sex_num') return { value: String(raw ?? '').trim().toUpperCase() };
  return { value: String(raw ?? '').trim() };
}

// Cleans a whole new cage. Returns { fields, errors: [] }.
export function cleanCage(raw) {
  const fields = {};
  const errors = [];
  for (const k of EDITABLE) {
    if (!(k in raw)) continue;
    const r = cleanValue(k, raw[k]);
    if (r.error) errors.push(r.error); else if (r.value !== '') fields[k] = r.value;
  }
  if (!fields.cage_id && !errors.some((e) => e.startsWith('Cage ID'))) errors.push('Cage ID is required.');
  return { fields, errors };
}

// Another active cage with this Cage ID, if any (selfId: the cage being edited).
export function duplicateOf(rows, cageId, selfId = null) {
  return rows.find((r) => !r.archived_at && r.id !== selfId && r.cage_id === cageId) || null;
}

// The text a cell shows.
export function cellText(row, key, now = new Date()) {
  if (key === 'age') return ageWeeks(row.dob, now);
  if (key === 'dob') return showDate(row.dob);
  return String(row[key] ?? '');
}

// Values to suggest for a column: those already used in active rows, plus the column's extras.
export function suggestions(rows, key) {
  const col = CAGE_COLUMNS.find((c) => c.key === key);
  const set = new Set(col?.extra || []);
  for (const r of rows) if (!r.archived_at && r[key]) set.add(key === 'genotype' ? String(r[key]).trim() : r[key]);
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

// ---------- filters (view only: they hide rows, never change data) ----------
export const FILTER_KEYS = [['contact', 'Contact'], ['strain', 'Strain'], ['genotype', 'Genotype'], ['tbg', 'TBG']];
export const BLANK = '__blank__';
export const emptyFilter = () => ({ q: '', min: '', max: '', ...Object.fromEntries(FILTER_KEYS.map(([k]) => [k, ''])) });
const fval = (r, k) => (k === 'genotype' ? genoKey(r.genotype) : String(r[k] ?? '').trim());
const flabel = (r, k) => (k === 'genotype' ? genoLabel(r.genotype) : String(r[k] ?? '').trim());

// Options for one filter dropdown: { values: [[value, label]], blank: bool }.
export function filterOptions(rows, k) {
  const m = new Map();
  let blank = false;
  for (const r of rows) {
    const v = fval(r, k);
    if (!v) { blank = true; continue; }
    if (!m.has(v)) m.set(v, flabel(r, k));
  }
  const values = [...m].sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
  return { values, blank };
}

export const filterActive = (f) => !!(f.q.trim() || f.min !== '' || f.max !== '' || FILTER_KEYS.some(([k]) => f[k]));

export function matches(row, f, now = new Date()) {
  for (const [k] of FILTER_KEYS) {
    const want = f[k];
    if (!want) continue;
    const v = fval(row, k);
    if (want === BLANK ? v !== '' : v !== want) return false;
  }
  const min = parseFloat(f.min), max = parseFloat(f.max);
  if (!Number.isNaN(min) || !Number.isNaN(max)) {
    const a = parseFloat(ageWeeks(row.dob, now));
    if (Number.isNaN(a) || (!Number.isNaN(min) && a < min) || (!Number.isNaN(max) && a > max)) return false;
  }
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = CAGE_COLUMNS.map((c) => cellText(row, c.key, now)).join('\n').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

// ---------- sorting ----------
// sort: { key, dir: 1 | -1 } or null (entry order: oldest first). Blanks always go last.
export function sortRows(rows, sort) {
  const base = rows.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  if (!sort?.key) return base;
  const k = sort.key === 'age' ? 'dob' : sort.key;
  const dir = sort.key === 'age' ? -sort.dir : sort.dir; // older animals have earlier DOBs
  const val = (r) => {
    if (k === 'dob') { const d = parseDate(r.dob); return d ? d.getTime() : null; }
    const v = String(r[k] ?? '').trim();
    return v || null;
  };
  return base.sort((a, b) => {
    const x = val(a), y = val(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const c = typeof x === 'number' ? x - y : x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
    return c * dir;
  });
}

// ---------- export ----------
// Rows as an array of arrays: a header row, then one row per cage, with the cells as shown.
export function toAoa(rows, now = new Date()) {
  return [CAGE_COLUMNS.map((c) => c.label), ...rows.map((r) => CAGE_COLUMNS.map((c) => cellText(r, c.key, now)))];
}

export function toCsv(aoa) {
  const q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return aoa.map((r) => r.map((v) => q(String(v))).join(',')).join('\r\n');
}
