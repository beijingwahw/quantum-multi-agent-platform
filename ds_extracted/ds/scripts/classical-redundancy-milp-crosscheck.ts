import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { certifyBinaryLinearRedundancy } from '../src/research/classical-redundancy.js';
const cases = [
  [1, 2],
  [1, 5],
  [2, 3],
  [2, 4],
  [3, 3],
  [3, 4],
  [3, 5],
  [4, 3],
  [4, 4],
  [4, 5],
  [5, 3],
  [5, 4],
].map(([dimension, distance], i) => ({
  id: i,
  dimension: dimension!,
  distance: distance!,
  maxRedundancy: 10,
  maxWork: 20000000,
}));
const script = fileURLToPath(new URL('./classical-redundancy-milp-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 90000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  version: string;
  rows: Array<{
    id: number;
    status: string;
    redundancy: number;
    dualBound: number;
    mipGap: number;
    columns: number[];
  }>;
};
assert.equal(oracle.rows.length, cases.length);
const wt = (v: number) => {
  let w = 0;
  for (let x = v; x; x &= x - 1) w++;
  return w;
};
const rows = cases.map((c, i) => {
  const s = oracle.rows[i]!,
    a = certifyBinaryLinearRedundancy(c);
  assert.equal(s.id, c.id);
  assert.equal(s.status, 'optimal');
  assert.equal(s.dualBound, s.redundancy);
  assert.equal(s.mipGap, 0);
  assert.ok(
    Math.min(
      ...Array.from({ length: (1 << c.dimension) - 1 }, (_, j) => j + 1).map(
        (u) => wt(u) + s.columns.reduce((k, v) => k + (wt(u & v) % 2), 0),
      ),
    ) >= c.distance,
  );
  assert.ok(a.redundancyLower <= s.redundancy);
  if (a.exactMinimumRedundancy !== null) assert.equal(a.exactMinimumRedundancy, s.redundancy);
  return {
    dimension: c.dimension,
    distance: c.distance,
    baseline: a.baselineRedundancyLower,
    exactLower: a.redundancyLower,
    exactStatus: a.status,
    externalOptimum: s.redundancy,
    triorthogonalLengthLower: a.triorthogonalLengthLower,
  };
});
console.log(
  JSON.stringify(
    {
      solver: 'SciPy/HiGHS',
      scipyVersion: oracle.version,
      cases: rows.length,
      exactAgreement: rows.filter((r) => r.exactStatus === 'exact-minimum').length,
      rows,
    },
    null,
    2,
  ),
);
