import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFeedbackPhaseErasure } from '../src/research/feedback-phase-erasure.js';
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('actual random X reply preserves phase, fake random reply destroys distinct-tag coherence', () => {
  const p = {
    tagBits: 2,
    addresses: [
      { id: 'a', tag: 0, weight: 1 },
      { id: 'b', tag: 1, weight: 1 },
    ],
    trueXOutcome: 1,
    reportedXOutcome: 0,
  };
  const r = evaluateFeedbackPhaseErasure(p);
  assert.deepEqual(r.trueOutcomeProbability, { numerator: '1', denominator: '4' });
  assert.deepEqual(r.chosenCorrectionFidelity, { numerator: '0', denominator: '1' });
  assert.deepEqual(r.independentUniformReplyAverageFidelity, { numerator: '1', denominator: '2' });
  assert.deepEqual(
    evaluateFeedbackPhaseErasure({ ...p, reportedXOutcome: 1 }).chosenCorrectionFidelity,
    { numerator: '1', denominator: '1' },
  );
});
test('64 direct Walsh phase enumerations reproduce exact independent fake-reply average including shared tags', () => {
  let seed = 103;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const h = 1 + draw(5),
      N = 1 << h,
      addresses = Array.from({ length: 2 + draw(10) }, (_, i) => ({
        id: String(i),
        tag: draw(N),
        weight: 1 + draw(10),
      }));
    const trueXOutcome = draw(N),
      reportedXOutcome = draw(N),
      r = evaluateFeedbackPhaseErasure({ tagBits: h, addresses, trueXOutcome, reportedXOutcome });
    const total = addresses.reduce((s, x) => s + x.weight, 0);
    function fidelity(y: number) {
      let overlap = 0;
      for (const a of addresses) {
        let b = 0;
        for (let j = 0; j < h; j++) b += ((a.tag >> j) & 1) * (((y ^ trueXOutcome) >> j) & 1);
        overlap += a.weight * (-1) ** b;
      }
      return (overlap / total) ** 2;
    }
    assert.ok(Math.abs(v(r.chosenCorrectionFidelity) - fidelity(reportedXOutcome)) < 1e-12);
    const exact = Array.from({ length: N }, (_, y) => fidelity(y)).reduce((s, x) => s + x, 0) / N;
    assert.ok(Math.abs(v(r.independentUniformReplyAverageFidelity) - exact) < 1e-12);
  }
});
test('invalid tags or zero masses reject before any fidelity output', () => {
  const p = {
    tagBits: 1,
    addresses: [{ id: 'a', tag: 0, weight: 1 }],
    trueXOutcome: 0,
    reportedXOutcome: 0,
  };
  assert.throws(
    () => evaluateFeedbackPhaseErasure({ ...p, addresses: [{ id: 'a', tag: 2, weight: 1 }] }),
    /Invalid/,
  );
  assert.throws(
    () => evaluateFeedbackPhaseErasure({ ...p, addresses: [{ id: 'a', tag: 0, weight: 0 }] }),
    /Zero/,
  );
});
