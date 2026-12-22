// Cages tab tests: the real UI module on a MemoryStore, in the browser's DOM. Made-up data only.
import { test, assert } from './harness.js';
import { MemoryStore } from '../app/store/memory.js';
import { mountCages } from '../app/ui/cages.js';

const NOW = new Date(2026, 2, 1);
function clock() {
  let t = 0;
  return () => new Date(Date.UTC(2026, 1, 1) + (t++) * 1000).toISOString();
}
const seedRow = (id, n, extra = {}) => ({
  id, cage_id: `C0000000${n}`, contact: 'Test Person', sex_num: '2F', strain: 'B6', dob: '2026-02-01', wean_date: '',
  genotype: 'WT', tbg: '', protocol: '', room: '', rack: '', column: '', notes: '', parent_cage_id: '', litter_id: '', source_photo: '',
  archived_at: '', archived_by: '', created_at: `2026-01-0${n}T00:00:00.000Z`, created_by: 'setup@example.com',
  updated_at: `2026-01-0${n}T00:00:00.000Z`, updated_by: 'setup@example.com', version: '1', ...extra,
});

async function setup({ canEdit = true, owner = false, seed = [seedRow('a', 1), seedRow('b', 2, { contact: 'Other Person', genotype: 'Gene-A' })] } = {}) {
  const store = new MemoryStore({ user: 'tester@example.com', now: clock(), canEdit, owner, seed: { cages: seed } });
  await store.load();
  const root = document.createElement('div');
  document.body.append(root);
  const msgs = [];
  const files = [];
  const view = mountCages(root, {
    store, now: () => NOW,
    status: (m, err = false) => msgs.push({ m, err }),
    download: (name, blob) => files.push({ name, blob }),
  });
  store.subscribe(() => view.render());
  const row = (cageId) => [...root.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('[data-k=cage_id]').value === cageId);
  const cell = (cageId, k) => row(cageId)?.querySelector(`[data-k=${k}]`);
  const last = () => msgs.at(-1) || {};
  async function edit(cageId, k, value) {
    const inp = cell(cageId, k);
    inp.focus();
    inp.value = value;
    inp.dispatchEvent(new Event('change'));
    inp.blur();
    await view._idle();
    return inp;
  }
  const cleanup = () => { store.stop(); root.remove(); };
  return { store, root, view, msgs, files, row, cell, last, edit, cleanup, ids: () => [...root.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('[data-k=cage_id]').value) };
}

test('ui: shows active cages with computed age, colours and a legend', async () => {
  const t = await setup();
  assert.deepEqual(t.ids(), ['C00000001', 'C00000002']);
  assert.equal(t.cell('C00000001', 'dob').value, '2/1/2026');
  assert.equal(t.cell('C00000001', 'age').value, '4.0');
  assert.ok(t.row('C00000002').style.backgroundColor, 'genotype tint');
  assert.equal(t.root.querySelectorAll('.cg-legend .chip').length, 2);
  assert.equal(t.root.querySelector('.cg-count').textContent, '2 cages');
  t.cleanup();
});

test('ui: Add cage normalises the ID and date, and refuses duplicates', async () => {
  const t = await setup();
  const form = t.root.querySelector('form.cg-add');
  t.root.querySelector('.cg-primary').click();
  assert.equal(form.hidden, false);
  form.elements.cage_id.value = '123';
  form.elements.dob.value = '1/5/2026';
  form.elements.contact.value = 'Test Person';
  form.requestSubmit();
  await new Promise((r) => setTimeout(r, 0));
  const added = t.store.snapshot().cages.find((r) => r.cage_id === 'C00000123');
  assert.ok(added, 'row added');
  assert.equal(added.dob, '2026-01-05');
  assert.equal(t.cell('C00000123', 'dob').value, '1/5/2026');
  assert.equal(form.elements.cage_id.value, '', 'form cleared');
  form.elements.cage_id.value = 'C00000001';
  form.requestSubmit();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(t.last().err && t.last().m.includes('already in the table'));
  assert.equal(t.store.snapshot().cages.length, 3);
  t.cleanup();
});

