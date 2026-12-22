// Genotype colours: the same genotype (ignoring notes in parentheses, and case) always gets the
// same colour, for every viewer. Pure functions.

const HUES = [210, 25, 140, 120, 50, 0, 175, 320, 95, 195, 70, 350]; // no purples: purple is reserved below
const FIXED = { 'esr1-cre': [270, 65, 72] };                         // genotype (lowercase) -> [hue, sat %, light %]

export const genoKey = (v) => String(v ?? '').replace(/\s*\(.*$/, '').trim().toLowerCase();
export const genoLabel = (v) => String(v ?? '').replace(/\s*\(.*$/, '').trim();

// CSS colour for a genotype. strength: "row" (light tint) or "chip" (legend swatch). '' if blank.
export function genoColor(v, strength = 'row') {
  const k = genoKey(v);
  if (!k) return '';
  const f = FIXED[k];
  if (f) return `hsl(${f[0]} ${f[1]}% ${f[2]}% / ${strength === 'row' ? 0.4 : 0.8})`;
  let h = 5381;
  for (const c of k) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `hsl(${HUES[h % HUES.length]} 70% 55% / ${strength === 'row' ? 0.28 : 0.55})`;
}

// Distinct genotypes in rows, sorted: [{ key, label }].
export function genoLegend(rows) {
  const seen = new Map();
  for (const r of rows) {
    const k = genoKey(r.genotype);
    if (k && !seen.has(k)) seen.set(k, genoLabel(r.genotype));
  }
  return [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, label]) => ({ key, label }));
}
