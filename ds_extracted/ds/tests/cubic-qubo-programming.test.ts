import { optimizeCubicQuboProgrammingScale } from '../src/research/cubic-qubo-programming.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quadratizeCubicBoolean as quad,
  type CubicBooleanQuadratizationRequest,
} from '../src/research/cubic-boolean-quadratization.js';
import { quantizeCubicQuboProgramming as program } from '../src/research/cubic-qubo-programming.js';
const r: CubicBooleanQuadratizationRequest = {
  contextId: 'program',
  variables: ['a', 'b', 'c', 'd'],
  objectiveSense: 'minimize',
  terms: [
    { variables: [0, 1, 2], coefficient: 5 },
    { variables: [0, 1, 3], coefficient: -7 },
  ],
  maxWork: 10000,
};
const reduction = quad(r);
const q = {
  reduction: r,
  reductionDigest: reduction.contextDigest,
  scaleNumerator: 1,
  scaleDenominator: 1,
  maxAbsLinear: 100,
  maxAbsQuadratic: 100,
};
test('strict auxiliary validity can be lost after quantization even if every coefficient meets range', () => {
  const a = program(q);
  assert.equal(a.admitted, true);
  assert.equal(a.validSubspaceResidualBound.numerator, '0');
  const b = program({ ...q, scaleDenominator: 2 });
  assert.equal(b.rangeAdmitted, true);
  assert.equal(b.strictAuxiliariesPreserved, false);
  const c = program({ ...q, scaleNumerator: 3, scaleDenominator: 4 });
  assert.equal(c.strictAuxiliariesPreserved, true);
  assert.equal(c.admitted, true);
  assert.equal(program({ ...q, maxAbsLinear: 1 }).rangeAdmitted, false);
});
test('rounded margin and residual bound match exhaustive original and auxiliary evaluations', () => {
  for (let p = 1; p <= 6; p++)
    for (let d = 1; d <= 7; d++) {
      const a = program({ ...q, scaleNumerator: p, scaleDenominator: d });
      function energy(bits: number) {
        return a.programmedTerms.reduce(
          (v, t) =>
            v + (t.variables.every((i) => (bits & (1 << i)) !== 0) ? BigInt(t.coefficient) : 0n),
          0n,
        );
      }
      let minimum: bigint | null = null;
      for (let x = 0; x < 16; x++) {
        const y = (x & 3) === 3 ? 1 : 0,
          good = energy(x | (y << 4)),
          bad = energy(x | ((1 - y) << 4)),
          orig = reduction.originalNormalizedTerms.reduce(
            (v, t) =>
              v + (t.variables.every((i) => (x & (1 << i)) !== 0) ? BigInt(t.coefficient) : 0n),
            0n,
          ),
          err = good * BigInt(d) - orig * BigInt(p),
          margin = bad - good;
        assert.ok((err < 0n ? -err : err) <= BigInt(a.validSubspaceResidualBound.numerator));
        if (minimum === null || margin < minimum) minimum = margin;
      }
      assert.equal(a.auxiliaryMargins[0]?.minimumCorrectAuxiliaryMargin, minimum?.toString());
      assert.equal(a.strictAuxiliariesPreserved, minimum! > 0n);
    }
});

test('exact scale-grid pruning and residual-bound selection agree with independent full enumeration', () => {
  for (let cap = 3; cap <= 30; cap += 3) {
    const a = optimizeCubicQuboProgrammingScale({
      ...q,
      scaleDenominator: 10,
      minimumNumerator: 1,
      maximumNumerator: 15,
      maxAbsLinear: cap,
      maxAbsQuadratic: cap,
      maxProgramCandidates: 100,
      maxProgrammingWork: 10000,
    });
    let best: number | null = null,
      chosen: ReturnType<typeof program> | null = null,
      range = 0;
    for (let i = 1; i <= 15; i++) {
      const b = program({
        ...q,
        scaleDenominator: 10,
        scaleNumerator: i,
        maxAbsLinear: cap,
        maxAbsQuadratic: cap,
      });
      if (b.rangeAdmitted) range++;
      if (!b.admitted) continue;
      const x = b.originalEnergyUnitResidualBound,
        y = chosen?.originalEnergyUnitResidualBound;
      if (
        y === undefined ||
        BigInt(x.numerator) * BigInt(y.denominator) <= BigInt(y.numerator) * BigInt(x.denominator)
      ) {
        best = i;
        chosen = b;
      }
    }
    assert.equal(a.evaluated, range);
    assert.equal(a.selectedNumerator, best);
  }
});
