import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyExactAssignmentCompiler } from '../src/research/exact-assignment-compiler.js';
import {
  computeExactPrimitiveCenteredEnergies,
  couplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const simple = (weight: number, penaltyOneHot = 0): AssignmentProblem => ({
  taskIds: ['x'],
  agentIds: ['a'],
  weights: [[weight]],
  ineligible: [[false]],
  couplings: new Map(),
  penaltyOneHot,
  penaltyCapacity: 0,
});
test('actual Ising binary64 conversion loses a subnormal objective; exact quarter-unit compiler preserves it and refutes ground containment', () => {
  const r = certifyExactAssignmentCompiler(simple(Number.MIN_VALUE));
  assert.equal(r.exactQubo.exponent2, -1074);
  assert.deepEqual(r.exactQubo.linearUnits, ['-1']);
  assert.equal(r.exactIsing.exponent2, -1076);
  assert.deepEqual(r.exactIsing.linearUnits, ['2']);
  assert.equal(r.exactIsing.offsetUnits, '-2');
  assert.equal(r.enumeratedStates, 2);
  assert.equal(r.exactPrimitiveGroundEnergyUnits, '-1');
  assert.equal(r.exactPrimitiveGroundCount, 1);
  assert.equal(r.exactPrimitiveGroundAllHardFeasible, true);
  assert.equal(r.roundedQuboAudit.status, 'exact-coefficients');
  assert.equal(r.roundedQuboAudit.roundedGroundSubsetOfExact, true);
  assert.equal(r.roundedIsingAudit.status, 'rounded-coefficients');
  assert.equal(r.roundedIsingAudit.actualMaxAbsoluteErrorUnits, '4');
  assert.equal(r.roundedIsingAudit.roundedGroundCount, 2);
  assert.equal(r.roundedIsingAudit.roundedGroundSubsetOfExact, false);
  assert.equal(r.roundedIsingAudit.roundedGroundAllHardFeasible, false);
});
test('primitive coefficient cancellation exposes rounded QUBO error; exact symbolic compiler remains usable if host float coefficients overflow', () => {
  const r = certifyExactAssignmentCompiler(simple(1e16, 1));
  assert.equal(
    r.exactQubo.linearUnits[0],
    (-exactBinary64Units(1e16) - exactBinary64Units(1)).toString(),
  );
  assert.equal(r.roundedQuboAudit.actualMaxAbsoluteErrorUnits, exactBinary64Units(1).toString());
  const huge = certifyExactAssignmentCompiler(simple(Number.MAX_VALUE, Number.MAX_VALUE));
  assert.equal(huge.roundedQuboAudit.status, 'binary64-export-unavailable');
  assert.equal(huge.roundedIsingAudit.status, 'binary64-export-unavailable');
  assert.equal(huge.exactAlgebraicIdentity, true);
  const limited = certifyExactAssignmentCompiler(simple(1), { maxSpectrumStates: 0 });
  assert.equal(limited.enumeratedStates, 0);
  assert.equal(limited.exactPrimitiveGroundCount, null);
  assert.equal(limited.roundedQuboAudit.actualMaxAbsoluteErrorUnits, null);
  assert.equal(limited.exactAlgebraicIdentity, true);
});
test('independent state primitive census equals emitted exact QUBO and Ising coefficients for 40 small masked/coupled problems', () => {
  let seed = 442;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 40; i++) {
    const m = 1 + rnd(3),
      n = 1 + rnd(3),
      N = m * n,
      weights = Array.from({ length: m }, () => Array.from({ length: n }, () => (rnd(13) - 6) / 7)),
      ineligible = weights.map((row) => row.map(() => rnd(3) === 0)),
      couplings = new Map<number, number>();
    for (let a = 0; a < N; a++)
      for (let b = a + 1; b < N; b++)
        if (rnd(5) === 0) couplings.set(couplingKey(a, b, N), (rnd(7) - 3) / 5);
    const p: AssignmentProblem = {
      taskIds: Array.from({ length: m }, (_, j) => `t${j}`),
      agentIds: Array.from({ length: n }, (_, j) => `a${j}`),
      weights,
      ineligible,
      couplings,
      penaltyOneHot: (rnd(5) + 1) / 3,
      penaltyCapacity: (rnd(5) + 1) / 3,
    };
    const c = certifyExactAssignmentCompiler(p),
      spec = computeExactPrimitiveCenteredEnergies(p, 'hardware-qubo').exactPrimitiveCentered!;
    assert.equal(c.enumeratedStates, 2 ** N);
    for (let s = 0; s < 2 ** N; s++) {
      const bit = (j: number) => (s >> j) & 1,
        zi = (j: number) => 1 - 2 * bit(j);
      const evalP = (poly: typeof c.exactQubo, z: boolean) => {
        const a = z ? zi : bit;
        return (
          BigInt(poly.offsetUnits) +
          poly.linearUnits.reduce((sum, x, j) => sum + BigInt(x) * BigInt(a(j)), 0n) +
          poly.quadratic.reduce((sum, x) => sum + BigInt(x.units) * BigInt(a(x.q1) * a(x.q2)), 0n)
        );
      };
      assert.equal(evalP(c.exactQubo, false), spec.energyUnits[s]);
      assert.equal(evalP(c.exactIsing, true), 4n * spec.energyUnits[s]!);
    }
  }
});
