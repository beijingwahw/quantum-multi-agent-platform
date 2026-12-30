import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQutritPhaseMagicInjection } from '../src/research/qutrit-phase-magic-injection.js';
test('exact three-branch ninth-root qutrit T-dagger injection uses only centered diagonal Clifford recovery', () => {
  const r = { resourcePhaseExponents: [0, 1, 8], targetPhaseExponents: [0, 8, 1] };
  const e = certifyQutritPhaseMagicInjection(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.deepEqual(
    e.certificate.branches.map((b) => [b.centeredPhasePower, b.logicalZPower]),
    [
      [0, 0],
      [1, 1],
      [2, 1],
    ],
  );
  for (const b of e.certificate.branches) {
    assert.deepEqual(b.correctedPhaseExponents, r.targetPhaseExponents);
    assert.deepEqual(b.idealOutcomeProbability, { numerator: '1', denominator: '3' });
  }
  assert.equal(
    certifyQutritPhaseMagicInjection({ ...r, targetPhaseExponents: [0, 0, 0] }).status,
    'non-clifford-branch-correction-required',
  );
  assert.throws(
    () => certifyQutritPhaseMagicInjection({ ...r, resourcePhaseExponents: [0, 1, -1] }),
    /canonical/,
  );
});
