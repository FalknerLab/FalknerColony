// Store tests. The same suite runs against MemoryStore and against SheetsStore on a fake
// Sheets API (tests/fake_sheets_api.js), so both follow the same rules.
// All cages and names here are made up.
import { test, assert } from './harness.js';
import { FakeSheets } from './fake_sheets_api.js';
import { MemoryStore } from '../app/store/memory.js';
import { SheetsStore } from '../app/store/sheets.js';
import { initSheet, inspectSheet } from '../app/init_sheet.js';
import { TABS, SCHEMA_VERSION } from '../app/schema.js';

const USER = 'tester@example.com';
function clock() {
  let t = 0;
  return () => new Date(Date.UTC(2026, 1, 1) + (t++) * 1000).toISOString();
}

// Each backend gives: store (loaded), reopen() -> a fresh loaded store on the same data,
// and externalUpdate(table, id, changes) -> someone else edits the stored row.
const backends = {
  async memory({ canEdit = true, owner = true } = {}) {
    const store = new MemoryStore({ user: USER, now: clock(), canEdit, owner });
    await store.load();
    return {
      store,
      async reopen() { const s = new MemoryStore({ user: USER, now: clock(), canEdit, owner, seed: store.backend }); await s.load(); return s; },
      externalUpdate: (table, id, changes) => store.externalUpdate(table, id, changes),
    };
  },
  async sheets({ canEdit = true, owner = true } = {}) {
    const fake = new FakeSheets({ ownedByMe: owner });
    await initSheet(fake.api, 'sheet1', 'setup@example.com');
    fake.file.canEdit = canEdit;
    const open = async () => { const s = new SheetsStore({ api: fake.api, sheetId: 'sheet1', user: USER, now: clock(), pollMs: 0 }); await s.load(); return s; };
    const store = await open();
    return {
      store, fake, reopen: open,
      externalUpdate(table, id, changes) {
        const rows = fake.tab(table).rows;
        const header = rows[0];
        const row = rows.find((r) => r[header.indexOf('id')] === id);
        for (const [k, v] of Object.entries(changes)) row[header.indexOf(k)] = v;
        fake.touch();
      },
    };
  },
};

const cage = { cage_id: 'C00000001', contact: 'Test Person', strain: 'TestStrain', sex_num: '2F' };

