// The Cages tab: an editable table of the `cages` rows, with filters, sorting, genotype colours,
// an Add cage form, archive / restore, owner-only permanent delete, and Excel / CSV export.
//
//   const view = mountCages(element, { store, status });
//   view.render();     // after every store change (the caller subscribes)
//   view.destroy();
//
// Editing: a cell is saved when it loses focus or on Enter (Esc undoes the typing). Each save
// is checked against the row's version from when the cell was focused, so a change someone
// else made meanwhile is never overwritten: the row shows their values and a message says so.
import {
  BLANK, CAGE_COLUMNS, FILTER_KEYS, cellText, cleanCage, cleanValue, duplicateOf, emptyFilter,
  filterActive, filterOptions, isStandardCageId, matches, sortRows, suggestions, toAoa, toCsv,
} from '../domain/cages.js';
import { isoDate } from '../domain/dates.js';
import { genoColor, genoLegend } from '../domain/genotype.js';
import { version } from '../store/rows.js';
import { mountPhotos } from './photos.js';

const LIST_COLS = CAGE_COLUMNS.filter((c) => c.list);
const ADD_COLS = CAGE_COLUMNS.filter((c) => c.type !== 'calc');
const label = (key) => CAGE_COLUMNS.find((c) => c.key === key)?.label || key;
let mounts = 0;

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