test('ui: editing a cell saves it, logs an event and bumps the version', async () => {
  const t = await setup();
  await t.edit('C00000001', 'strain', 'CD1');
  const r = t.store.get('cages', 'a');
  assert.equal(r.strain, 'CD1');
  assert.equal(r.version, '2');
  assert.equal(r.updated_by, 'tester@example.com');
  assert.equal(t.store.snapshot().events.at(-1).action, 'update');
  assert.equal(t.last().m, 'Saved Strain of C00000001.');
  t.cleanup();
});

test('ui: two quick edits in one row are both saved', async () => {
  const t = await setup();
  const a = t.cell('C00000001', 'room');
  const b = t.cell('C00000001', 'rack');
  b.focus(); a.focus(); // both cells focused at version 1
  a.value = 'Room 1'; a.dispatchEvent(new Event('change'));
  b.focus(); b.dataset.v = '1'; b.value = 'R2'; b.dispatchEvent(new Event('change'));
  b.blur();
  await t.view._idle();
  const r = t.store.get('cages', 'a');
  assert.equal(r.room, 'Room 1');
  assert.equal(r.rack, 'R2');
  assert.equal(r.version, '3');
  assert.ok(!t.msgs.some((m) => m.err), JSON.stringify(t.msgs));
  t.cleanup();
});

test('ui: bad values are refused and the cell is put back', async () => {
  const t = await setup();
  const inp = await t.edit('C00000001', 'dob', 'next week');
  assert.ok(t.last().err && t.last().m.includes('isn\'t a date'));
  assert.equal(inp.value, '2/1/2026');
  await t.edit('C00000001', 'cage_id', '2');
  assert.ok(t.last().m.includes('already in the table'));
  assert.equal(t.store.get('cages', 'a').cage_id, 'C00000001');
  t.cleanup();
});

test('ui: a change someone else made meanwhile is not overwritten', async () => {
  const t = await setup();
  const inp = t.cell('C00000001', 'genotype');
  inp.focus(); // version 1
  t.store.externalUpdate('cages', 'a', { genotype: 'Gene-B', version: '2', updated_by: 'someone@example.com' });
  inp.value = 'Gene-C';
  inp.dispatchEvent(new Event('change'));
  inp.blur();
  await t.view._idle();
  assert.equal(t.store.get('cages', 'a').genotype, 'Gene-B');
  assert.equal(inp.value, 'Gene-B', 'cell shows their value');
  assert.ok(t.last().err && t.last().m.startsWith('someone@example.com changed C00000001'));
  t.cleanup();
});

test('ui: archive hides a cage; Show archived lists it; Restore brings it back', async () => {
  const t = await setup();
  t.row('C00000001').querySelector('.cg-archive').click();
  await t.view._idle();
  assert.deepEqual(t.ids(), ['C00000002']);
  assert.ok(t.store.get('cages', 'a').archived_at);
  const box = t.root.querySelector('.cg-check input');
  box.checked = true; box.dispatchEvent(new Event('change'));
  assert.deepEqual(t.ids(), ['C00000001']);
  assert.equal(t.cell('C00000001', 'strain').readOnly, true, 'archived rows are read-only');
  assert.equal(t.row('C00000001').querySelector('.cg-purge').hidden, true, 'delete is owner-only');
  t.row('C00000001').querySelector('.cg-restore').click();
  await t.view._idle();
  assert.equal(t.store.get('cages', 'a').archived_at, '');
  box.checked = false; box.dispatchEvent(new Event('change'));
  assert.deepEqual(t.ids(), ['C00000001', 'C00000002']);
  t.cleanup();
});

