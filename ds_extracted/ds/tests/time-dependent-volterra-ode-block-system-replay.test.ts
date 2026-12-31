import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTimeDependentVolterraOdeBlockSystem } from '../src/research/time-dependent-volterra-ode-block-system.js';
import { verifyTimeDependentVolterraOdeBlockSystem } from '../src/research/time-dependent-volterra-ode-block-system-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent backward time-ordered propagators verify terminal Frobenius bound and reject inflated terminal history', () => {
  const r = {
      sampleMatrices: Array.from({ length: 36 }, (_, i) =>
        i % 2 === 0
          ? [
              [z(0), z(1)],
              [z(0), z(0)],
            ]
          : [
              [z(0), z(0)],
              [z(1), z(0)],
            ],
      ),
      initial: [z(1), z(0)],
      segments: 9,
      sqrtSegments: 3,
      samplesPerSegment: 4,
      sqrtSamplesPerSegment: 2,
      segmentDuration: { numerator: '1', denominator: '4' },
      matrixNormUpper: { numerator: '1', denominator: '1' },
      maxIntegerBits: 2048,
      maxPropagatorPairs: 703,
    },
    p = certifyTimeDependentVolterraOdeBlockSystem(r),
    a = verifyTimeDependentVolterraOdeBlockSystem(r, p);
  assert.equal(a.status, 'verified-exact-time-dependent-Volterra-ODE-system');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.discreteTerminal[0] = z(0);
  assert.equal(verifyTimeDependentVolterraOdeBlockSystem(r, bad).status, 'proof-mismatch');
});
