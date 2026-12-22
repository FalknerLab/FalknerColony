// Add / Remove from photos: the real Cages tab with a fake reader on a MemoryStore. Made-up data only.
import { test, assert } from './harness.js';
import { MemoryStore } from '../app/store/memory.js';
import { mountCages } from '../app/ui/cages.js';
import { fakeReader } from '../app/reader/fake.js';
import { makeReader } from '../app/reader/client.js';

const NOW = new Date(2026, 2, 1);
const tick = () => new Promise((r) => setTimeout(r, 0));
async function until(fn, what) {
  for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error(`timed out waiting for ${what}`);
}
const photo = (name = 'card.jpg') => new File(['x'], name, { type: 'image/jpeg' });
const card = (o) => ({ cage_id: '', sex_num: '', strain: '', dob: '', wean: '', location: '', protocol: '', contact: '', genotype: '', animals: '', tbg: '', ...o });
const row = (id, n, o = {}) => ({
  id, cage_id: `C0000090${n}`, contact: 'Test Person', sex_num: '2F', strain: 'B6', dob: '2026-01-05', wean_date: '', genotype: 'WT', tbg: '', protocol: '',
  room: 'Room 9', rack: 'R1', column: 'C', notes: 'Mean male', parent_cage_id: '', litter_id: '', source_photo: '',
  archived_at: '', archived_by: '', created_at: '2026-01-01T00:00:00.000Z', created_by: 'setup@example.com', updated_at: '2026-01-01T00:00:00.000Z', updated_by: 'setup@example.com', version: '1', ...o,
});

async function setup({ reader = fakeReader(), seed = [], canEdit = true } = {}) {
  const store = new MemoryStore({ user: 'tester@example.com', canEdit, seed: { cages: seed } });
  await store.load();
  const root = document.createElement('div');
  root.id = 'cages';
  document.body.append(root);
  const msgs = [];
  const view = mountCages(root, { store, reader, now: () => NOW, status: (m, err = false) => msgs.push({ m, err }) });
  store.subscribe(() => view.render());
  const panel = root.querySelector('.ph-panel');
  // Buttons of the photo flow are looked up in its panel first, then in the bar.
  const find = (scope, text) => [...scope.querySelectorAll('button')].find((b) => b.textContent.startsWith(text));
  const button = (text) => find(panel, text) || find(root.querySelector('.ph-bar'), text);
  const fileInput = root.querySelector('.ph-bar input[type=file]');
  function choose(mode, files) {
    button(mode === 'add' ? 'Add from photos' : 'Remove from photos').click();
    Object.defineProperty(fileInput, 'files', { value: files, configurable: true });
    fileInput.dispatchEvent(new Event('change'));
  }
  return { store, root, panel, msgs, button, choose, last: () => msgs.at(-1) || {}, cleanup: () => { store.stop(); root.remove(); } };
}

test('photos: Add asks for a location, shows the review, and writes only on Apply', async () => {
  const t = await setup();
  t.choose('add', [photo('a.jpg')]);
  await until(() => t.panel.textContent.includes('Where are these cages?'), 'location step');
  const [room, rack] = t.panel.querySelectorAll('.ph-loc input');
  room.value = 'Room 1'; rack.value = 'R2';
  t.button('Continue').click();
  await until(() => t.panel.querySelector('table.ph-review'), 'review');
  const rows = [...t.panel.querySelectorAll('table.ph-review tbody tr')];
  assert.equal(rows.length, 2);
  assert.equal(t.store.snapshot().cages.length, 0, 'nothing written before Apply');
  const second = rows[1].querySelector('[data-k=strain]');
  second.value = 'CD1'; // fix a misread
  t.button('Apply 2 changes').click();
  await until(() => t.button('Close'), 'apply done');
  const cages = t.store.snapshot().cages;
  assert.equal(cages.length, 2);
  const a = cages.find((c) => c.cage_id === 'C00000901');
  assert.equal(a.room, 'Room 1');
  assert.equal(a.rack, 'R2');
  assert.equal(a.dob, '2026-01-05');
  assert.equal(a.wean_date, '2026-01-26');
  assert.equal(a.notes, 'Animals: L +/-; R -/-; B +/-');
  assert.equal(a.source_photo, 'a.jpg');
  assert.equal(cages.find((c) => c.cage_id === 'C00000902').strain, 'CD1');
  assert.equal(t.last().m, '2 cages saved from photos.');
  t.button('Close').click();
  assert.equal(t.panel.hidden, true);
  t.cleanup();
});

