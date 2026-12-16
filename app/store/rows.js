// Row rules shared by every Store (docs/FRAMEWORK.md §3 "Reading, writing and staying live").
// Pure functions: no network, no DOM.
import { TABS } from '../schema.js';

// Tables the app reads and writes as rows. `events` is the append-only log; `meta` is settings.
export const DATA_TABLES = ['cages', 'animals', 'matings', 'litters', 'contacts'];
// Tables with audit columns (created_*, updated_*, version, archived_*).
export const AUDITED = new Set(['cages', 'animals', 'matings', 'litters']);
// Columns only the store sets.
const RESERVED = new Set(['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version', 'archived_at', 'archived_by']);

export class StoreError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = code; // conflict | not_found | not_allowed | not_archived | bad_field | bad_table | not_set_up
    Object.assign(this, extra);
  }
}

export const conflictError = (current) =>
  new StoreError('conflict', `${current.updated_by || 'Someone'} changed this row a moment ago.`, { current });
export const notFoundError = (table, id) => new StoreError('not_found', `No row ${id} in ${table}.`);

export function columns(table) {
  const cols = TABS[table];
  if (!cols) throw new StoreError('bad_table', `Unknown table "${table}".`);
  return cols;
}

export const version = (row) => parseInt(row?.version || '0', 10) || 0;

export function newId() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
}

const text = (v) => (v == null ? '' : String(v));

function checkFields(table, fields, { allowReserved = false } = {}) {
  const cols = new Set(columns(table));
  for (const k of Object.keys(fields)) {
    if (!cols.has(k)) throw new StoreError('bad_field', `"${k}" isn't a column of ${table}.`);
    if (RESERVED.has(k) && !allowReserved) throw new StoreError('bad_field', `"${k}" is set by the app, not by hand.`);
  }
}

// A new row with every schema column, a fresh id and the audit columns filled in.
export function newRow(table, fields, { user, now }) {
  checkFields(table, fields);
  const row = Object.fromEntries(columns(table).map((c) => [c, '']));
  for (const [k, v] of Object.entries(fields)) row[k] = text(v);
  row.id = newId();
  if (AUDITED.has(table)) Object.assign(row, { created_at: now, created_by: user, updated_at: now, updated_by: user, version: '1' });
  return row;
}

// Applies changes to a row. Returns the new row and a diff { column: [old, new] } (empty if nothing changed).
export function changedRow(table, row, changes, { user, now, allowReserved = false }) {
  checkFields(table, changes, { allowReserved });
  const next = { ...row };
  const diff = {};
  for (const [k, v] of Object.entries(changes)) {
    const value = text(v);
    if (text(row[k]) !== value) { diff[k] = [text(row[k]), value]; next[k] = value; }
  }
  if (Object.keys(diff).length && AUDITED.has(table)) {
    Object.assign(next, { updated_at: now, updated_by: user, version: String(version(row) + 1) });
  }
  return { row: next, diff };
}

export function eventRow(table, rowId, action, changes, { user, now }) {
  return { at: now, user, table, row_id: rowId, action, changes_json: changes ? JSON.stringify(changes) : '' };
}

// Sheet <-> row conversion, by column name (so column order in the Sheet doesn't matter).
export const valuesToRow = (header, values = []) => Object.fromEntries(header.map((h, i) => [h, text(values[i])]));
export const rowToValues = (header, row) => header.map((h) => text(row[h]));
