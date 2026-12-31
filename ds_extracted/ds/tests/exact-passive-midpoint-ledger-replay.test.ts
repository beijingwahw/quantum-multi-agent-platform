import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactPassiveMidpointLedger } from '../src/research/exact-passive-midpoint-ledger.js';
import { verifyExactPassiveMidpointLedger } from '../src/research/exact-passive-midpoint-ledger-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('actual chronological per-step passive evidence independently reconstructs cumulative loss and exact all-input conservation', () => {
  const r = {
    steps: [
      {
        transport: [
          [c(0), c(1, 1)],
          [c(1, -1), c(0)],
        ],
        dissipationFactor: [[c(1), c(0)]],
        stepNumerator: 1,
        stepDenominator: 2,
      },
      {
        transport: [
          [c(1), c(0)],
          [c(0), c(-1)],
        ],
        dissipationFactor: [[c(0), c(1)]],
        stepNumerator: 1,
        stepDenominator: 3,
      },
    ],
    maxRationalBits: 512,
    maxWork: 100000,
  };
  const e = certifyExactPassiveMidpointLedger(r);
  assert.ok(e.certificate);
  assert.equal(e.certificate.stepProofs.length, 2);
  assert.equal(
    verifyExactPassiveMidpointLedger(r, e).status,
    'verified-exact-passive-midpoint-ledger',
  );
  const forged = structuredClone(e);
  forged.certificate.losses[1]!.lossWeight = { numerator: '0', denominator: '1' };
  assert.equal(verifyExactPassiveMidpointLedger(r, forged).status, 'proof-mismatch');
  const limited = { ...r, maxWork: 1 };
  assert.equal(
    verifyExactPassiveMidpointLedger(limited, certifyExactPassiveMidpointLedger(limited)).status,
    'verified-passive-ledger-work-withheld',
  );
});
