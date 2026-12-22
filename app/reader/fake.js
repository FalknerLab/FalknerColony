// A stand-in reader for tests and local demos: returns canned readings, no network, no cost.
//
//   const reader = fakeReader({ add: (file) => ({ cards: [...] }), remove: (file) => ({ cage_ids: [...] }) });
//
// Each handler gets the File and returns the reading (or throws). Defaults return made-up cards.
const demoCards = (file) => ({
  cards: [
    { cage_id: 'C00000901', sex_num: '3F', strain: 'B6', dob: '1/5/2026', wean: '1/26/2026', location: '', protocol: 'P-0000', contact: 'Test Person', genotype: 'Gene-A (+/-)', animals: 'L +/-; R -/-; B +/-', tbg: 'Unchecked' },
    { cage_id: '902', sex_num: '2M', strain: 'B6', dob: '12/20/2025', wean: '', location: '', protocol: 'P-0000', contact: 'Other Person', genotype: 'WT', animals: '', tbg: 'Checked' },
  ].map((c) => ({ ...c, _photo: file?.name })),
});

export function fakeReader({ add = demoCards, remove = () => ({ cage_ids: ['C00000901'] }), delayMs = 0 } = {}) {
  const calls = [];
  return {
    configured: true,
    fake: true,
    calls,
    async read(kind, file) {
      calls.push({ kind, name: file?.name });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const out = await (kind === 'add' ? add : remove)(file);
      if (kind === 'add') return { cards: (out.cards || []).map(({ _photo, ...c }) => c) };
      return out;
    },
  };
}
