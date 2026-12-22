// Falkner Colony v2.
// Sign in with Google (drive.file scope), pick the colony Sheet with the Google Picker,
// then read and edit it through SheetsStore (live). An empty Sheet can be set up with the colony tabs.
import { CONFIG } from './config.js';
import { initSheet, inspectSheet } from './init_sheet.js';
import { SheetsStore } from './store/sheets.js';
import { DATA_TABLES } from './store/rows.js';
import { mountCages } from './ui/cages.js';
import { makeReader } from './reader/client.js';
import { fakeReader } from './reader/fake.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const LS = { cfg: 'fc.config', sheet: 'fc.sheetId' };
const SS = { token: 'fc.token' };
const FIXED_SHEET = CONFIG.SHEET_ID || ''; // when set, the app always opens this Sheet
const $ = (id) => document.getElementById(id);

let token = null;
let tokenClient = null;
let userEmail = '';

// ---------- config ----------
function config() {
  const local = JSON.parse(localStorage.getItem(LS.cfg) || '{}');
  return {
    CLIENT_ID: CONFIG.CLIENT_ID || local.CLIENT_ID || '',
    API_KEY: CONFIG.API_KEY || local.API_KEY || '',
    APP_ID: CONFIG.APP_ID || local.APP_ID || '',
  };
}
const configured = (c) => c.CLIENT_ID && c.APP_ID;

// ---------- UI helpers ----------
function status(msg, error = false) {
  $('status').textContent = msg;
  $('status').className = error ? 'error' : '';
}
function show(...ids) {
  for (const id of ['setup', 'pick', 'sheet']) $(id).hidden = !ids.includes(id);
}

// ---------- Google API calls ----------
// GET, or POST when a JSON body is given.
async function api(url, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { forgetToken(); throw Object.assign(new Error('Sign-in expired'), { status: 401 }); }
  if (!res.ok) {
    const detail = await res.json().then((j) => j.error?.message).catch(() => '');
    throw Object.assign(new Error(`${res.status} ${detail || res.statusText}`), { status: res.status });
  }
  return res.json();
}