test('photos: re-reading a cage updates it and keeps its location; unticked rows are skipped', async () => {
  const reader = fakeReader({ add: () => ({ cards: [card({ cage_id: '901', genotype: 'Gene-A', animals: 'L +/-' }), card({ cage_id: '905', strain: 'B6' })] }) });
  const t = await setup({ reader, seed: [row('x', 1)] });
  t.choose('add', [photo('b.jpg')]);
  await until(() => t.button('Skip'), 'location step');
  t.button('Skip').click();
  await until(() => t.panel.querySelector('table.ph-review'), 'review');
  const rows = [...t.panel.querySelectorAll('table.ph-review tbody tr')];
  assert.equal(rows[0].cells[1].textContent, 'Update');
  assert.ok(rows[0].querySelector('.ph-changed [data-k=genotype]'), 'changed value highlighted');
  rows[1].querySelector('input[type=checkbox]').click(); // untick the new cage
  t.button('Apply 1 change').click();
  await until(() => t.button('Close'), 'apply done');
  const x = t.store.get('cages', 'x');
  assert.equal(x.genotype, 'Gene-A');
  assert.equal(x.room, 'Room 9', 'location kept');
  assert.equal(x.notes, 'Mean male; Animals: L +/-');
  assert.equal(x.version, '2');
  assert.equal(t.store.snapshot().cages.length, 1, 'unticked new cage not added');
  t.cleanup();
});

test('photos: a change made meanwhile by someone else is not overwritten', async () => {
  const reader = fakeReader({ add: () => ({ cards: [card({ cage_id: '901', genotype: 'Gene-A' })] }) });
  const t = await setup({ reader, seed: [row('x', 1)] });
  t.choose('add', [photo()]);
  await until(() => t.button('Skip'), 'location step');
  t.button('Skip').click();
  await until(() => t.panel.querySelector('table.ph-review'), 'review');
  t.store.externalUpdate('cages', 'x', { genotype: 'Gene-B', version: '2', updated_by: 'someone@example.com' });
  await t.store.load(); // a poll picks up their change before Apply is clicked
  t.button('Apply 1 change').click();
  await until(() => t.button('Close'), 'apply done');
  assert.equal(t.store.get('cages', 'x').genotype, 'Gene-B');
  assert.ok(t.panel.querySelector('.ph-failed td.ph-warn').textContent.includes('someone@example.com changed this cage'));
  assert.ok(t.last().err);
  t.cleanup();
});

test('photos: Remove archives the matching cages after confirmation', async () => {
  const reader = fakeReader({ remove: () => ({ cage_ids: ['901', 'C00000999'] }) });
  const t = await setup({ reader, seed: [row('x', 1), row('y', 2)] });
  t.choose('remove', [photo()]);
  await until(() => t.button('Archive 1'), 'review');
  assert.ok(t.panel.textContent.includes('Not in the table: C00000999'));
  assert.equal(t.store.get('cages', 'x').archived_at, '', 'nothing archived before confirming');
  t.button('Archive 1 cage').click();
  await until(() => t.button('Close'), 'done');
  assert.ok(t.store.get('cages', 'x').archived_at);
  assert.equal(t.store.get('cages', 'y').archived_at, '');
  t.cleanup();
});

test('photos: reader errors are reported and nothing is written', async () => {
  const reader = fakeReader({ add: () => { throw Object.assign(new Error('You\'re not allowed to use the photo reader.'), { code: 'not_allowed' }); } });
  const t = await setup({ reader });
  t.choose('add', [photo('a.jpg'), photo('b.jpg')]);
  await until(() => t.button('Skip'), 'location step');
  t.button('Skip').click();
  await until(() => t.panel.textContent.includes('No cage cards found'), 'result');
  assert.ok(t.msgs.some((m) => m.err && m.m.includes('not allowed')));
  assert.equal(reader.calls.length, 1, 'stops after a permission error');
  assert.equal(t.store.snapshot().cages.length, 0);
  t.cleanup();
});

test('photos: buttons are off without a reader address or edit access', async () => {
  const off = await setup({ reader: makeReader({ url: '', getToken: () => '' }) });
  assert.equal(off.button('Add from photos').disabled, true);
  assert.ok(off.button('Add from photos').title.includes('isn\'t set up'));
  off.cleanup();
  const viewer = await setup({ canEdit: false });
  assert.equal(viewer.button('Remove from photos').disabled, true);
  viewer.cleanup();
});
