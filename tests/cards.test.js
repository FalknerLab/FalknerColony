// Card rules and the reader client. Made-up cards and names only.
import { test, assert } from './harness.js';
import { mergeNotes, normaliseCard, planAdd, planRemove } from '../app/domain/cards.js';
import { makeReader } from '../app/reader/client.js';

const card = (o = {}) => ({ cage_id: '', sex_num: '', strain: '', dob: '', wean: '', location: '', protocol: '', contact: '', genotype: '', animals: '', tbg: '', ...o });
const cage = (id, n, o = {}) => ({ id, cage_id: `C0000090${n}`, contact: '', sex_num: '', strain: '', dob: '', wean_date: '', genotype: '', tbg: '', protocol: '', room: '', rack: '', column: '', notes: '', source_photo: '', archived_at: '', version: '1', ...o });

test('cards: a reading is normalised into cage fields', () => {
  const { fields, warnings } = normaliseCard(card({ cage_id: ' 902 ', sex_num: '3 f', dob: '1/5/2026', wean: 'soon', animals: 'L +/-;  R -/-', contact: ' Test  Person ' }));
  assert.equal(fields.cage_id, 'C00000902');
  assert.equal(fields.sex_num, '3F');
  assert.equal(fields.dob, '2026-01-05');
  assert.equal(fields.wean_date, '');
  assert.equal(fields.contact, 'Test Person');
  assert.equal(fields.notes, 'Animals: L +/-; R -/-');
  assert.ok(warnings[0].includes('Wean date "soon"'));
  assert.ok(normaliseCard(card()).warnings[0].startsWith('Cage ID not readable'));
  assert.ok(normaliseCard(card({ cage_id: 'X-1' })).warnings[0].includes('isn\'t C + 8 digits'));
});

test('cards: notes keep typed text; only the Animals part is replaced', () => {
  assert.equal(mergeNotes('', 'Animals: L +/-'), 'Animals: L +/-');
  assert.equal(mergeNotes('Mean male', 'Animals: L +/-'), 'Mean male; Animals: L +/-');
  assert.equal(mergeNotes('Mean male; Animals: L -/-; R -/-', 'Animals: L +/-'), 'Mean male; Animals: L +/-');
  assert.equal(mergeNotes('Mean male', ''), 'Mean male');
});

test('cards: new cages get the batch location and the photo name', () => {
  const [p] = planAdd([{ source: 'a.jpg', cards: [card({ cage_id: '901', location: 'Card room' })] }], [], { room: 'Room 1', rack: 'R2', column: '' });
  assert.equal(p.action, 'add');
  assert.equal(p.fields.room, 'Room 1', 'batch location wins over the card');
  assert.equal(p.fields.rack, 'R2');
  assert.equal(p.fields.source_photo, 'a.jpg');
  const [q] = planAdd([{ source: 'a.jpg', cards: [card({ cage_id: '901', location: 'Card room' })] }], [], {});
  assert.equal(q.fields.room, 'Card room', 'card location when no batch location');
});

test('cards: re-reading a cage updates it, keeps its location and never erases', () => {
  const cur = cage('x', 1, { strain: 'B6', genotype: 'WT', room: 'Room 9', notes: 'Mean male', contact: 'Test Person' });
  const [p] = planAdd([{ source: 'b.jpg', cards: [card({ cage_id: 'C00000901', genotype: 'Gene-A', animals: 'L +/-' })] }], [cur], { room: 'Room 1' });
  assert.equal(p.action, 'update');
  assert.deepEqual(p.changes.genotype, ['WT', 'Gene-A']);
  assert.equal(p.fields.room, 'Room 9', 'location kept');
  assert.equal(p.fields.strain, 'B6', 'blank reading keeps the value');
  assert.equal(p.fields.contact, 'Test Person');
  assert.equal(p.fields.notes, 'Mean male; Animals: L +/-');
  assert.deepEqual(p.changes.source_photo, ['', 'b.jpg']);
  const [same] = planAdd([{ source: 'c.jpg', cards: [card({ cage_id: '901', strain: 'B6' })] }], [cage('x', 1, { strain: 'B6' })]);
  assert.equal(same.action, 'same');
  assert.deepEqual(same.changes, {});
});

test('cards: a cage read twice is merged; archived IDs are flagged', () => {
  const plan = planAdd([
    { source: 'a.jpg', cards: [card({ cage_id: '901', strain: 'B6' })] },
    { source: 'b.jpg', cards: [card({ cage_id: 'C00000901', genotype: 'WT' }), card({ cage_id: '' }), card({ cage_id: '' })] },
  ], [cage('old', 1, { archived_at: '2026-01-01' })]);
  assert.equal(plan.length, 3, 'two unreadable cards stay separate');
  assert.equal(plan[0].fields.strain, 'B6');
  assert.equal(plan[0].fields.genotype, 'WT');
  assert.equal(plan[0].fields.source_photo, 'a.jpg, b.jpg');
  assert.ok(plan[0].warnings.some((w) => w.includes('Read more than once')));
  assert.ok(plan[0].warnings.some((w) => w.includes('archived cage has this ID')));
  assert.equal(plan[0].action, 'add');
});

test('cards: remove matches active cages by normalised ID', () => {
  const cages = [cage('a', 1), cage('b', 2, { archived_at: '2026-01-01' })];
  const { matches, unmatched } = planRemove([{ source: 'a.jpg', cage_ids: ['901', 'C00000902', '999'] }, { source: 'b.jpg', cage_ids: ['C00000901'] }], cages);
  assert.deepEqual(matches.map((m) => [m.row.id, m.sources]), [['a', ['a.jpg', 'b.jpg']]]);
  assert.deepEqual(unmatched.map((u) => [u.cage_id, u.archived]), [['C00000902', true], ['C00000999', false]]);
});

test('reader client: posts the photo with the sign-in token and maps errors', async () => {
  const sent = [];
  const reply = (status, body) => async (url, init) => { sent.push({ url, init }); return new Response(JSON.stringify(body), { status }); };
  const prepare = async () => ({ data: 'QUJD', mediaType: 'image/jpeg' });
  const file = new File(['x'], 'card.jpg', { type: 'image/jpeg' });
  const ok = makeReader({ url: 'https://reader.example/read', getToken: () => 'tok', prepare, fetchFn: reply(200, { cards: [] }) });
  assert.deepEqual(await ok.read('add', file), { cards: [] });
  assert.equal(sent[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(sent[0].init.body), { kind: 'add', image: 'QUJD', media_type: 'image/jpeg' });
  for (const [status, code] of [[401, 'not_signed_in'], [403, 'not_allowed'], [429, 'over_limit'], [422, 'unreadable'], [500, 'unavailable']]) {
    const r = makeReader({ url: 'u', getToken: () => 't', prepare, fetchFn: reply(status, { error: 'msg' }) });
    const e = await assert.rejects(() => r.read('remove', file), code);
    assert.equal(e.message, 'msg');
  }
  await assert.rejects(() => makeReader({ url: '', getToken: () => '' }).read('add', file), 'unavailable');
  const offline = makeReader({ url: 'u', getToken: () => 't', prepare, fetchFn: async () => { throw new TypeError('failed'); } });
  await assert.rejects(() => offline.read('add', file), 'unavailable');
});
