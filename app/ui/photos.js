// Add / Remove cages from photos of cage cards, inside the Cages tab.
//
//   const photos = mountPhotos({ bar, panel, dropTarget, store, reader, status });
//
// Add:    choose or drop photos -> where are these cages? (room / rack / column, or skip)
//         -> each photo is read -> review screen: one row per cage (new / update / no change),
//         every value editable, untick what shouldn't change -> Apply writes the ticked rows.
// Remove: choose photos -> the cage IDs are read -> review: the matching cages, ticked
//         -> Archive. (Archived cages can be restored from "Show archived cages".)
// Nothing is written before Apply / Archive.
import { CARD_FIELDS, planAdd, planRemove } from '../domain/cards.js';
import { CAGE_COLUMNS, cleanValue, duplicateOf, suggestions } from '../domain/cages.js';
import { showDate } from '../domain/dates.js';
import { version } from '../store/rows.js';

const LABEL = { ...Object.fromEntries(CAGE_COLUMNS.map((c) => [c.key, c.label])), wean_date: 'Wean date' };
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shown = (k, v) => (k === 'dob' || k === 'wean_date' ? showDate(v) : v);

export function mountPhotos({ bar, panel, dropTarget, store, reader, status = () => {} }) {
  let busy = false;
  let mode = 'add';
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const addBtn = el('button', { type: 'button', textContent: 'Add from photos' });
  const rmBtn = el('button', { type: 'button', textContent: 'Remove from photos' });
  bar.append(addBtn, rmBtn, file);
  panel.className = 'ph-panel';
  panel.hidden = true;

  const cages = () => store.snapshot().cages;
  const close = () => { panel.hidden = true; panel.replaceChildren(); busy = false; render(); };
  const choose = (m) => { if (busy) return; mode = m; file.value = ''; file.click(); };

  function render() {
    const ok = store.canEdit && reader?.configured;
    for (const b of [addBtn, rmBtn]) {
      b.disabled = busy || !ok;
      b.title = !reader?.configured ? 'Photo reading isn\'t set up yet.' : !store.canEdit ? 'You can view this Sheet but not change it.' : '';
    }
  }

  // ---------- step 1 (Add): where are these cages? ----------
  function askLocation(files) {
    return new Promise((resolve) => {
      const inputs = {};
      const box = el('div', { className: 'ph-loc' });
      for (const k of ['room', 'rack', 'column']) {
        const id = `ph-${k}-${Math.random().toString(36).slice(2, 7)}`;
        inputs[k] = el('input', { size: 8 });
        inputs[k].setAttribute('list', id);
        box.append(el('label', {}, `${LABEL[k]} `, inputs[k],
          el('datalist', { id }, ...suggestions(cages(), k).map((v) => el('option', { value: v })))));
      }
      const apply = el('button', { type: 'button', textContent: 'Continue', className: 'cg-primary' });
      const skip = el('button', { type: 'button', textContent: 'Skip' });
      const cancel = el('button', { type: 'button', textContent: 'Cancel' });
      apply.onclick = () => resolve(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])));
      skip.onclick = () => resolve({ room: '', rack: '', column: '' });
      cancel.onclick = () => resolve(null);
      panel.replaceChildren(
        el('h3', { textContent: 'Where are these cages?' }),
        el('p', { className: 'note', textContent: `${files.length === 1 ? `Cages read from ${files[0].name}` : `Every cage read from these ${files.length} photos`} go to the same place. New cages get this location; cages already in the table keep theirs. Or skip and fill it in later.` }),
        box, el('p', {}, apply, ' ', skip, ' ', cancel),
      );
      panel.hidden = false;
      inputs.room.focus();
    });
  }

  // ---------- step 2: read each photo ----------
  async function readAll(kind, files) {
    const list = el('ul', { className: 'ph-progress' });
    panel.replaceChildren(el('h3', { textContent: `Reading ${plural(files.length, 'photo')}…` }), list);
    panel.hidden = false;
    const readings = [];
    let failed = 0;
    for (const f of files) {
      const li = el('li', { textContent: `${f.name}: reading…` });
      list.append(li);
      try {
        const r = await reader.read(kind, f);
        readings.push({ source: f.name, ...r });
        const n = kind === 'add' ? (r.cards || []).length : (r.cage_ids || []).length;
        li.textContent = `${f.name}: ${kind === 'add' ? plural(n, 'card') : plural(n, 'cage ID')} read.`;
        li.className = n ? 'ok' : 'warn';
      } catch (e) {
        failed++;
        li.textContent = `${f.name}: couldn't read it (${e.message}).`;
        li.className = 'err';
        if (e.code === 'not_signed_in' || e.code === 'not_allowed' || e.code === 'over_limit' || e.code === 'unavailable') {
          status(e.message, true);
          if (e.code !== 'unavailable') break; // the rest would fail the same way
        }
      }
    }
    return { readings, list, failed };
  }

  // ---------- Add ----------
  async function runAdd(files) {
    busy = true; render();
    const loc = await askLocation(files);
    if (!loc) { close(); return; }
    const { readings, list } = await readAll('add', files);
    const plan = planAdd(readings, cages(), loc);
    if (!plan.length) {
      panel.replaceChildren(el('h3', { textContent: 'No cage cards found.' }), list,
        el('p', {}, el('button', { type: 'button', textContent: 'Close', onclick: close })));
      status('No cage cards were found in the photos.', true);
      return;
    }
    reviewAdd(plan, list);
  }

  function reviewAdd(plan, progress) {
    const table = el('table', { className: 'ph-review' });
    const hr = table.createTHead().insertRow();
    for (const t of ['', 'What', ...CARD_FIELDS.map((k) => LABEL[k] || k), 'Check']) hr.append(el('th', { textContent: t }));
    const body = table.createTBody();
    const rows = plan.map((p) => {
      const tr = body.insertRow();
      tr.className = `ph-${p.action}`;
      const tick = el('input', { type: 'checkbox', checked: p.action !== 'same', disabled: p.action === 'same' });
      tick.setAttribute('aria-label', `Apply ${p.cage_id || 'this card'}`);
      tr.insertCell().append(tick);
      tr.insertCell().textContent = { add: 'New cage', update: 'Update', same: 'No change' }[p.action];
      const inputs = {};
      for (const k of CARD_FIELDS) {
        const td = tr.insertCell();
        const v = p.fields[k] ?? '';
        const inp = el('input', { value: shown(k, v), size: Math.max(4, Math.min(16, String(shown(k, v)).length + 1)) });
        inp.dataset.k = k;
        inp.setAttribute('aria-label', LABEL[k] || k);
        if (p.action !== 'add') {
          if (k === 'cage_id') inp.readOnly = true;
          if (p.changes[k]) { td.className = 'ph-changed'; td.title = `Was: ${shown(k, p.changes[k][0]) || '(blank)'}`; }
          if (p.action === 'same') inp.readOnly = true;
        }
        inputs[k] = inp;
        td.append(inp);
      }
      const note = tr.insertCell();
      note.className = 'ph-warn';
      note.textContent = p.warnings.join(' ');
      return { p, tr, tick, inputs, note };
    });
    const count = () => rows.filter((r) => r.tick.checked).length;
    const apply = el('button', { type: 'button', className: 'cg-primary' });
    const sync = () => { apply.textContent = `Apply ${plural(count(), 'change')}`; apply.disabled = !count(); };
    for (const r of rows) r.tick.onchange = sync;
    sync();
    const cancel = el('button', { type: 'button', textContent: 'Cancel', onclick: () => { close(); status('Nothing was changed.'); } });
    const adds = plan.filter((p) => p.action === 'add').length;
    const ups = plan.filter((p) => p.action === 'update').length;
    const same = plan.length - adds - ups;
    panel.replaceChildren(
      el('h3', { textContent: 'Check the cards before anything changes' }),
      el('details', {}, el('summary', { textContent: 'Photos read' }), progress),
      el('p', { className: 'note', textContent: `${plural(adds, 'new cage')}, ${plural(ups, 'update')}${same ? `, ${same} already up to date` : ''}. Fix anything misread; untick what shouldn't change. Updated values are highlighted (hover for the old value). Location of cages already in the table is kept.` }),
      el('div', { className: 'ph-wrap' }, table),
      el('p', {}, apply, ' ', cancel),
    );
    apply.onclick = () => applyAdd(rows, apply, cancel);
  }

  async function applyAdd(rows, apply, cancel) {
    apply.disabled = true;
    cancel.disabled = true;
    let ok = 0, bad = 0;
    for (const r of rows) {
      if (!r.tick.checked) continue;
      r.tick.disabled = true;
      try {
        const values = {};
        for (const [k, inp] of Object.entries(r.inputs)) {
          const c = cleanValue(k === 'wean_date' ? 'dob' : k, inp.value);
          if (c.error) throw new Error(k === 'wean_date' ? c.error.replace('isn\'t a date', 'isn\'t a date (Wean date)') : c.error);
          values[k] = c.value;
        }
        if (r.p.action === 'add') {
          if (duplicateOf(cages(), values.cage_id)) throw new Error(`${values.cage_id} is already in the table.`);
          const fields = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
          fields.source_photo = r.p.fields.source_photo;
          await store.insert('cages', fields);
        } else {
          const cur = r.p.current;
          const changes = {};
          for (const [k, v] of Object.entries(values)) if (k !== 'cage_id' && v !== String(cur[k] ?? '')) changes[k] = v;
          if (Object.keys(changes).length) {
            changes.source_photo = r.p.sources.join(', ');
            await store.update('cages', cur.id, changes, { expectVersion: version(cur) });
          }
        }
        ok++;
        r.note.textContent = 'Saved.';
        r.tr.classList.add('ph-done');
      } catch (e) {
        bad++;
        r.note.textContent = e.code === 'conflict'
          ? `Not saved: ${e.current?.updated_by || 'someone'} changed this cage meanwhile. Check it in the table and redo the change.`
          : `Not saved: ${e.message}`;
        r.tr.classList.add('ph-failed');
      }
    }
    status(bad ? `${plural(ok, 'cage')} saved, ${bad} not saved (see the review list).` : `${plural(ok, 'cage')} saved from photos.`, !!bad);
    apply.hidden = true;
    cancel.disabled = false;
    cancel.textContent = 'Close';
    cancel.onclick = close;
  }

  // ---------- Remove ----------
  async function runRemove(files) {
    busy = true; render();
    const { readings, list } = await readAll('remove', files);
    const { matches, unmatched } = planRemove(readings, cages());
    const ul = el('ul', { className: 'ph-rm' });
    const ticks = matches.map(({ row }) => {
      const tick = el('input', { type: 'checkbox', checked: true });
      const what = [row.sex_num, row.strain, row.genotype, row.contact].filter(Boolean).join(', ');
      ul.append(el('li', {}, el('label', {}, tick, ` ${row.cage_id}${what ? ` (${what})` : ''}`)));
      return { tick, row };
    });
    const go = el('button', { type: 'button', className: 'cg-primary' });
    const sync = () => { const n = ticks.filter((t) => t.tick.checked).length; go.textContent = `Archive ${plural(n, 'cage')}`; go.disabled = !n; };
    for (const t of ticks) t.tick.onchange = sync;
    sync();
    const cancel = el('button', { type: 'button', textContent: matches.length ? 'Cancel' : 'Close', onclick: () => { close(); if (matches.length) status('Nothing was changed.'); } });
    panel.replaceChildren(
      el('h3', { textContent: matches.length ? `Archive ${plural(matches.length, 'cage')}?` : 'No matching cages to remove.' }),
      el('details', {}, el('summary', { textContent: 'Photos read' }), list),
      ...(matches.length ? [el('p', { className: 'note', textContent: 'Archived cages disappear from the table for everyone, and can be restored from "Show archived cages".' }), ul] : []),
      ...(unmatched.length ? [el('p', { className: 'note', textContent: `Not in the table: ${unmatched.map((u) => u.cage_id + (u.archived ? ' (already archived)' : '')).join(', ')}` })] : []),
      el('p', {}, ...(matches.length ? [go, ' '] : []), cancel),
    );
    go.onclick = async () => {
      go.disabled = true; cancel.disabled = true;
      let ok = 0, bad = 0;
      for (const { tick, row } of ticks) {
        if (!tick.checked) continue;
        tick.disabled = true;
        try { await store.archive('cages', row.id, { expectVersion: version(row) }); ok++; tick.parentElement.append(' ✓ archived'); } catch (e) {
          bad++;
          tick.parentElement.append(` ✗ not archived: ${e.code === 'conflict' ? `${e.current?.updated_by || 'someone'} changed it meanwhile` : e.message}`);
        }
      }
      status(bad ? `${plural(ok, 'cage')} archived, ${bad} not archived.` : `${plural(ok, 'cage')} archived.`, !!bad);
      go.hidden = true;
      cancel.disabled = false; cancel.textContent = 'Close'; cancel.onclick = close;
    };
  }

  // ---------- events ----------
  const start = (files) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    const skipped = files.length - imgs.length;
    if (skipped) status(`${plural(skipped, 'file')} skipped: not an image.`, true);
    if (!imgs.length || busy || !store.canEdit || !reader?.configured) return;
    (mode === 'remove' ? runRemove : runAdd)(imgs).catch((e) => { status(`Photo reading failed: ${e.message}`, true); close(); });
  };
  addBtn.onclick = () => choose('add');
  rmBtn.onclick = () => choose('remove');
  file.onchange = () => start([...file.files]);
  if (dropTarget) {
    dropTarget.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dropTarget.classList.add('ph-over'); } });
    dropTarget.addEventListener('dragleave', (e) => { if (e.target === dropTarget) dropTarget.classList.remove('ph-over'); });
    dropTarget.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dropTarget.classList.remove('ph-over');
      mode = 'add'; // dropping photos means Add; Remove goes through its button
      start([...e.dataTransfer.files]);
    });
  }
  render();
  return {
    render,
    get busy() { return busy; },
    start: (m, files) => { mode = m; start(files); }, // for tests
  };
}