test('ui: restore is refused while another cage has the same ID', async () => {
  const t = await setup({ seed: [seedRow('a', 1, { archived_at: '2026-01-09T00:00:00.000Z', archived_by: 'x@example.com' }), seedRow('b', 1)] });
  const box = t.root.querySelector('.cg-check input');
  box.checked = true; box.dispatchEvent(new Event('change'));
  t.row('C00000001').querySelector('.cg-restore').click();
  await t.view._idle();
  assert.ok(t.last().err && t.last().m.includes('can\'t be restored'));
  assert.ok(t.store.get('cages', 'a').archived_at);
  t.cleanup();
});

test('ui: the owner can delete an archived cage with two clicks', async () => {
  const t = await setup({ owner: true, seed: [seedRow('a', 1, { archived_at: '2026-01-09T00:00:00.000Z', archived_by: 'x@example.com' })] });
  const box = t.root.querySelector('.cg-check input');
  box.checked = true; box.dispatchEvent(new Event('change'));
  const del = t.row('C00000001').querySelector('.cg-purge');
  assert.equal(del.hidden, false);
  del.click();
  assert.equal(del.textContent, 'Confirm delete');
  assert.equal(t.store.snapshot().cages.length, 1, 'first click only arms');
  del.click();
  await t.view._idle();
  assert.equal(t.store.snapshot().cages.length, 0);
  assert.equal(t.store.snapshot().events.at(-1).action, 'purge');
  t.cleanup();
});

test('ui: viewers get a read-only table', async () => {
  const t = await setup({ canEdit: false });
  assert.equal(t.cell('C00000001', 'strain').readOnly, true);
  assert.equal(t.root.querySelector('.cg-primary').hidden, true, 'no Add cage');
  assert.equal(t.row('C00000001').querySelector('.cg-archive').hidden, true);
  assert.equal(t.root.querySelector('p.note').hidden, false, 'read-only note');
  t.cleanup();
});

test('ui: filters, search and sorting', async () => {
  const t = await setup();
  const contact = t.root.querySelector('select[aria-label="Filter by Contact"]');
  contact.value = 'Other Person'; contact.dispatchEvent(new Event('change'));
  assert.deepEqual(t.ids(), ['C00000002']);
  assert.equal(t.root.querySelector('.cg-count').textContent, '1 of 2 cages');
  t.root.querySelector('.cg-bar button:not(.cg-primary)').click(); // Clear filters
  assert.deepEqual(t.ids(), ['C00000001', 'C00000002']);
  const q = t.root.querySelector('input[type=search]');
  q.value = 'gene-a'; q.dispatchEvent(new Event('input'));
  assert.deepEqual(t.ids(), ['C00000002']);
  q.value = ''; q.dispatchEvent(new Event('input'));
  const th = [...t.root.querySelectorAll('th')].find((h) => h.textContent.startsWith('Contact'));
  th.click();
  assert.deepEqual(t.ids(), ['C00000002', 'C00000001'], 'Other Person before Test Person');
  t.cleanup();
});

test('ui: export downloads the visible rows as CSV and Excel', async () => {
  const t = await setup();
  t.root.querySelector('.cg-right button:last-child').click();
  assert.equal(t.files[0].name, 'cages_2026-03-01.csv');
  const csv = await t.files[0].blob.text();
  assert.ok(csv.includes('Cage ID,Contact') && csv.includes('C00000002,Other Person'), csv);
  t.root.querySelector('.cg-right button:first-child').click();
  for (let i = 0; i < 100 && t.files.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(t.files[1]?.name, 'cages_2026-03-01.xlsx', JSON.stringify(t.msgs.at(-1)));
  const wb = window.XLSX.read(await t.files[1].blob.arrayBuffer());
  const aoa = window.XLSX.utils.sheet_to_json(wb.Sheets.Cages, { header: 1 });
  assert.equal(aoa[2][0], 'C00000002');
  t.cleanup();
});
