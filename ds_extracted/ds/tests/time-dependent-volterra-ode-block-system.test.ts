import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTimeDependentVolterraOdeBlockSystem } from '../src/research/time-dependent-volterra-ode-block-system.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('time-dependent Volterra block system distinguishes terminal from transient growth exactly', () => {
  const r = {
      sampleMatrices: Array.from({ length: 16 }, (_, i) => [[z(i < 8 ? -1 : 1)]]),
      initial: [z(1)],
      segments: 16,
      sqrtSegments: 4,
      samplesPerSegment: 1,
      sqrtSamplesPerSegment: 1,
      segmentDuration: { numerator: '1', denominator: '4' },
      matrixNormUpper: { numerator: '1', denominator: '1' },
      maxIntegerBits: 2048,
      maxPropagatorPairs: 153,
    },
    p = certifyTimeDependentVolterraOdeBlockSystem(r),
    c = p.certificate;
  assert.equal(p.status, 'certified-exact-time-dependent-Volterra-ODE-system');
  assert.deepEqual(c?.terminalDiscretePropagatorFrobeniusSquaredUpper, {
    numerator: '1',
    denominator: '1',
  });
  assert(
    BigInt(c.globalDiscretePropagatorFrobeniusSquaredUpper.numerator) >
      BigInt(c.globalDiscretePropagatorFrobeniusSquaredUpper.denominator),
  );
  assert.equal(c?.continuousTimeDiscretizationErrorCertified, false);
  assert.equal(
    certifyTimeDependentVolterraOdeBlockSystem({ ...r, maxPropagatorPairs: 152 }).status,
    'Volterra-propagator-pair-budget-exhausted',
  );
});
