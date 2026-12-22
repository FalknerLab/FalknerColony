// Domain tests: dates, genotype colours, cage rules. Pure functions. Made-up data only.
import { test, assert } from './harness.js';
import { ageWeeks, normDate, parseDate, showDate, weanInfo, isoDate } from '../app/domain/dates.js';
import { genoColor, genoKey, genoLegend } from '../app/domain/genotype.js';
import {
  BLANK, cleanCage, cleanValue, duplicateOf, emptyFilter, filterActive, filterOptions, matches,
  normCageId, sortRows, toAoa, toCsv, CAGE_COLUMNS,
} from '../app/domain/cages.js';

const NOW = new Date(2026, 2, 1); // 1 Mar 2026

test('dates: parse the accepted forms, reject the rest', () => {
  assert.equal(isoDate(parseDate('2026-01-05')), '2026-01-05');
  assert.equal(isoDate(parseDate('1/5/2026')), '2026-01-05');
  assert.equal(isoDate(parseDate('01-05-2026')), '2026-01-05');
  assert.equal(isoDate(parseDate('46027')), '2026-01-05', 'Sheets serial');
  assert.equal(parseDate('2/30/2026'), null);
  assert.equal(parseDate('soon'), null);
  assert.equal(normDate(''), '');
  assert.equal(normDate('nope'), null);
  assert.equal(showDate('2026-01-05'), '1/5/2026');
  assert.equal(showDate('around May'), 'around May');
});

test('dates: age in weeks and wean info', () => {
  assert.equal(ageWeeks('2026-02-01', NOW), '4.0');
  assert.equal(ageWeeks('2026-03-08', NOW), '', 'future DOB');
  assert.equal(ageWeeks('', NOW), '');
  assert.deepEqual(weanInfo('2026-02-08', NOW), { wean: '2026-03-01', state: 'today', status: 'Wean today' });
  assert.equal(weanInfo('2026-02-09', NOW).status, 'Weans in 1 day');
  assert.equal(weanInfo('2026-02-01', NOW).state, 'past');
});

test('genotype: notes in parentheses and case are ignored; colours are stable', () => {
  assert.equal(genoKey('Gene-A (+/-)'), 'gene-a');
  assert.equal(genoColor('Gene-A (+/-)'), genoColor('gene-a'));
  assert.ok(genoColor('Esr1-Cre').startsWith('hsl(270'), 'fixed purple');
  assert.equal(genoColor(''), '');
  assert.deepEqual(genoLegend([{ genotype: 'WT' }, { genotype: 'Gene-A (x)' }, { genotype: 'wt' }, {}]).map((g) => g.label), ['Gene-A', 'WT']);
});

test('cages: Cage IDs are normalised to C + 8 digits', () => {
  assert.equal(normCageId('123'), 'C00000123');
  assert.equal(normCageId(' c 00000123 '), 'C00000123');
  assert.equal(normCageId('C12345678'), 'C12345678');
  assert.equal(normCageId('tmp-1'), 'TMP-1', 'unusual IDs kept');
  assert.equal(cleanValue('cage_id', '  ').error, 'Cage ID is required.');
});

test('cages: cleanCage checks required fields and dates', () => {
  assert.deepEqual(cleanCage({ cage_id: '7', dob: '1/5/2026', contact: ' Test Person ', notes: '' }),
    { fields: { cage_id: 'C00000007', contact: 'Test Person', dob: '2026-01-05' }, errors: [] });
  assert.equal(cleanCage({ contact: 'x' }).errors[0], 'Cage ID is required.');
  assert.ok(cleanCage({ cage_id: '1', dob: 'later' }).errors[0].includes('isn\'t a date'));
});

test('cages: duplicates ignore archived rows and the row itself', () => {
  const rows = [{ id: 'a', cage_id: 'C00000001' }, { id: 'b', cage_id: 'C00000002', archived_at: 'x' }];
  assert.equal(duplicateOf(rows, 'C00000001')?.id, 'a');
  assert.equal(duplicateOf(rows, 'C00000001', 'a'), null);
  assert.equal(duplicateOf(rows, 'C00000002'), null);
});

const R = [
  { id: '1', created_at: '1', cage_id: 'C00000001', contact: 'Test Person', strain: 'B6', dob: '2026-02-01', genotype: 'WT' },
  { id: '2', created_at: '2', cage_id: 'C00000002', contact: 'Other Person', strain: '', dob: '2025-12-01', genotype: 'Gene-A (+/-)' },
  { id: '3', created_at: '3', cage_id: 'C00000003', contact: 'Test Person', strain: 'CD1', dob: '', genotype: 'gene-a' },
];

test('cages: filters by value, blank, age range and search', () => {
  const pick = (f) => R.filter((r) => matches(r, { ...emptyFilter(), ...f }, NOW)).map((r) => r.id);
  assert.deepEqual(pick({ contact: 'Test Person' }), ['1', '3']);
  assert.deepEqual(pick({ genotype: 'gene-a' }), ['2', '3']);
  assert.deepEqual(pick({ strain: BLANK }), ['2']);
  assert.deepEqual(pick({ min: '5' }), ['2']);
  assert.deepEqual(pick({ max: '5' }), ['1']);
  assert.deepEqual(pick({ q: 'cd1' }), ['3']);
  assert.deepEqual(pick({ q: '2/1/2026' }), ['1'], 'search sees dates as shown');
  assert.equal(filterActive(emptyFilter()), false);
  assert.deepEqual(filterOptions(R, 'genotype'), { values: [['gene-a', 'Gene-A'], ['wt', 'WT']], blank: false });
  assert.equal(filterOptions(R, 'strain').blank, true);
});

test('cages: sorting keeps blanks last; age sorts by DOB', () => {
  assert.deepEqual(sortRows(R, null).map((r) => r.id), ['1', '2', '3']);
  assert.deepEqual(sortRows(R, { key: 'strain', dir: 1 }).map((r) => r.id), ['1', '3', '2']);
  assert.deepEqual(sortRows(R, { key: 'strain', dir: -1 }).map((r) => r.id), ['3', '1', '2']);
  assert.deepEqual(sortRows(R, { key: 'age', dir: 1 }).map((r) => r.id), ['1', '2', '3'], 'youngest first');
  assert.deepEqual(sortRows(R, { key: 'age', dir: -1 }).map((r) => r.id), ['2', '1', '3']);
});

test('cages: export rows as shown, CSV quoting', () => {
  const aoa = toAoa([R[0]], NOW);
  assert.deepEqual(aoa[0], CAGE_COLUMNS.map((c) => c.label));
  assert.equal(aoa[1][CAGE_COLUMNS.findIndex((c) => c.key === 'dob')], '2/1/2026');
  assert.equal(aoa[1][CAGE_COLUMNS.findIndex((c) => c.key === 'age')], '4.0');
  assert.equal(toCsv([['a', 'b,c'], ['say "hi"', 'x\ny']]), 'a,"b,c"\r\n"say ""hi""","x\ny"');
});
