import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { synthesizeStabilizerMenuCandidate } from '../src/research/stabilizer-menu-synthesis.js';
import { planStabilizerDiagonalMeasurements } from '../src/research/stabilizer-diagonal-plan.js';
interface Case {
  id: string;
  bases: string[];
  terms: string[];
}
interface Row {
  id: string;
  status: 'optimal' | 'infeasible';
  selected: string[] | null;
  objective: number | null;
  dualBound: number | null;
  mipGap: number | null;
  wallClockMs: number;
}
const cases: Case[] = [
  {
    id: 'greedy-counterexample',
    bases: ['XYY', 'XZZ', 'YXX', 'YXY', 'YYX', 'YZY', 'ZXX'],
    terms: ['IXI', 'XYY', 'YII', 'YIX', 'YYI', 'YZY', 'ZXI', 'ZXX'],
  },
  { id: 'invisible', bases: ['XX', 'YX'], terms: ['IZ'] },
];
let seed = 1954;
const rng = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const alphabet = ['X', 'Y', 'Z'];
for (let i = 0; i < 30; i++) {
  const n = 3 + (i % 2);
  const bases = new Set<string>();
  while (bases.size < 7 + (i % 6))
    bases.add(Array.from({ length: n }, () => alphabet[rng(3)]!).join(''));
  const list = [...bases].sort();
  const terms = new Set<string>();
  for (let j = 0; j < 18; j++) {
    const basis = list[rng(list.length)]!;
    const term = [...basis].map((p) => (rng(3) === 0 ? 'I' : p)).join('');
    if (term !== 'I'.repeat(n)) terms.add(term);
  }
  cases.push({ id: 'seed-' + i, bases: list, terms: [...terms].sort() });
}
const script = fileURLToPath(new URL('./stabilizer-menu-milp.py', import.meta.url));
const processResult = spawnSync(process.env.PYTHON ?? 'python', [script], {
  encoding: 'utf8',
  input: JSON.stringify(cases),
  timeout: 90000,
});
if (processResult.error || processResult.status !== 0)
  throw new Error(
    'Independent MILP failed: ' + (processResult.error?.message ?? processResult.stderr),
  );
const milp = JSON.parse(processResult.stdout) as {
  solver: string;
  scipyVersion: string;
  rows: Row[];
};
assert.equal(milp.rows.length, cases.length);
const checks = cases.map((c, i) => {
  const external = milp.rows[i]!;
  assert.equal(external.id, c.id);
  const qubits = c.bases[0]!.length;
  const observable = c.terms.map((pauli) => ({ pauli, coefficient: 1 }));
  const settings = c.bases.map((b) => ({
    id: b,
    generators: [...b].map((p, q) =>
      Array.from({ length: qubits }, (_, j) => (q === j ? p : 'I')).join(''),
    ),
  }));
  const exact = synthesizeStabilizerMenuCandidate({
    qubits,
    observable,
    settings,
    candidateId: c.id,
    maxSearchNodes: 1_000_000,
  });
  if (external.status === 'infeasible') {
    assert.equal(exact.status, 'infeasible-declared-menu');
    assert.equal(exact.candidate, null);
  } else {
    assert.equal(exact.status, 'exact-minimum-setting-cover');
    assert.equal(exact.selectedCount, external.objective);
    assert.equal(external.dualBound, external.objective);
    assert.equal(external.mipGap, 0);
    for (const t of c.terms)
      assert.ok(external.selected!.some((b) => [...t].every((p, q) => p === 'I' || p === b[q])));
    const plan = planStabilizerDiagonalMeasurements({
      qubits,
      observable,
      totalShots: 100,
      maxAllocationIterations: 1000,
      candidates: [exact.candidate],
    });
    assert.equal(plan.candidates[0]!.exactReconstruction, true);
  }
  return {
    id: c.id,
    modelDigest: exact.modelDigest,
    exactStatus: exact.status,
    exactSettings: exact.selectedCount,
    greedySettings: exact.greedyCount,
    milpSettings: external.objective,
    milpDualBound: external.dualBound,
    mipGap: external.mipGap,
    wallClockMs: external.wallClockMs,
  };
});
console.log(
  JSON.stringify(
    {
      solver: milp.solver,
      scipyVersion: milp.scipyVersion,
      cases: checks.length,
      optimal: checks.filter((x) => x.exactStatus === 'exact-minimum-setting-cover').length,
      infeasible: checks.filter((x) => x.exactStatus === 'infeasible-declared-menu').length,
      greedySuboptimal: checks.filter(
        (x) =>
          x.greedySettings !== null &&
          x.exactSettings !== null &&
          x.greedySettings > x.exactSettings,
      ).length,
      scope: 'independent-product-basis-binary-MILP-setting-cover-only-not-hardware-evidence',
      checks,
    },
    null,
    2,
  ),
);
