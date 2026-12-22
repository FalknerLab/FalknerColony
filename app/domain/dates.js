// Dates: parsing, the stored form (YYYY-MM-DD), age in weeks and wean date. Pure functions.
// Derived values (age, wean status) are computed at render time and never stored.

export const WEAN_DAYS = 21;
const DAY = 864e5;

const valid = (y, m, d) => {
  const b = new Date(y, m - 1, d);
  return b.getFullYear() === y && b.getMonth() === m - 1 && b.getDate() === d ? b : null;
};

// Accepts YYYY-MM-DD, M/D/YYYY, M-D-YYYY, and a Sheets date serial number (a date typed into the
// Sheet by hand is read back as days since 1899-12-30). Returns a local-midnight Date, or null.
export function parseDate(s) {
  const t = String(s ?? '').trim();
  let x;
  if ((x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return valid(+x[1], +x[2], +x[3]);
  if ((x = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) return valid(+x[3], +x[1], +x[2]);
  if ((x = t.match(/^(\d{5})(\.\d+)?$/))) {
    const u = new Date(Date.UTC(1899, 11, 30) + +x[1] * DAY);
    return valid(u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate());
  }
  return null;
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtDate = (d) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
export const midnight = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate());

// The stored form of a date the user typed: '' for blank, YYYY-MM-DD, or null if it isn't a date.
export function normDate(s) {
  if (!String(s ?? '').trim()) return '';
  const d = parseDate(s);
  return d ? isoDate(d) : null;
}

// For display: M/D/YYYY, or the stored text as it is if it isn't a date.
export function showDate(s) {
  const d = parseDate(s);
  return d ? fmtDate(d) : String(s ?? '');
}

// Age in weeks with one decimal ("12.3"), or '' if there's no valid DOB or it's in the future.
export function ageWeeks(dob, now = new Date()) {
  const b = parseDate(dob);
  if (!b) return '';
  const days = Math.round((midnight(now) - b) / DAY);
  return days < 0 ? '' : (days / 7).toFixed(1);
}

// Wean date = DOB + 21 days. state: "before" (not yet), "today", "past" (overdue).
export function weanInfo(dob, now = new Date()) {
  const b = parseDate(dob);
  if (!b) return { wean: '', state: '', status: '' };
  const w = new Date(b.getFullYear(), b.getMonth(), b.getDate() + WEAN_DAYS);
  const days = Math.round((w - midnight(now)) / DAY);
  const pl = (n) => `${n} day${n === 1 ? '' : 's'}`;
  return {
    wean: isoDate(w),
    state: days > 0 ? 'before' : days === 0 ? 'today' : 'past',
    status: days > 0 ? `Weans in ${pl(days)}` : days === 0 ? 'Wean today' : `${pl(-days)} past wean date`,
  };
}
