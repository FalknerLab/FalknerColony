// Minimal test runner that works in a browser (tests/index.html) and, later, in Node.
const tests = [];

export function test(name, fn) { tests.push({ name, fn }); }

const show = (v) => JSON.stringify(v);
export const assert = {
  ok(v, msg = 'expected a true value') { if (!v) throw new Error(msg); },
  equal(actual, expected, msg = '') {
    if (actual !== expected) throw new Error(`${msg} expected ${show(expected)}, got ${show(actual)}`.trim());
  },
  deepEqual(actual, expected, msg = '') {
    if (show(actual) !== show(expected)) throw new Error(`${msg} expected ${show(expected)}, got ${show(actual)}`.trim());
  },
  async rejects(fn, code) {
    try { await fn(); } catch (e) {
      if (code && e.code !== code) throw new Error(`expected error code ${code}, got ${e.code}: ${e.message}`);
      return e;
    }
    throw new Error(`expected an error${code ? ` (${code})` : ''}, but none was thrown`);
  },
};

export async function run() {
  const lines = [];
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); lines.push(`ok    ${t.name}`); } catch (e) { failed++; lines.push(`FAIL  ${t.name}\n      ${e.stack || e.message}`); }
  }
  lines.push('', `${tests.length - failed} passed, ${failed} failed`);
  const text = lines.join('\n');
  console.log(text);
  if (typeof document !== 'undefined') {
    const out = document.getElementById('out');
    out.textContent = text;
    out.dataset.result = failed ? 'fail' : 'pass';
  }
  return failed;
}
