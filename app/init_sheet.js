// One-time setup of an EMPTY colony Sheet: creates every tab from schema.js with its
// column names, and removes the Sheet's original empty tab(s). Refuses if any tab has data.
import { SCHEMA_VERSION, TABS, MANUAL_EDIT_WARNING } from './schema.js';

const quote = (title) => `'${title.replace(/'/g, "''")}'`;

// Returns the Sheets API batchUpdate requests. Pure: no network, so it can be unit-tested.
//   existing: [{ sheetId, title }] tabs currently in the Sheet (all empty)
export function setupRequests(existing, { user, now }) {
  const usedIds = new Set(existing.map((s) => s.sheetId));
  let nextId = 1000;
  const newId = () => { while (usedIds.has(nextId)) nextId++; usedIds.add(nextId); return nextId; };

  const text = (v, bold = false) => ({
    userEnteredValue: { stringValue: String(v) },
    ...(bold ? { userEnteredFormat: { textFormat: { bold: true } } } : {}),
  });

  const firstRows = {
    meta: [
      ['schema_version', SCHEMA_VERSION],
      ['note', MANUAL_EDIT_WARNING],
      ['created_at', now],
      ['created_by', user],
    ],
    events: [[now, user, 'meta', '', 'init_sheet', JSON.stringify({ schema_version: SCHEMA_VERSION })]],
  };

  const requests = [];
  // 1. Rename the old tabs out of the way, so a new tab can reuse a name like "cages".
  for (const s of existing) {
    requests.push({ updateSheetProperties: { properties: { sheetId: s.sheetId, title: `_old_${s.sheetId}` }, fields: 'title' } });
  }
  // 2. Add each tab, write its column names (bold, frozen) and any starting rows,
  //    and put a warning-only protection on row 1.
  Object.entries(TABS).forEach(([title, cols], index) => {
    const sheetId = newId();
    requests.push({
      addSheet: {
        properties: { sheetId, title, index, gridProperties: { rowCount: 1000, columnCount: Math.max(cols.length, 26), frozenRowCount: 1 } },
      },
    });
    const rows = [{ values: cols.map((c) => text(c, true)) }, ...(firstRows[title] || []).map((r) => ({ values: r.map((v) => text(v)) }))];
    requests.push({
      updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows, fields: 'userEnteredValue,userEnteredFormat.textFormat.bold' },
    });
    requests.push({
      addProtectedRange: {
        protectedRange: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, description: 'Column names used by the Falkner Colony app', warningOnly: true },
      },
    });
  });
  // 3. Delete the old empty tabs (a Sheet must always have one tab, so this comes last).
  for (const s of existing) requests.push({ deleteSheet: { sheetId: s.sheetId } });
  return requests;
}

// Reads the Sheet's tabs and checks that every one is empty.
//   api(url, body?) does an authorised GET (or POST with a JSON body) and returns the JSON.
export async function inspectSheet(api, id) {
  const ss = await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=sheets.properties(sheetId,title)`);
  const tabs = ss.sheets.map((s) => s.properties);
  const ranges = tabs.map((t) => `ranges=${encodeURIComponent(quote(t.title))}`).join('&');
  const { valueRanges = [] } = await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchGet?${ranges}`);
  const empty = valueRanges.every((vr) => !(vr.values || []).some((row) => row.some((v) => String(v).trim() !== '')));
  return { tabs, empty };
}

// Sets up the Sheet in one atomic batchUpdate: either every change applies or none does.
export async function initSheet(api, id, user) {
  const { tabs, empty } = await inspectSheet(api, id);
  if (!empty) throw new Error('The Sheet already has data in it, so it was left unchanged.');
  const requests = setupRequests(tabs, { user, now: new Date().toISOString() });
  await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, { requests });
}
