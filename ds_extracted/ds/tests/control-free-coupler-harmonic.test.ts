import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyControlFreeCouplerHarmonic,
  admitControlFreeCouplerIdle,
  type ControlFreeCouplerRequest,
} from '../src/research/control-free-coupler-harmonic.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
const normal = {
  branchInductance: [p(4), p(4)] as const,
  branchMutual: [p(1), p(1)] as const,
  capacitance: p(1),
};
const base: ControlFreeCouplerRequest = {
  contextId: 'harmonic-bias',
  nodeA: normal,
  nodeB: normal,
  couplerInductance: p(4),
  maxIntegerBits: 256,
};
test('exact Schur complement and fourth-power exchange avoid square-root rounding in the declared harmonic circuit', () => {
  const r = certifyControlFreeCouplerHarmonic(base);
  assert.deepEqual(r.effectiveInductanceMatrix, [
    [f('7', '4'), f('1', '4')],
    [f('1', '4'), f('7', '4')],
  ]);
  assert.deepEqual(r.determinant, f('3', '1'));
  assert.deepEqual(r.angularFrequencySquared, { a: f('7', '12'), b: f('7', '12') });
  assert.deepEqual(r.exchangeCouplingMagnitudeFourthPower, f('1', '112896'));
  assert.equal(r.exchangeCouplingSign, -1);
  assert.equal(r.nonlinearZZCertified, false);
});
test('destructive branch cancellation gives exact harmonic zero but does not certify residual ZZ', () => {
  const model = {
    ...base,
    nodeA: {
      branchInductance: [p(4), p(2)] as const,
      branchMutual: [p(2), p(-1)] as const,
      capacitance: p(1),
    },
  };
  const r = certifyControlFreeCouplerHarmonic(model);
  assert.equal(r.harmonicExchangeExactlyZero, true);
  assert.deepEqual(r.zeroWeightedMutualNodes, ['A']);
  assert.deepEqual(r.angularFrequencySquared, { a: f('3', '4'), b: f('4', '7') });
  const common = { model, maxAbsExchange: p(0), maxAbsResidualZZ: p(1, 100) };
  assert.equal(admitControlFreeCouplerIdle(common).status, 'nonlinear-evidence-required');
  const evidence = {
    harmonicModelDigest: r.modelDigest,
    evidenceId: 'declared-probe',
    origin: 'simulated' as const,
    lower: p(-1, 200),
    upper: p(1, 100),
  };
  const ok = admitControlFreeCouplerIdle({ ...common, nonlinearZZEvidence: evidence });
  assert.equal(ok.declaredIdleBudgetAdmitted, true);
  assert.equal(ok.physicalHardwareIdleCertified, false);
  assert.equal(
    admitControlFreeCouplerIdle({
      ...common,
      nonlinearZZEvidence: { ...evidence, upper: p(2, 100) },
    }).status,
    'residual-zz-not-admitted',
  );
  assert.throws(
    () =>
      admitControlFreeCouplerIdle({
        ...common,
        nonlinearZZEvidence: { ...evidence, harmonicModelDigest: 'wrong' },
      }),
    /Mismatched/,
  );
});
test('nonpositive Schur complement and singular branch denominator reject rather than produce plausible frequency', () => {
  assert.throws(
    () =>
      certifyControlFreeCouplerHarmonic({
        ...base,
        nodeA: { ...normal, branchMutual: [p(10), p(10)] },
        couplerInductance: p(1),
      }),
    /positive definite/,
  );
  assert.throws(
    () =>
      certifyControlFreeCouplerHarmonic({
        ...base,
        nodeA: { ...normal, branchInductance: [p(4), p(-4)] },
      }),
    /Singular/,
  );
});
