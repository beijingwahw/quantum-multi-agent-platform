import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateFtCircuit, surfaceCode } from '../src/core/qpu/ft-estimate.js';
import { parallelEstimateFtCircuit, parallelizeLayer } from '../src/core/qpu/commutation-ft.js';
import { exactBinary64Units as u } from '../src/utils/exact-binary64.js';
const code = surfaceCode(3),
  profile = { logicalQubits: 2, couplings: 1, depth: 1 };
const factory = (nsPerT: number) => ({
  physicalQubits: 1,
  nsPerT,
  epsilonPerT: 0,
  source: 'synthetic capacity edge',
});
test('a one-ULP excess of demand over average supply cannot fit in an integer factory count', () => {
  const a = { cycleTimeUs: 0.1, tFactory: factory(14.062500000000002) };
  const e = estimateFtCircuit(profile, code, a);
  assert.equal(e.factoryQubits, 4);
  assert.equal(e.factoryCount, 4);
  const q = parallelEstimateFtCircuit(profile, code, parallelizeLayer(2, [[0, 1]]), a).parallel;
  assert.equal(q.factoryThroughputScope, 'average-rate-lower-bound');
  for (const r of [e, q]) {
    const A = BigInt(r.tGatesTotal) * u(a.tFactory.nsPerT),
      B = BigInt(r.syndromeRoundsTotal) * u(a.cycleTimeUs) * 1000n;
    assert.ok(BigInt(r.factoryCount) * B >= A);
    assert.ok(BigInt(r.factoryCount - 1) * B < A);
    assert.ok(u(r.wallTimeMs) * 1000n >= BigInt(r.syndromeRoundsTotal) * u(a.cycleTimeUs));
  }
});
test('exact T-count logarithm bound distinguishes the next smaller representable synthesis target', () => {
  const a = { synthesisEpsilon: 0.24999999999999997 };
  const e = estimateFtCircuit(profile, code, a);
  assert.equal(e.tGatesTotal / e.logicalOpsTotal, 11);
  assert.equal(
    estimateFtCircuit(profile, code, { synthesisEpsilon: 0.25 }).tGatesTotal / e.logicalOpsTotal,
    10,
  );
});
test('80 deterministic finite profiles obey exact integer average capacity and synthesis inequalities', () => {
  for (let k = 1; k <= 80; k++) {
    const cycleTimeUs = ((k % 11) + 1) / 10,
      nsPerT = (k * 5 + 1) / 3,
      synthesisEpsilon = 2 ** (-(k + 1) / 3);
    const e = estimateFtCircuit({ ...profile, depth: k }, code, {
      cycleTimeUs,
      tFactory: factory(nsPerT),
      synthesisEpsilon,
    });
    const A = BigInt(e.tGatesTotal) * u(nsPerT),
      B = BigInt(e.syndromeRoundsTotal) * u(cycleTimeUs) * 1000n;
    assert.equal(BigInt(e.factoryCount), (A + B - 1n) / B);
    const t = e.tGatesTotal / e.logicalOpsTotal - 4;
    const C = u(synthesisEpsilon) ** 3n,
      D = 1n << 3222n;
    assert.ok(C << BigInt(t) >= D && C << BigInt(t - 1) < D);
  }
});
