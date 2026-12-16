// A small in-memory stand-in for the Google Sheets and Drive REST calls the app makes,
// so SheetsStore and init_sheet can be tested without Google. Returns an `api(url, body?)`
// function with the same signature as the app's.
//
// Like Google, it drops trailing empty cells and rows from the values it returns.

const RANGE = /^(?:'((?:[^']|'')+)'|([^!:]+))(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?)?$/;

function colNumber(letters) {
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
}

export class FakeSheets {
  constructor({ tabs = [{ title: 'Sheet1' }], canEdit = true, ownedByMe = false } = {}) {
    this.tabs = tabs.map((t, i) => ({ sheetId: t.sheetId ?? i, title: t.title, rows: t.rows ?? [] }));
    this.file = { canEdit, ownedByMe };
    this.version = 0;
    this.calls = [];
    this.api = this.api.bind(this);
  }

  modifiedTime() { return new Date(Date.UTC(2026, 0, 1) + this.version * 1000).toISOString(); }
  touch() { this.version++; }

  tab(title) {
    const t = this.tabs.find((x) => x.title === title);
    if (!t) throw Object.assign(new Error(`400 Unable to parse range: ${title}`), { status: 400 });
    return t;
  }

  parse(range) {
    const m = RANGE.exec(range);
    if (!m) throw Object.assign(new Error(`400 Bad range ${range}`), { status: 400 });
    const title = m[1] ? m[1].replace(/''/g, "'") : m[2];
    return { tab: this.tab(title), col: m[3] ? colNumber(m[3]) : 1, row: m[4] ? Number(m[4]) : 1, endRow: m[6] ? Number(m[6]) : null };
  }

  read({ tab, row, endRow }) {
    const last = endRow ?? tab.rows.length;
    const out = tab.rows.slice(row - 1, last).map((r) => trimRow(r.map((v) => v ?? '')));
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  }

  write(tab, row, col, values) {
    values.forEach((vals, i) => {
      const r = (tab.rows[row - 1 + i] ??= []);
      vals.forEach((v, j) => { r[col - 1 + j] = v; });
    });
  }

  async api(url, body) {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname);
    this.calls.push({ method: body ? 'POST' : 'GET', path, body });

    if (path.startsWith('/drive/v3/files/')) {
      return { modifiedTime: this.modifiedTime(), ownedByMe: this.file.ownedByMe, capabilities: { canEdit: this.file.canEdit } };
    }
    const m = /^\/v4\/spreadsheets\/[^/:]+(.*)$/.exec(path);
    if (!m) throw new Error(`FakeSheets: unhandled ${url}`);
    const rest = m[1];
    const needEdit = () => { if (!this.file.canEdit) throw Object.assign(new Error('403 The caller does not have permission'), { status: 403 }); };

    if (rest === '' && !body) {
      return { properties: { title: 'Test colony' }, sheets: this.tabs.map((t) => ({ properties: { sheetId: t.sheetId, title: t.title } })) };
    }
    if (rest === '/values:batchGet') {
      return { valueRanges: u.searchParams.getAll('ranges').map((r) => ({ range: r, values: this.read(this.parse(r)) })) };
    }
    if (rest === '/values:batchUpdate') {
      needEdit();
      for (const d of body.data) { const p = this.parse(d.range); this.write(p.tab, p.row, p.col, d.values); }
      this.touch();
      return {};
    }
    if (rest.startsWith('/values/') && rest.endsWith(':append')) {
      needEdit();
      const p = this.parse(rest.slice('/values/'.length, -':append'.length));
      let last = p.tab.rows.length;
      while (last > 0 && !(p.tab.rows[last - 1] || []).some((v) => v !== '' && v != null)) last--;
      const row = last + 1;
      this.write(p.tab, row, 1, body.values);
      this.touch();
      return { updates: { updatedRange: `'${p.tab.title}'!A${row}:Z${row + body.values.length - 1}` } };
    }
    if (rest.startsWith('/values/')) {
      return { values: this.read(this.parse(rest.slice('/values/'.length))) };
    }
    if (rest === ':batchUpdate') {
      needEdit();
      for (const req of body.requests) this.request(req);
      this.touch();
      return {};
    }
    throw new Error(`FakeSheets: unhandled ${url}`);
  }

  request(req) {
    const [kind, a] = Object.entries(req)[0];
    const byId = (id) => this.tabs.find((t) => t.sheetId === id);
    switch (kind) {
      case 'updateSheetProperties': byId(a.properties.sheetId).title = a.properties.title; break;
      case 'addSheet': {
        const p = a.properties;
        if (this.tabs.some((t) => t.title === p.title)) throw new Error(`400 A sheet with the name "${p.title}" already exists.`);
        this.tabs.splice(p.index ?? this.tabs.length, 0, { sheetId: p.sheetId, title: p.title, rows: [] });
        break;
      }
      case 'updateCells':
        this.write(byId(a.start.sheetId), a.start.rowIndex + 1, a.start.columnIndex + 1,
          a.rows.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? '')));
        break;
      case 'addProtectedRange': break;
      case 'deleteSheet': this.tabs = this.tabs.filter((t) => t.sheetId !== a.sheetId); break;
      case 'deleteDimension': byId(a.range.sheetId).rows.splice(a.range.startIndex, a.range.endIndex - a.range.startIndex); break;
      default: throw new Error(`FakeSheets: unhandled request ${kind}`);
    }
  }
}

function trimRow(r) {
  let n = r.length;
  while (n > 0 && (r[n - 1] === '' || r[n - 1] == null)) n--;
  return r.slice(0, n);
}
