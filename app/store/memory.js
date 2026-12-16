// In-memory Store for tests and an offline demo. Same rules as SheetsStore (see base.js).
import { BaseStore, emptySnapshot } from './base.js';
import { notFoundError } from './rows.js';

const clone = (x) => structuredClone(x);

export class MemoryStore extends BaseStore {
  // seed: { cages: [rows], … } full rows, as they would be stored
  constructor({ user = 'tester@example.com', now, canEdit = true, owner = false, seed = {} } = {}) {
    super({ user, now });
    this.backend = { ...emptySnapshot(), ...clone(seed) };
    this.canEdit = canEdit;
    this.isOwner = owner;
  }

  async load() {
    this.data = clone(this.backend);
    this.loaded = true;
    this._notify();
    return this.data;
  }

  // Test hook: another user changes the stored row, behind this store's back.
  externalUpdate(table, id, changes) {
    const row = this.backend[table].find((r) => r.id === id);
    Object.assign(row, changes);
  }

  async _readRow(table, id) {
    const row = this.backend[table].find((r) => r.id === id);
    if (!row) throw notFoundError(table, id);
    return clone(row);
  }
  async _writeRow(table, row) {
    const rows = this.backend[table];
    rows[rows.findIndex((r) => r.id === row.id)] = clone(row);
  }
  async _appendRow(table, row) { this.backend[table].push(clone(row)); }
  async _deleteRow(table, id) { this.backend[table] = this.backend[table].filter((r) => r.id !== id); }
  async _appendEvent(ev) { this.backend.events.push(clone(ev)); }
}
