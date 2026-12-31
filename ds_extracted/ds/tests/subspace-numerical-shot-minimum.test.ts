import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceNumericalShotMinimum,
  type SubspaceNumericalShotMinimumRequest,
} from '../src/research/subspace-numerical-shot-minimum.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceNumericalShotMinimumRequest = {
  desiredAtLeastOneSuccess: f(1, 2),
  maximumShots: 100,
  maxIntegerBits: 65536,
  maxWork: 100000,
  simulation: {
    problem: {
      taskIds: ['x', 'y'],
      agentIds: ['a', 'b', 'c'],
      weights: [
        [1, 3, 0],
        [6, 0, 4],
      ],
      ineligible: [
        [false, false, true],
        [false, true, false],
      ],
      couplings: new Map(),
      penaltyOneHot: 1,
      penaltyCapacity: 1,
    },
    buildOptions: { mixerHamiltonian: 'laplacian' },
    dimensionCap: 16,
    initialBasisIndex: 0,
    layers: [
      {
        gamma: 0.3,
        mixers: [
          { group: 0, beta: 0.7 },
          { group: 1, beta: 0.7 },
        ],
      },
    ],
    maxWork: 100000,
  },
};
test('exact independent-shot minimum is bound to normalized actual numerical ideal Born success, not structural ceiling', () => {
  const e = certifySubspaceNumericalShotMinimum(r);
  assert.equal(e.status, 'certified-minimum');
  assert.ok((e.certificate?.shotMinimum?.minimumShots ?? 0) > 0);
  const previous = e.certificate.shotMinimum?.successAtPrevious;
  assert.ok(previous);
  assert.ok(BigInt(previous.numerator) * 2n < BigInt(previous.denominator));
  const reverse = certifySubspaceNumericalShotMinimum({
    ...r,
    simulation: {
      ...r.simulation,
      layers: [
        {
          gamma: 0.3,
          mixers: [
            { group: 1, beta: 0.7 },
            { group: 0, beta: 0.7 },
          ],
        },
      ],
    },
  });
  assert.equal(reverse.status, 'no-finite-sufficient-shots-in-cap');
  assert.deepEqual(reverse.certificate?.numericalPerShotOptimalRate, f(0, 1));
});
