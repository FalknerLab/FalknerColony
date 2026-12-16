// The Store interface and the rules every implementation shares.
//
//   await store.load()                         read everything; returns the snapshot
//   store.snapshot()                           { cages: [rows], animals, matings, litters, contacts, events }
//   store.subscribe(fn) -> unsubscribe         fn(snapshot) now (if loaded) and after every change
//   await store.insert(table, fields)          -> new row
//   await store.update(table, id, changes, { expectVersion })
//   await store.archive(table, id, { expectVersion })   soft delete: sets archived_at/by
//   await store.restore(table, id)                      clears archived_at/by
//   await store.purge(table, id)               owner only, archived rows only: removes the row
//   store.stop()                               stop background polling
//
// Rows are plain objects of strings keyed by column name, archived rows included
// (callers hide rows with `archived_at`). Every write is checked against the row's current
// `version` first: if someone else changed it, a StoreError with code "conflict" and the
// current row is thrown instead of overwriting. Every write also appends to `events`.
//
// Subclasses implement the storage primitives:
//   _readRow(table, id)  fresh copy from the backend (throws not_found)
//   _writeRow(table, row), _appendRow(table, row), _deleteRow(table, id), _appendEvent(event)
import {
  AUDITED, DATA_TABLES, StoreError, changedRow, conflictError, eventRow, newRow, version,
} from './rows.js';

export const emptySnapshot = () => Object.fromEntries([...DATA_TABLES, 'events'].map((t) => [t, []]));

export class BaseStore {
  constructor({ user, now = () => new Date().toISOString() }) {
    this.user = user;
    this.now = now;
    this.data = emptySnapshot();
    this.loaded = false;
    this.canEdit = false;
    this.isOwner = false;
    this.subs = new Set();
  }

  snapshot() { return this.data; }
  get(table, id) { return this.data[table]?.find((r) => r.id === id); }

  subscribe(fn) {
    this.subs.add(fn);
    if (this.loaded) fn(this.data);
    if (this.subs.size === 1) this._started?.();
    return () => {
      this.subs.delete(fn);
      if (!this.subs.size) this._stopped?.();
    };
  }
  stop() { this.subs.clear(); this._stopped?.(); }
  _notify() { for (const fn of this.subs) fn(this.data); }

  _ctx() { return { user: this.user, now: this.now() }; }
  _requireEdit() {
    if (!this.canEdit) throw new StoreError('not_allowed', "You can view this Sheet but not change it.");
  }
  _cache(table, row) {
    const rows = this.data[table];
    const i = rows.findIndex((r) => r.id === row.id);
    if (i >= 0) rows[i] = row; else rows.push(row);
  }
  _uncache(table, id) { this.data[table] = this.data[table].filter((r) => r.id !== id); }
  async _log(table, id, action, changes, ctx) {
    const ev = eventRow(table, id, action, changes, ctx);
    await this._appendEvent(ev);
    this.data.events.push(ev);
  }

  async insert(table, fields) {
    this._requireEdit();
    const ctx = this._ctx();
    const row = newRow(table, fields, ctx);
    await this._appendRow(table, row);
    this._cache(table, row);
    await this._log(table, row.id, 'insert', fields, ctx);
    this._notify();
    return row;
  }

  async update(table, id, changes, { expectVersion } = {}) {
    return this._change(table, id, 'update', changes, { expectVersion });
  }

  async archive(table, id, { expectVersion } = {}) {
    if (!AUDITED.has(table)) throw new StoreError('bad_table', `Rows in ${table} can't be archived.`);
    const { user, now } = this._ctx();
    return this._change(table, id, 'archive', { archived_at: now, archived_by: user }, { expectVersion, allowReserved: true, needArchived: false });
  }

  async restore(table, id, { expectVersion } = {}) {
    if (!AUDITED.has(table)) throw new StoreError('bad_table', `Rows in ${table} can't be archived.`);
    return this._change(table, id, 'restore', { archived_at: '', archived_by: '' }, { expectVersion, allowReserved: true, needArchived: true });
  }

  async _change(table, id, action, changes, { expectVersion, allowReserved = false, needArchived } = {}) {
    this._requireEdit();
    const cached = this.get(table, id);
    const current = await this._readRow(table, id); // re-read: the Sheet is the truth
    const expected = expectVersion ?? version(cached ?? current);
    if (AUDITED.has(table) && version(current) !== expected) {
      this._cache(table, current);
      this._notify();
      throw conflictError(current);
    }
    if (needArchived === true && !current.archived_at) throw new StoreError('not_archived', 'This row isn\'t archived.');
    if (needArchived === false && current.archived_at) throw new StoreError('not_allowed', 'This row is already archived.');
    const ctx = this._ctx();
    const { row, diff } = changedRow(table, current, changes, { ...ctx, allowReserved });
    if (!Object.keys(diff).length) return current;
    await this._writeRow(table, row);
    this._cache(table, row);
    await this._log(table, id, action, diff, ctx);
    this._notify();
    return row;
  }

  async purge(table, id) {
    this._requireEdit();
    if (!this.isOwner) throw new StoreError('not_allowed', 'Only the Sheet owner can delete rows permanently.');
    const current = await this._readRow(table, id);
    if (AUDITED.has(table) && !current.archived_at) throw new StoreError('not_archived', 'Archive the row before deleting it permanently.');
    await this._deleteRow(table, id);
    this._uncache(table, id);
    await this._log(table, id, 'purge', { row: current }, this._ctx()); // keeps the deleted row recoverable
    this._notify();
  }
}