for (const [name, make] of Object.entries(backends)) {
  const t = (title, fn) => test(`[${name}] ${title}`, fn);

  t('loads an empty colony', async () => {
    const { store } = await make();
    for (const table of ['cages', 'animals', 'matings', 'litters', 'contacts']) assert.equal(store.snapshot()[table].length, 0, table);
  });

  t('insert fills id and audit columns, logs an event, and persists', async () => {
    const { store, reopen } = await make();
    const row = await store.insert('cages', cage);
    assert.ok(row.id.length >= 12, 'id');
    assert.equal(row.version, '1');
    assert.equal(row.created_by, USER);
    assert.equal(row.strain, 'TestStrain');
    const ev = store.snapshot().events.at(-1);
    assert.equal(ev.action, 'insert');
    assert.equal(ev.row_id, row.id);
    const again = (await reopen()).get('cages', row.id);
    assert.equal(again.cage_id, 'C00000001');
    assert.equal(again.version, '1');
  });

  t('update bumps version and logs only the changed columns', async () => {
    const { store, reopen } = await make();
    const row = await store.insert('cages', cage);
    const updated = await store.update('cages', row.id, { strain: 'Other', contact: 'Test Person' });
    assert.equal(updated.version, '2');
    assert.equal(updated.strain, 'Other');
    assert.deepEqual(JSON.parse(store.snapshot().events.at(-1).changes_json), { strain: ['TestStrain', 'Other'] });
    assert.equal((await reopen()).get('cages', row.id).strain, 'Other');
  });

  t('an update that changes nothing writes nothing', async () => {
    const { store } = await make();
    const row = await store.insert('cages', cage);
    const n = store.snapshot().events.length;
    const same = await store.update('cages', row.id, { strain: 'TestStrain' });
    assert.equal(same.version, '1');
    assert.equal(store.snapshot().events.length, n);
  });

  t('a row changed by someone else raises a conflict instead of overwriting', async () => {
    const { store, externalUpdate, reopen } = await make();
    const row = await store.insert('cages', cage);
    externalUpdate('cages', row.id, { strain: 'TheirStrain', version: '2', updated_by: 'other@example.com' });
    const e = await assert.rejects(() => store.update('cages', row.id, { strain: 'MyStrain' }), 'conflict');
    assert.equal(e.current.strain, 'TheirStrain');
    assert.equal(store.get('cages', row.id).strain, 'TheirStrain', 'cache refreshed');
    assert.equal((await reopen()).get('cages', row.id).strain, 'TheirStrain', 'not overwritten');
    const ok = await store.update('cages', row.id, { strain: 'MyStrain' }); // now based on the fresh row
    assert.equal(ok.version, '3');
  });

  t('expectVersion that is out of date raises a conflict', async () => {
    const { store } = await make();
    const row = await store.insert('cages', cage);
    await store.update('cages', row.id, { notes: 'a' });
    await assert.rejects(() => store.update('cages', row.id, { notes: 'b' }, { expectVersion: 1 }), 'conflict');
  });

  t('unknown and app-only columns are refused', async () => {
    const { store } = await make();
    await assert.rejects(() => store.insert('cages', { colour: 'red' }), 'bad_field');
    await assert.rejects(() => store.insert('cages', { version: '9' }), 'bad_field');
    const row = await store.insert('cages', cage);
    await assert.rejects(() => store.update('cages', row.id, { archived_at: 'x' }), 'bad_field');
    await assert.rejects(() => store.insert('rats', {}), 'bad_table');
  });

  t('archive and restore', async () => {
    const { store, reopen } = await make();
    const row = await store.insert('cages', cage);
    await assert.rejects(() => store.restore('cages', row.id), 'not_archived');
    const archived = await store.archive('cages', row.id);
    assert.ok(archived.archived_at, 'archived_at');
    assert.equal(archived.archived_by, USER);
    assert.ok((await reopen()).get('cages', row.id).archived_at, 'persisted');
    await assert.rejects(() => store.archive('cages', row.id), 'not_allowed');
    const restored = await store.restore('cages', row.id);
    assert.equal(restored.archived_at, '');
    assert.equal(store.snapshot().events.at(-1).action, 'restore');
  });

  t('purge: owner only, archived rows only, keeps the row in the event log', async () => {
    const { store, reopen } = await make();
    const row = await store.insert('cages', cage);
    await assert.rejects(() => store.purge('cages', row.id), 'not_archived');
    await store.archive('cages', row.id);
    await store.purge('cages', row.id);
    assert.equal(store.get('cages', row.id), undefined);
    assert.equal((await reopen()).get('cages', row.id), undefined);
    const ev = store.snapshot().events.at(-1);
    assert.equal(ev.action, 'purge');
    assert.equal(JSON.parse(ev.changes_json).row.cage_id, 'C00000001');
  });

  t('editors who are not the owner cannot purge', async () => {
    const { store } = await make({ owner: false });
    const row = await store.insert('cages', cage);
    await store.archive('cages', row.id);
    await assert.rejects(() => store.purge('cages', row.id), 'not_allowed');
  });

  t('viewers cannot write', async () => {
    const { store } = await make({ canEdit: false });
    await assert.rejects(() => store.insert('cages', cage), 'not_allowed');
  });

  t('subscribers hear about changes', async () => {
    const { store } = await make();
    const seen = [];
    const stop = store.subscribe((snap) => seen.push(snap.cages.length));
    await store.insert('cages', cage);
    stop();
    await store.insert('cages', { ...cage, cage_id: 'C00000002' });
    assert.deepEqual(seen, [0, 1]);
  });

  t('contacts have no version or archive', async () => {
    const { store } = await make();
    const c = await store.insert('contacts', { name: 'Test Person', aliases: 'TP' });
    assert.equal(c.version, undefined);
    const u = await store.update('contacts', c.id, { aliases: 'TP, T. Person' });
    assert.equal(u.aliases, 'TP, T. Person');
    await assert.rejects(() => store.archive('contacts', c.id), 'bad_table');
  });
}

