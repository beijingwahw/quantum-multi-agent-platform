import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  summarizeAssignmentQuboUniformMoments,
  certifyAssignmentQuboScaleTransport,
} from '../src/research/qubo-scale-transport.js';
import {
  toAssignmentQubo,
  computeEnergies,
  type AssignmentProblem,
  couplingKey,
} from '../src/core/quantum-optimizer.js';
import {
  prepareAssignmentQuboMilp,
  evaluateAssignmentQuboBits,
  exactBinary64Units,
} from '../src/research/assignment-qubo-milp-evidence.js';
const p: AssignmentProblem = {
  taskIds: ['t1', 't2'],
  agentIds: ['a', 'b'],
  weights: [
    [2, 3],
    [4, 5],
  ],
  ineligible: [
    [false, true],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 6,
  penaltyCapacity: 7,
};
function scale(p: AssignmentProblem, k: number): AssignmentProblem {
  return {
    ...p,
    weights: p.weights.map((row) => row.map((x) => x * k)),
    couplings: new Map([...p.couplings].map(([key, v]) => [key, v * k])),
    penaltyOneHot: p.penaltyOneHot * k,
    penaltyCapacity: p.penaltyCapacity * k,
  };
}
test('binary QUBO uniform moments match exhaustive aligned energy table, including qualification costs', () => {
  const r = summarizeAssignmentQuboUniformMoments(p),
    e = computeEnergies(p, 'hardware-qubo').energies;
  const mean = e.reduce((sum, x) => sum + x, 0) / e.length,
    var0 = e.reduce((sum, x) => sum + (x - mean) ** 2, 0) / e.length;
  const exactMean = BigInt(r.meanNumerator),
    exactVariance = BigInt(r.varianceNumerator);
  assert.equal(exactMean, BigInt(mean * 4) << 1074n);
  assert.equal(exactVariance, BigInt(var0 * 16) << 2148n);
  assert.ok(Math.abs(r.standardDeviationApprox! - Math.sqrt(var0)) < 1e-12);
});
test('positive exact scale transports raw angles, rejects masks or nonproportional changes', () => {
  const twice = scale(p, 2),
    r = certifyAssignmentQuboScaleTransport(p, twice, [0.25, 0.5, -0.75]);
  assert.equal(r.status, 'scaled');
  assert.equal(r.scaleNumerator, '2');
  assert.equal(r.scaleDenominator, '1');
  assert.deepEqual(
    r.angles.map((a) => a.targetGamma),
    [0.125, 0.25, -0.375],
  );
  assert.equal(r.totalPhaseResidualUpperNumerator, '0');
  assert.equal(
    certifyAssignmentQuboScaleTransport(
      p,
      {
        ...twice,
        ineligible: [
          [true, true],
          [false, false],
        ],
      },
      [0.25],
    ).status,
    'incompatible-interpretation',
  );
  assert.equal(
    certifyAssignmentQuboScaleTransport(p, { ...twice, penaltyCapacity: 3 }, [0.25]).status,
    'not-proportional',
  );
  assert.equal(
    certifyAssignmentQuboScaleTransport(p, scale(p, -1), [0.25]).status,
    'not-proportional',
  );
});
test('nonrepresentable raw angle has a conservative exact phase residual, not an exact transport claim', () => {
  const r = certifyAssignmentQuboScaleTransport(p, scale(p, 3), [1, 0]);
  assert.equal(r.status, 'scaled');
  assert.equal(r.angles[0]?.targetGamma, 1 / 3);
  assert.equal(r.angles[0]?.exactPhaseTransport, false);
  assert.ok(BigInt(r.totalPhaseResidualUpperNumerator!) > 0n);
  assert.equal(r.angles[1]?.exactPhaseTransport, true);
  const a = toAssignmentQubo(p),
    b = toAssignmentQubo(scale(p, 3));
  assert.equal(b.offset, 3 * a.offset);
});
test('flat and invalid angle models fail closed; positive subnormal transport reports rounding', () => {
  const flat: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a'],
    weights: [[0]],
    ineligible: [[false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  assert.equal(certifyAssignmentQuboScaleTransport(flat, flat, [1]).status, 'flat-unidentifiable');
  assert.equal(summarizeAssignmentQuboUniformMoments(flat).constant, true);
  assert.throws(() => certifyAssignmentQuboScaleTransport(p, p, [NaN]), /Invalid/);
  const r = certifyAssignmentQuboScaleTransport(p, scale(p, 2), [Number.MIN_VALUE]);
  assert.equal(r.angles[0]?.targetGamma, 0);
  assert.equal(r.angles[0]?.exactPhaseTransport, false);
});

test('uniform variance remains exact when the rounded standard deviation is subnormal', () => {
  const tiny: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a'],
    weights: [[2 * Number.MIN_VALUE]],
    ineligible: [[false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const r = summarizeAssignmentQuboUniformMoments(tiny);
  assert.equal(r.varianceNumerator, '16');
  assert.equal(r.standardDeviationApprox, Number.MIN_VALUE);
});

test('seeded integer assignment models verify uniform moments and every exact phase residual bound', () => {
  let seed = 1222;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let k = 0; k < 24; k++) {
    const model: AssignmentProblem = {
      ...p,
      weights: Array.from({ length: 2 }, () => Array.from({ length: 2 }, () => rng(11) - 5)),
      ineligible: [
        [false, rng(2) === 1],
        [false, false],
      ],
      couplings: new Map([[couplingKey(0, 3, 4), rng(7) - 3]]),
      penaltyOneHot: 1 + rng(6),
      penaltyCapacity: 1 + rng(6),
    };
    const m = summarizeAssignmentQuboUniformMoments(model),
      e = computeEnergies(model, 'hardware-qubo').energies,
      mean = e.reduce((a, b) => a + b, 0) / e.length,
      v = e.reduce((sum, x) => sum + (x - mean) ** 2, 0) / e.length;
    assert.equal(BigInt(m.meanNumerator), BigInt(mean * 16) << 1072n);
    assert.equal(BigInt(m.varianceNumerator), BigInt(v * 256) << 2144n);
    const target = scale(model, 1 + rng(5)),
      a = prepareAssignmentQuboMilp(model),
      b = prepareAssignmentQuboMilp(target),
      transfer = certifyAssignmentQuboScaleTransport(model, target, [0.1, 0.25, -0.75]);
    assert.equal(transfer.status, 'scaled');
    for (const angle of transfer.angles)
      for (let state = 0; state < 16; state++) {
        const bits = Array.from({ length: 4 }, (_, j) => (state >> j) & 1);
        const x =
          BigInt(evaluateAssignmentQuboBits(model, bits).exactObjectiveNumerator) -
          exactBinary64Units(a.offset);
        const y =
          BigInt(evaluateAssignmentQuboBits(target, bits).exactObjectiveNumerator) -
          exactBinary64Units(b.offset);
        const residual =
          exactBinary64Units(angle.targetGamma!) * y - exactBinary64Units(angle.sourceGamma) * x;
        assert.ok(
          (residual < 0n ? -residual : residual) <= BigInt(angle.phaseResidualUpperNumerator!),
        );
      }
  }
});
test('extreme scales preserve exact subnormal products or explicitly block overflow', () => {
  const tiny: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a'],
    weights: [[Number.MIN_VALUE]],
    ineligible: [[false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const normal = { ...tiny, weights: [[1]] };
  const r = certifyAssignmentQuboScaleTransport(tiny, normal, [1]);
  assert.equal(r.angles[0]?.targetGamma, Number.MIN_VALUE);
  assert.equal(r.angles[0]?.exactPhaseTransport, true);
  const overflow = certifyAssignmentQuboScaleTransport(normal, tiny, [1]);
  assert.equal(overflow.angles[0]?.targetGamma, null);
  assert.equal(overflow.totalPhaseResidualUpperNumerator, null);
});