export function mountCages(root, { store, reader = null, status = () => {}, now = () => new Date(), download = saveFile } = {}) {
  const uid = `cg${++mounts}`;
  const state = { filter: emptyFilter(), sort: null, archived: false };
  const trs = new Map();      // row id -> <tr>
  const saving = new Map();   // row id -> promise: one write at a time per row
  const listSig = new Map();  // column -> signature of its suggestion list
  const optSig = new Map();   // filter -> signature of its options
  const own = new Map();      // "id@version" -> version our own save moved that row to

  // ---------- layout ----------
  const q = el('input', { type: 'search', placeholder: 'Search all columns…', ariaLabel: 'Search all columns' });
  const selects = Object.fromEntries(FILTER_KEYS.map(([k, name]) => [k, el('select', { ariaLabel: `Filter by ${name}` })]));
  const min = el('input', { type: 'number', min: 0, step: 0.5, placeholder: 'Age ≥ wk', ariaLabel: 'Age at least (weeks)', className: 'cg-num' });
  const max = el('input', { type: 'number', min: 0, step: 0.5, placeholder: 'Age ≤ wk', ariaLabel: 'Age at most (weeks)', className: 'cg-num' });
  const clear = el('button', { type: 'button', textContent: 'Clear filters' });
  const archBox = el('input', { type: 'checkbox' });
  const count = el('span', { className: 'cg-count' });
  const addBtn = el('button', { type: 'button', textContent: '+ Add cage', className: 'cg-primary' });
  const xlsxBtn = el('button', { type: 'button', textContent: 'Download .xlsx' });
  const csvBtn = el('button', { type: 'button', textContent: '.csv' });
  const legend = el('div', { className: 'cg-legend' });
  const lists = el('div');
  const roNote = el('p', { className: 'note', textContent: 'You can view this Sheet but not change it.' });

  const form = el('form', { className: 'cg-add', hidden: true });
  const formInputs = {};
  for (const c of ADD_COLS) {
    const inp = el('input', { name: c.key, size: Math.max(6, c.width + 2), autocomplete: 'off' });
    if (c.list) inp.setAttribute('list', `${uid}-${c.key}`);
    if (c.key === 'dob') inp.placeholder = 'M/D/YYYY';
    if (c.key === 'cage_id') inp.placeholder = 'C00000000';
    if (c.key === 'sex_num') inp.placeholder = 'e.g. 3M';
    formInputs[c.key] = inp;
    form.append(el('label', {}, `${c.label} `, inp));
  }
  form.append(
    el('button', { type: 'submit', textContent: 'Add', className: 'cg-primary' }),
    el('button', { type: 'button', textContent: 'Close', onclick: () => { form.hidden = true; } }),
  );

  const table = el('table', { className: 'cg' });
  const thead = table.createTHead();
  const tbody = table.createTBody();
  const empty = el('p', { className: 'note' });

  const photoBar = el('span', { className: 'ph-bar' });
  const photoPanel = el('div');

  root.replaceChildren(
    el('div', { className: 'cg-bar' },
      addBtn, photoBar, q, ...Object.values(selects), min, max, clear,
      el('label', { className: 'cg-check' }, archBox, ' Show archived cages'),
      count,
      el('span', { className: 'cg-right' }, xlsxBtn, csvBtn)),
    roNote, form, photoPanel, legend,
    el('div', { className: 'cg-wrap' }, table),
    empty, lists,
  );

  // ---------- helpers ----------
  const rowsAll = () => store.snapshot().cages;
  const pool = () => rowsAll().filter((r) => (state.archived ? !!r.archived_at : !r.archived_at));
  const visible = () => sortRows(pool().filter((r) => matches(r, state.filter, now())), state.sort);

  function explain(e, what) {
    if (e.code === 'conflict') {
      const who = e.current?.updated_by || 'Someone else';
      return `${who} changed ${e.current?.cage_id || 'this cage'} a moment ago, so ${what} wasn't saved. `
        + 'The row now shows the latest values; make your change again if it\'s still needed.';
    }
    if (e.code === 'not_found') return `This cage was deleted by someone else, so ${what} wasn't saved.`;
    if (e.code === 'not_allowed') return e.message;
    if (e.status === 401) return 'Sign-in expired: sign in again, then redo the change.';
    return `Couldn't save ${what}: ${e.message}`;
  }

  // The version a row reached after our own saves starting from version v.
  function follow(id, v) {
    while (own.has(`${id}@${v}`)) v = own.get(`${id}@${v}`);
    return v;
  }

  // One write at a time per row, in order.
  function queue(id, job) {
    const run = (saving.get(id) || Promise.resolve()).then(job);
    const tail = run.catch(() => {}).finally(() => {
      if (saving.get(id) === tail) { saving.delete(id); paintRow(id); }
    });
    saving.set(id, tail);
    return run;
  }

  // ---------- header ----------
  function header() {
    const tr = el('tr');
    for (const c of CAGE_COLUMNS) {
      const on = state.sort?.key === c.key;
      const th = el('th', {
        textContent: c.label + (on ? (state.sort.dir === 1 ? ' ▲' : ' ▼') : ''),
        title: `Sort by ${c.label}`, tabIndex: 0, className: 'cg-sort',
      });
      th.setAttribute('aria-sort', on ? (state.sort.dir === 1 ? 'ascending' : 'descending') : 'none');
      const flip = () => {
        state.sort = !on ? { key: c.key, dir: 1 } : state.sort.dir === 1 ? { key: c.key, dir: -1 } : null;
        header();
        render();
      };
      th.onclick = flip;
      th.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); flip(); } };
      tr.append(th);
    }
    tr.append(el('th'));
    thead.replaceChildren(tr);
  }

  // ---------- rows ----------
  function makeRow(id) {
    const tr = el('tr');
    tr.dataset.id = id;
    for (const c of CAGE_COLUMNS) {
      const inp = el('input', { size: c.width + 1 });
      inp.dataset.k = c.key;
      inp.setAttribute('aria-label', c.label);
      if (c.type === 'calc') {
        inp.readOnly = true;
        inp.tabIndex = -1;
        inp.className = 'calc';
        inp.title = 'Calculated from DOB and today\'s date';
      } else {
        if (c.list) inp.setAttribute('list', `${uid}-${c.key}`);
        inp.onfocus = () => {
          const row = store.get('cages', id);
          inp.dataset.v = String(version(row));
          inp.dataset.orig = inp.value;
        };
        inp.onkeydown = (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); }
          if (ev.key === 'Escape') { inp.value = inp.dataset.orig ?? inp.value; inp.blur(); }
        };
        inp.onchange = () => commit(id, c.key, inp);
        inp.onblur = () => { if (!saving.has(id)) paintRow(id); };
      }
      tr.insertCell().append(inp);
    }
    const act = tr.insertCell();
    act.className = 'cg-act';
    act.append(
      el('button', { type: 'button', textContent: 'Archive', className: 'cg-archive', title: 'Hide this cage. It can be restored from "Show archived cages".', onclick: () => archive(id) }),
      el('button', { type: 'button', textContent: 'Restore', className: 'cg-restore', onclick: () => restore(id) }),
      el('button', { type: 'button', textContent: 'Delete', className: 'cg-purge', title: 'Sheet owner only: delete this archived cage for good', onclick: (ev) => purge(id, ev.currentTarget) }),
    );
    return tr;
  }

  function paintRow(id) {
    const tr = trs.get(id);
    const row = store.get('cages', id);
    if (!tr || !row) return;
    const arch = !!row.archived_at;
    const ro = arch || !store.canEdit;
    tr.style.backgroundColor = genoColor(row.genotype, 'row');
    tr.classList.toggle('cg-archived', arch);
    tr.title = arch ? `Archived by ${row.archived_by} on ${new Date(row.archived_at).toLocaleString()}` : '';
    for (const inp of tr.querySelectorAll('input')) {
      const k = inp.dataset.k;
      if (inp.className !== 'calc') inp.readOnly = ro;
      if (document.activeElement === inp || saving.has(id)) continue;
      const v = cellText(row, k, now());
      if (inp.value !== v) inp.value = v;
      if (k === 'cage_id') inp.classList.toggle('cg-odd', !!v && !isStandardCageId(v));
    }
    tr.querySelector('.cg-archive').hidden = arch || !store.canEdit;
    tr.querySelector('.cg-restore').hidden = !arch || !store.canEdit;
    tr.querySelector('.cg-purge').hidden = !arch || !store.canEdit || !store.isOwner;
  }

  // ---------- writes ----------
  function commit(id, key, inp) {
    const row = store.get('cages', id);
    if (!row) return;
    const revert = () => { inp.value = cellText(store.get('cages', id) || row, key, now()); };
    const r = cleanValue(key, inp.value);
    if (r.error) { status(r.error, true); revert(); return; }
    if (r.value === String(row[key] ?? '')) { if (document.activeElement !== inp) revert(); return; }
    if (key === 'cage_id') {
      const dup = duplicateOf(rowsAll(), r.value, id);
      if (dup) { status(`${r.value} is already in the table, so the Cage ID wasn't changed.`, true); revert(); return; }
    }
    const expect = parseInt(inp.dataset.v, 10) || version(row);
    const what = `your change to ${label(key)}`;
    status(`Saving ${label(key)}…`);
    queue(id, async () => {
      try {
        // A cell focused before one of our own saves to this row was based on that older version:
        // follow our own saves forward, so only someone else's change counts as a conflict.
        const base = follow(id, expect);
        const next = await store.update('cages', id, { [key]: r.value }, { expectVersion: base });
        own.set(`${id}@${base}`, version(next));
        status(`Saved ${label(key)} of ${next.cage_id || 'the cage'}.`);
      } catch (e) {
        status(explain(e, what), true);
        const fresh = store.get('cages', id);
        if (fresh) inp.value = cellText(fresh, key, now());
        inp.dataset.v = String(version(fresh));
      }
    });
  }

  async function add(ev) {
    ev.preventDefault();
    const raw = Object.fromEntries(Object.entries(formInputs).map(([k, i]) => [k, i.value]));
    const { fields, errors } = cleanCage(raw);
    if (errors.length) { status(errors.join(' '), true); return; }
    const dup = duplicateOf(rowsAll(), fields.cage_id);
    if (dup) { status(`${fields.cage_id} is already in the table.`, true); return; }
    const old = rowsAll().find((r) => r.archived_at && r.cage_id === fields.cage_id);
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    status(`Adding ${fields.cage_id}…`);
    try {
      await store.insert('cages', fields);
      status(`Added ${fields.cage_id}.${old ? ' (An archived cage has the same ID; it stays archived.)' : ''}`);
      for (const i of Object.values(formInputs)) i.value = '';
      formInputs.cage_id.focus();
    } catch (e) {
      status(explain(e, 'the new cage'), true);
    } finally {
      btn.disabled = false;
    }
  }

  function archive(id) {
    const row = store.get('cages', id);
    if (!row) return;
    status(`Archiving ${row.cage_id}…`);
    queue(id, async () => {
      try {
        await store.archive('cages', id, { expectVersion: follow(id, version(row)) });
        status(`Archived ${row.cage_id}. Tick "Show archived cages" to restore it.`);
      } catch (e) { status(explain(e, 'archiving'), true); }
    });
  }

  function restore(id) {
    const row = store.get('cages', id);
    if (!row) return;
    const dup = duplicateOf(rowsAll(), row.cage_id, id);
    if (dup) { status(`${row.cage_id} can't be restored: another cage with that ID is in the table.`, true); return; }
    status(`Restoring ${row.cage_id}…`);
    queue(id, async () => {
      try {
        await store.restore('cages', id, { expectVersion: follow(id, version(row)) });
        status(`Restored ${row.cage_id}.`);
      } catch (e) { status(explain(e, 'restoring'), true); }
    });
  }

  // Two clicks: the first arms the button, the second (within 4 s) deletes.
  function purge(id, btn) {
    const row = store.get('cages', id);
    if (!row) return;
    if (!btn.dataset.arm) {
      btn.dataset.arm = '1';
      btn.textContent = 'Confirm delete';
      btn.classList.add('armed');
      setTimeout(() => {
        if (btn.dataset.arm) { delete btn.dataset.arm; btn.textContent = 'Delete'; btn.classList.remove('armed'); }
      }, 4000);
      return;
    }
    delete btn.dataset.arm;
    status(`Deleting ${row.cage_id}…`);
    queue(id, async () => {
      try {
        await store.purge('cages', id);
        status(`Deleted ${row.cage_id} permanently. A copy is kept in the events tab.`);
      } catch (e) { status(explain(e, 'the delete'), true); }
    });
  }

  // ---------- export ----------
  const fileBase = () => `${state.archived ? 'archived_cages' : 'cages'}_${isoDate(now())}`;
  async function exportXlsx() {
    try {
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.aoa_to_sheet(toAoa(visible(), now()));
      ws['!cols'] = CAGE_COLUMNS.map((c) => ({ wch: Math.max(c.label.length, c.width * 1.4) + 2 }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, state.archived ? 'Archived cages' : 'Cages');
      const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      download(`${fileBase()}.xlsx`, new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    } catch (e) { status(`Excel export failed: ${e.message}. Try .csv.`, true); }
  }
  function exportCsv() {
    download(`${fileBase()}.csv`, new Blob(['\ufeff' + toCsv(toAoa(visible(), now()))], { type: 'text/csv;charset=utf-8' }));
  }

  // ---------- filters ----------
  function fillFilters(rows) {
    for (const [k, name] of FILTER_KEYS) {
      const s = selects[k];
      const { values, blank } = filterOptions(rows, k);
      const sig = JSON.stringify([values, blank]);
      if (optSig.get(k) !== sig) {
        optSig.set(k, sig);
        s.replaceChildren(
          el('option', { value: '', textContent: `${name}: all` }),
          ...values.map(([v, t]) => el('option', { value: v, textContent: t })),
          ...(blank ? [el('option', { value: BLANK, textContent: '(blank)' })] : []),
        );
      }
      const f = state.filter[k];
      if (f && (f === BLANK ? !blank : !values.some(([v]) => v === f))) state.filter[k] = ''; // that value is gone
      s.value = state.filter[k];
      s.classList.toggle('on', !!state.filter[k]);
    }
  }

  function fillLists(rows) {
    for (const c of LIST_COLS) {
      const vals = suggestions(rows, c.key);
      const sig = vals.join('\u0000');
      if (listSig.get(c.key) === sig) continue;
      listSig.set(c.key, sig);
      let dl = lists.querySelector(`#${uid}-${c.key}`);
      if (!dl) { dl = el('datalist', { id: `${uid}-${c.key}` }); lists.append(dl); }
      dl.replaceChildren(...vals.map((v) => el('option', { value: v })));
    }
  }

  // ---------- render ----------
  function render() {
    const all = rowsAll();
    const base = pool();
    fillFilters(base);
    fillLists(all);
    const shown = sortRows(base.filter((r) => matches(r, state.filter, now())), state.sort);
    // Never pull away the row being edited, even if it no longer matches the filters.
    const focusId = root.contains(document.activeElement) ? document.activeElement.closest?.('tr')?.dataset.id : null;
    if (focusId && !shown.some((r) => r.id === focusId)) {
      const r = base.find((x) => x.id === focusId);
      if (r) shown.push(r);
    }
    const keep = new Set(shown.map((r) => r.id));
    for (const [id, tr] of trs) if (!keep.has(id)) { tr.remove(); trs.delete(id); }
    shown.forEach((r, i) => {
      let tr = trs.get(r.id);
      if (!tr) { tr = makeRow(r.id); trs.set(r.id, tr); }
      if (tbody.children[i] !== tr) tbody.insertBefore(tr, tbody.children[i] || null);
      paintRow(r.id);
    });

    legend.replaceChildren(...genoLegend(base).map(({ key, label: text }) =>
      el('span', { className: 'chip' }, el('i', { style: `background:${genoColor(key, 'chip')}` }), text)));

    const active = filterActive(state.filter);
    const noun = state.archived ? 'archived cage' : 'cage';
    const n = base.length;
    count.textContent = `${active ? `${shown.length} of ` : ''}${n} ${noun}${n === 1 ? '' : 's'}`;
    clear.hidden = !active;
    q.classList.toggle('on', !!state.filter.q.trim());
    min.classList.toggle('on', state.filter.min !== '');
    max.classList.toggle('on', state.filter.max !== '');
    empty.textContent = shown.length ? ''
      : n ? 'No cages match the filters.'
        : state.archived ? 'No archived cages.' : `No cages yet.${store.canEdit ? ' Click "+ Add cage" to enter one.' : ''}`;
    addBtn.hidden = !store.canEdit || state.archived;
    photoBar.hidden = state.archived || !reader;
    photos?.render();
    if (state.archived) form.hidden = true;
    roNote.hidden = store.canEdit;
  }

  // ---------- events ----------
  addBtn.onclick = () => { form.hidden = !form.hidden; if (!form.hidden) formInputs.cage_id.focus(); };
  form.onsubmit = add;
  q.oninput = () => { state.filter.q = q.value; render(); };
  for (const [k] of FILTER_KEYS) selects[k].onchange = () => { state.filter[k] = selects[k].value; render(); };
  min.oninput = () => { state.filter.min = min.value; render(); };
  max.oninput = () => { state.filter.max = max.value; render(); };
  clear.onclick = () => {
    state.filter = emptyFilter();
    q.value = min.value = max.value = '';
    render();
  };
  archBox.onchange = () => { state.archived = archBox.checked; render(); };
  xlsxBtn.onclick = exportXlsx;
  csvBtn.onclick = exportCsv;

  const photos = reader ? mountPhotos({ bar: photoBar, panel: photoPanel, dropTarget: root, store, reader, status }) : null;
  header();
  render();
  return {
    render,
    destroy() { root.replaceChildren(); trs.clear(); },
    // for tests
    _state: state,
    _idle: () => Promise.all([...saving.values()]),
  };
}

// ---------- file download and SheetJS loading ----------
function saveFile(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

let xlsxLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  xlsxLoading ??= new Promise((resolve, reject) => {
    const s = el('script', { src: new URL('../vendor/xlsx.mini.min.js', import.meta.url).href });
    s.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('library did not load')));
    s.onerror = () => { xlsxLoading = null; reject(new Error('library did not load')); };
    document.head.append(s);
  });
  return xlsxLoading;
}