// ---------- SheetsStore only ----------

test('[sheets] rows reordered by hand are found again by id', async () => {
  const { store, fake, reopen } = await backends.sheets();
  const a = await store.insert('cages', { ...cage, cage_id: 'C00000001' });
  const b = await store.insert('cages', { ...cage, cage_id: 'C00000002' });
  const rows = fake.tab('cages').rows;
  [rows[1], rows[2]] = [rows[2], rows[1]]; // someone sorted the tab
  fake.touch();
  await store.update('cages', a.id, { notes: 'moved' });
  const fresh = await reopen();
  assert.equal(fresh.get('cages', a.id).notes, 'moved');
  assert.equal(fresh.get('cages', b.id).notes, '', 'other row untouched');
});

test('[sheets] purging a row keeps later rows addressable', async () => {
  const { store, reopen } = await backends.sheets();
  const [a, , c] = [
    await store.insert('cages', { ...cage, cage_id: 'C00000001' }),
    await store.insert('cages', { ...cage, cage_id: 'C00000002' }),
    await store.insert('cages', { ...cage, cage_id: 'C00000003' }),
  ];
  await store.archive('cages', a.id);
  await store.purge('cages', a.id);
  await store.update('cages', c.id, { notes: 'still here' });
  const fresh = await reopen();
  assert.equal(fresh.snapshot().cages.length, 2);
  assert.equal(fresh.get('cages', c.id).notes, 'still here');
});

test('[sheets] poll reloads only when the Sheet changed', async () => {
  const { store, externalUpdate } = await backends.sheets();
  const row = await store.insert('cages', cage);
  await store.poll(); // catches up with our own write
  assert.equal(await store.poll(), false, 'no change');
  externalUpdate('cages', row.id, { notes: 'from elsewhere' });
  assert.equal(await store.poll(), true, 'changed');
  assert.equal(store.get('cages', row.id).notes, 'from elsewhere');
});

test('[sheets] columns are found by name, whatever their order', async () => {
  const { store, fake } = await backends.sheets();
  const row = await store.insert('cages', cage);
  for (const r of fake.tab('cages').rows) r.reverse(); // someone reordered the columns
  const fresh = new SheetsStore({ api: fake.api, sheetId: 'sheet1', user: USER, now: clock(), pollMs: 0 });
  await fresh.load();
  assert.equal(fresh.get('cages', row.id).strain, 'TestStrain');
  await fresh.update('cages', row.id, { strain: 'Other' });
  await fresh.load();
  assert.equal(fresh.get('cages', row.id).strain, 'Other');
});

test('[sheets] a Sheet that is not set up is refused', async () => {
  const fake = new FakeSheets();
  const store = new SheetsStore({ api: fake.api, sheetId: 'sheet1', user: USER, pollMs: 0 });
  await assert.rejects(() => store.load(), 'not_set_up');
});

// ---------- init_sheet ----------

test('[init] sets up an empty Sheet with every tab and column', async () => {
  const fake = new FakeSheets({ tabs: [{ title: 'Sheet1' }, { title: 'cages' }] });
  await initSheet(fake.api, 'sheet1', 'setup@example.com');
  assert.deepEqual(fake.tabs.map((t) => t.title), Object.keys(TABS));
  for (const [title, cols] of Object.entries(TABS)) assert.deepEqual(fake.tab(title).rows[0], cols, title);
  const meta = Object.fromEntries(fake.tab('meta').rows.slice(1));
  assert.equal(meta.schema_version, String(SCHEMA_VERSION));
  assert.equal(fake.tab('events').rows[1][4], 'init_sheet');
});

test('[init] refuses a Sheet that has data', async () => {
  const fake = new FakeSheets({ tabs: [{ title: 'Sheet1', rows: [['', 'something']] }] });
  assert.equal((await inspectSheet(fake.api, 'sheet1')).empty, false);
  await assert.rejects(() => initSheet(fake.api, 'sheet1', 'setup@example.com'));
  assert.deepEqual(fake.tabs.map((t) => t.title), ['Sheet1']);
});
