// Store backed by the colony Google Sheet (docs/FRAMEWORK.md §3). Same rules as MemoryStore
// (see base.js); this file only maps rows to Sheet cells.
//
//   new SheetsStore({ api, sheetId, user, pollMs })
//   api(url, body?) does an authorised GET (or POST with a JSON body) and returns the JSON.
//
// Row lookups go by `id`, never by remembered row number alone: before every write the
// row is re-read and its id checked, so rows moved by hand are found again by reloading.
// Live updates: while someone is subscribed, a cheap Drive request every `pollMs` checks
// the file's modifiedTime, and the data is reloaded only when it changed.
import { BaseStore, emptySnapshot } from './base.js';
import { DATA_TABLES, StoreError, columns, notFoundError, rowToValues, valuesToRow } from './rows.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const TABLES = [...DATA_TABLES, 'events'];

export const quote = (title) => `'${title.replace(/'/g, "''")}'`;
export function colLetter(n) { // 1 -> A, 27 -> AA
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
// "'cages'!A5:X5" -> 5
export function firstRowOf(range) {
  const m = /!([A-Z]+)(\d+)/.exec(range || '');
  return m ? Number(m[2]) : null;
}

export class SheetsStore extends BaseStore {
  constructor({ api, sheetId, user, now, pollMs = 15000, onError = () => {} }) {
    super({ user, now });
    Object.assign(this, { api, sheetId, pollMs, onError });
    this.headers = {};    // table -> column names from row 1
    this.rowNum = {};     // table -> Map(id -> Sheet row number)
    this.tabIds = {};     // table -> sheetId of the tab (for deleting rows)
    this.modifiedTime = null;
    this.busy = 0;        // writes in progress: polling waits
    this.timer = null;
  }

  async load() {
    const id = this.sheetId;
    const [file, ss] = await Promise.all([
      this.api(`${DRIVE}/${id}?fields=modifiedTime,ownedByMe,capabilities(canEdit)&supportsAllDrives=true`),
      this.api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`),
    ]);
    const tabs = new Map(ss.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
    const missing = TABLES.filter((t) => !tabs.has(t));
    if (missing.length) throw new StoreError('not_set_up', `This Sheet isn't set up as a colony Sheet (missing tab(s): ${missing.join(', ')}).`);

    const ranges = TABLES.map((t) => `ranges=${encodeURIComponent(quote(t))}`).join('&');
    const { valueRanges } = await this.api(`${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE`);

    const data = emptySnapshot();
    TABLES.forEach((t, i) => {
      const [header = [], ...rows] = valueRanges[i].values || [];
      const names = header.map((h) => String(h).trim());
      const lacking = columns(t).filter((c) => !names.includes(c));
      if (lacking.length) throw new StoreError('not_set_up', `The "${t}" tab is missing column(s): ${lacking.join(', ')}.`);
      this.headers[t] = names;
      this.tabIds[t] = tabs.get(t);
      const index = new Map();
      rows.forEach((values, j) => {
        const row = valuesToRow(names, values);
        if (Object.values(row).every((v) => v === '')) return; // blank line
        data[t].push(row);
        if (row.id) index.set(row.id, j + 2); // +1 for the header, +1 because Sheet rows start at 1
      });
      this.rowNum[t] = index;
    });

    this.data = data;
    this.canEdit = !!file.capabilities?.canEdit;
    this.isOwner = !!file.ownedByMe;
    this.modifiedTime = file.modifiedTime;
    this.loaded = true;
    this._notify();
    return data;
  }

  _range(table, r) { return `${quote(table)}!A${r}:${colLetter(this.headers[table].length)}${r}`; }

  async _readRow(table, id) {
    const r = this.rowNum[table]?.get(id);
    if (r) {
      const { values = [] } = await this.api(`${SHEETS}/${this.sheetId}/values/${encodeURIComponent(this._range(table, r))}?valueRenderOption=UNFORMATTED_VALUE`);
      const row = valuesToRow(this.headers[table], values[0]);
      if (row.id === id) return row;
    }
    await this.load(); // the row moved (or is new to us): find it by id
    const row = this.get(table, id);
    if (!row) throw notFoundError(table, id);
    return { ...row };
  }

  async _writeRow(table, row) {
    await this._busy(() => this.api(`${SHEETS}/${this.sheetId}/values:batchUpdate`, {
      valueInputOption: 'RAW',
      data: [{ range: this._range(table, this.rowNum[table].get(row.id)), values: [rowToValues(this.headers[table], row)] }],
    }));
  }

  async _append(table, row) {
    const range = encodeURIComponent(`${quote(table)}!A1`);
    const res = await this._busy(() => this.api(
      `${SHEETS}/${this.sheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { values: [rowToValues(this.headers[table], row)] },
    ));
    return firstRowOf(res.updates?.updatedRange);
  }

  async _appendRow(table, row) {
    const r = await this._append(table, row);
    if (r) this.rowNum[table].set(row.id, r);
  }

  async _appendEvent(ev) { await this._append('events', ev); }

  async _deleteRow(table, id) {
    const r = this.rowNum[table].get(id);
    await this._busy(() => this.api(`${SHEETS}/${this.sheetId}:batchUpdate`, {
      requests: [{ deleteDimension: { range: { sheetId: this.tabIds[table], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }],
    }));
    // Rows below moved up by one.
    this.rowNum[table].delete(id);
    for (const [k, n] of this.rowNum[table]) if (n > r) this.rowNum[table].set(k, n - 1);
  }

  async _busy(fn) {
    this.busy++;
    try { return await fn(); } finally { this.busy--; }
  }

  // ---------- live updates ----------
  _started() {
    if (this.pollMs > 0 && !this.timer) this.timer = setInterval(() => this.poll(), this.pollMs);
  }
  _stopped() {
    clearInterval(this.timer);
    this.timer = null;
  }

  // Reloads if the Sheet changed since the last load. Returns true if it reloaded.
  async poll() {
    if (this.busy) return false;
    try {
      const { modifiedTime } = await this.api(`${DRIVE}/${this.sheetId}?fields=modifiedTime&supportsAllDrives=true`);
      if (modifiedTime === this.modifiedTime || this.busy) return false;
      await this.load();
      return true;
    } catch (e) {
      this.onError(e);
      return false;
    }
  }
}
