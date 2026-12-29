import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAncillaFrequencyBell as evaluate,
  type AncillaFrequencySetting,
  type AncillaFrequencyBellRequest,
} from '../src/research/ancilla-frequency-bell.js';
const one = { numerator: 1, denominator: 1 },
  zero = { numerator: 0, denominator: 1 };
const p = (
  directionNumerators: readonly [number, number, number],
  directionDenominator: number,
): AncillaFrequencySetting => ({
  directionNumerators,
  directionDenominator,
  plusIndistinguishability: one,
  minusIndistinguishability: one,
  plusDelivery: one,
  minusDelivery: one,
});
const fixture: AncillaFrequencyBellRequest = {
  contextId: 'ideal-single-photon',
  visibility: one,
  alice: [p([1, 0, 0], 1), p([0, 0, 1], 1)],
  bob: [p([3, 0, 4], 5), p([3, 0, -4], 5)],
};
test('ideal conclusive CHSH contrast is not a full-outcome violation', () => {
  const r = evaluate(fixture);
  assert.equal(r.modelStateAndSettingIndependentConclusive, true);
  assert.ok(
    r.pairs.every(
      (p) =>
        p.jointConclusiveProbability.numerator === '1' &&
        p.jointConclusiveProbability.denominator === '16',
    ),
  );
  assert.deepEqual(r.postselectedChsh, { numerator: '-14', denominator: '5' });
  assert.equal(r.postselectedExceedsTwo, true);
  assert.equal(r.fullOutcomeExceedsTwo, false);
  assert.equal(r.loopholeFreeBellClaim, false);
});
test('unequal ancillary delivery invalidates state-independent conclusive model', () => {
  const r = evaluate({
    ...fixture,
    alice: [
      { ...fixture.alice[0], plusDelivery: { numerator: 1, denominator: 2 } },
      fixture.alice[1],
    ],
  });
  assert.equal(r.modelStateAndSettingIndependentConclusive, false);
  assert.deepEqual(r.aliceConclusiveStateIndependent, [false, true]);
});
test('distinguishability can increase conclusive rate while destroying information', () => {
  const r = evaluate({
    ...fixture,
    alice: fixture.alice.map((s) => ({
      ...s,
      plusIndistinguishability: zero,
      minusIndistinguishability: zero,
    })) as unknown as AncillaFrequencyBellRequest['alice'],
  });
  assert.equal(r.modelStateAndSettingIndependentConclusive, true);
  assert.deepEqual(r.postselectedChsh, { numerator: '0', denominator: '1' });
  assert.ok(
    r.pairs.every(
      (p) =>
        p.jointConclusiveProbability.numerator === '1' &&
        p.jointConclusiveProbability.denominator === '8',
    ),
  );
  const absent = evaluate({
    ...fixture,
    bob: [{ ...fixture.bob[0], plusDelivery: zero, minusDelivery: zero }, fixture.bob[1]],
  });
  assert.equal(absent.postselectedChsh, null);
  assert.throws(
    () => evaluate({ ...fixture, alice: [p([1, 1, 0], 1), fixture.alice[1]] }),
    /unit length/,
  );
});