function sheetIdFrom(text) {
  const m = String(text).match(/\/d\/([a-zA-Z0-9_-]{20,})/) || String(text).match(/^([a-zA-Z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

// ---------- sign-in ----------
function waitFor(test) {
  return new Promise((resolve) => {
    const t = setInterval(() => { if (test()) { clearInterval(t); resolve(); } }, 50);
  });
}

function saveToken(resp) {
  token = resp.access_token;
  sessionStorage.setItem(SS.token, JSON.stringify({ t: token, exp: Date.now() + (resp.expires_in - 60) * 1000 }));
}
function forgetToken() {
  token = null;
  sessionStorage.removeItem(SS.token);
}
function restoreToken() {
  const s = JSON.parse(sessionStorage.getItem(SS.token) || 'null');
  if (s && s.exp > Date.now()) token = s.t;
}

function signIn() {
  return new Promise((resolve, reject) => {
    tokenClient.callback = (resp) => (resp.error ? reject(new Error(resp.error)) : (saveToken(resp), resolve()));
    tokenClient.error_callback = (err) => reject(new Error(err.message || err.type));
    tokenClient.requestAccessToken();
  });
}

async function showUser() {
  const { user } = await api('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)');
  userEmail = user.emailAddress;
  $('who').textContent = `${user.displayName} (${user.emailAddress})`;
  $('signin').hidden = true;
  $('signout').hidden = false;
}

// ---------- Picker (grants drive.file access to the chosen Sheet) ----------
async function pickSheet(presetId) {
  const c = config();
  await waitFor(() => window.gapi);
  await new Promise((r) => gapi.load('picker', r));
  return new Promise((resolve) => {
    const P = google.picker;
    const sheets = () => new P.DocsView(P.ViewId.SPREADSHEETS).setMode(P.DocsViewMode.LIST);
    const builder = new P.PickerBuilder()
      .enableFeature(P.Feature.SUPPORT_DRIVES)
      .setOAuthToken(token);
    // Tab 1: the Sheet from the pasted link. Google sometimes can't find a file shared
    // only through a group this way, so the next tabs let the user browse for it.
    if (presetId) builder.addView(sheets().setFileIds(presetId).setLabel('From link'));
    builder.addView(sheets().setOwnedByMe(false).setLabel('Shared with me'));
    builder.addView(sheets().setLabel('All my Sheets'));
    if (c.API_KEY) builder.setDeveloperKey(c.API_KEY); // optional: try the Picker with only the OAuth token
    builder
      .setAppId(c.APP_ID)
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) resolve(data.docs[0].id);
        else if (data.action === google.picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}

// ---------- Sheet view ----------
async function loadSheet(id) {
  status('Reading the Sheet…');
  const [file, ss, check] = await Promise.all([
    api(`https://www.googleapis.com/drive/v3/files/${id}?fields=name,modifiedTime,ownedByMe,capabilities(canEdit)&supportsAllDrives=true`),
    api(`https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(title,gridProperties)`),
    inspectSheet(api, id),
  ]);
  $('sheet-title').textContent = ss.properties.title;
  const role = file.ownedByMe ? 'owner' : file.capabilities.canEdit ? 'editor' : 'viewer';
  $('sheet-meta').textContent = `Your access: ${role} · last modified ${new Date(file.modifiedTime).toLocaleString()}`;
  closeStore();
  $('tabs').replaceChildren();
  $('grid').replaceChildren();
  $('cages').replaceChildren();
  show('sheet');

  // An empty Sheet can be set up with the colony tabs, by anyone who can edit it.
  $('init').hidden = !(check.empty && file.capabilities.canEdit);
  $('init-run').onclick = () => runInit(id);
  if (check.empty) { status(file.capabilities.canEdit ? '' : 'This Sheet is empty.'); return; }

  // Read through the store; it re-checks the Sheet every 15 s and calls render() on changes.
  store = new SheetsStore({
    api, sheetId: id, user: userEmail,
    onError: (e) => status(e.status === 401 ? 'Sign-in expired: sign in again to see live updates.' : `Couldn't check for updates: ${e.message}`, true),
  });
  await store.load();
  const tabs = $('tabs');
  for (const t of VIEW_TABLES) {
    const b = document.createElement('button');
    b.dataset.table = t;
    b.onclick = () => { currentTable = t; render(); };
    tabs.append(b);
  }
  cagesView = mountCages($('cages'), { store, status, reader: photoReader() });
  store.subscribe(render);
  status('');
}

const VIEW_TABLES = [...DATA_TABLES, 'events'];
let store = null;
let currentTable = 'cages';
let cagesView = null;

function closeStore() {
  store?.stop();
  store = null;
  cagesView?.destroy();
  cagesView = null;
}

// Cages: the editable Cages tab. The other tables: a plain read-only view of their rows
// (active rows; archived ones counted) until their own tabs are built (M4, M5).
function render() {
  if (!store) return;
  const snap = store.snapshot();
  for (const b of $('tabs').children) {
    const t = b.dataset.table;
    const n = snap[t].filter((r) => !r.archived_at).length;
    b.textContent = t === 'cages' ? `Cages (${n})` : `${t} (${n}, read-only)`;
    b.classList.toggle('on', t === currentTable);
  }
  $('cages').hidden = currentTable !== 'cages';
  $('grid').hidden = currentTable === 'cages';
  if (currentTable === 'cages') { cagesView?.render(); return; }
  const all = snap[currentTable];
  const active = all.filter((r) => !r.archived_at);
  const rows = currentTable === 'events' ? active.slice(-50).reverse() : active.slice(0, 50);
  const cols = store.headers[currentTable];
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const c of cols) head.append(Object.assign(document.createElement('th'), { textContent: c }));
  const body = table.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    for (const c of cols) tr.insertCell().textContent = r[c];
  }
  const archived = all.length - active.length;
  const last = snap.events.at(-1);
  $('grid').replaceChildren(
    rows.length ? table : `No ${currentTable} yet.`,
    Object.assign(document.createElement('p'), {
      className: 'note',
      textContent: [
        `${active.length} row(s)${archived ? `, ${archived} archived` : ''}; showing ${currentTable === 'events' ? 'the latest' : 'the first'} 50 at most.`,
        last ? `Last change: ${last.action} in ${last.table} by ${last.user}, ${new Date(last.at).toLocaleString()}.` : '',
      ].join(' '),
    }),
  );
}

async function runInit(id) {
  if (!confirm('Create the colony tabs and column names in this Sheet? Its empty tab(s) will be replaced.')) return;
  $('init-run').disabled = true;
  status('Setting up the colony tabs…');
  try {
    await initSheet(api, id, userEmail);
    await loadSheet(id);
    status('Colony tabs created.');
  } catch (e) {
    status(`Setup failed: ${e.message}`, true);
  } finally {
    $('init-run').disabled = false;
  }
}

// ---------- flow ----------
async function openSheet(id, { pick = false } = {}) {
  try {
    if (pick) {
      const picked = await pickSheet(id);
      if (!picked) { status('No Sheet chosen.'); return; }
      id = picked;
    }
    localStorage.setItem(LS.sheet, id);
    await loadSheet(id);
  } catch (e) {
    if (e.status === 401) return start();
    if (e.status === 403 || e.status === 404) {
      $('sheet-url').value = `https://docs.google.com/spreadsheets/d/${id}/edit`;
      show('pick');
      status(pick
        ? `You don't have access to this Sheet with ${$('who').textContent}. Ask the lab admin to add you to the lab group, or sign in with another account.`
        : 'Confirm the colony Sheet in the file picker to let the app open it.', pick);
      return;
    }
    status(`Error: ${e.message}`, true);
  }
}

async function start() {
  const c = config();
  if (!configured(c)) {
    $('cfg-client').value = c.CLIENT_ID;
    $('cfg-key').value = c.API_KEY;
    $('cfg-app').value = c.APP_ID;
    show('setup');
    status('');
    return;
  }

  await waitFor(() => window.google?.accounts?.oauth2);
  tokenClient ??= google.accounts.oauth2.initTokenClient({ client_id: c.CLIENT_ID, scope: SCOPE, callback: () => {} });

  restoreToken();
  if (!token) {
    show();
    $('signin').hidden = false;
    $('signout').hidden = true;
    $('who').textContent = '';
    status('Sign in with the Google account you use for the lab group.');
    return;
  }

  try { await showUser(); } catch (e) { if (e.status === 401) return start(); throw e; }

  const fromHash = sheetIdFrom(new URLSearchParams(location.hash.slice(1)).get('sheet') || '');
  if (fromHash) history.replaceState(null, '', location.pathname);
  if (FIXED_SHEET) return openSheet(FIXED_SHEET);
  const saved = fromHash || localStorage.getItem(LS.sheet);
  if (saved) return openSheet(saved, { pick: !!fromHash });
  show('pick');
  status('');
}

// ---------- events ----------
$('signin').onclick = () => signIn().then(start).catch((e) => status(`Sign-in failed: ${e.message}`, true));
$('signout').onclick = () => {
  closeStore();
  if (token) google.accounts.oauth2.revoke(token, () => {});
  forgetToken();
  start();
};
$('cfg-save').onclick = () => {
  localStorage.setItem(LS.cfg, JSON.stringify({
    CLIENT_ID: $('cfg-client').value.trim(),
    API_KEY: $('cfg-key').value.trim(),
    APP_ID: $('cfg-app').value.trim(),
  }));
  start();
};
if (FIXED_SHEET) {
  // Only the colony Sheet can be opened: no link to paste, no switching.
  $('sheet-change').hidden = true;
  $('sheet-url').hidden = true;
  $('sheet-open').textContent = 'Open the colony Sheet';
  $('sheet-url').value = `https://docs.google.com/spreadsheets/d/${FIXED_SHEET}/edit`;
  $('pick-text').textContent = 'The first time, confirm the colony Sheet in Google\'s file picker so the app can open it. '
    + 'If it isn\'t listed under "From link", look under "Shared with me".';
}
$('sheet-open').onclick = () => {
  const id = FIXED_SHEET || sheetIdFrom($('sheet-url').value.trim());
  if (!id) return status('That doesn\'t look like a Google Sheet link.', true);
  openSheet(id, { pick: true });
};
$('sheet-change').onclick = () => {
  closeStore();
  localStorage.removeItem(LS.sheet);
  $('sheet-url').value = '';
  show('pick');
  status('');
};

start().catch((e) => status(`Error: ${e.message}`, true));

// The photo reader: the hosted function from config.js. On localhost, `?reader=fake` uses
// made-up readings instead, to try the review screen without the function (or any cost).
function photoReader() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local && new URLSearchParams(location.search).get('reader') === 'fake') return fakeReader({ delayMs: 400 });
  return makeReader({ url: CONFIG.READER_URL || '', getToken: () => token });
}
