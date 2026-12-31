import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezeRcsMixtureAudit,
  evaluateRcsMixtureAudit,
  type RcsMixturePlan,
} from '../src/research/rcs-mixture-audit.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base: RcsMixturePlan = {
  freezeTick: 12,
  modelId: 'predeclared-circuits',
  nullMaximumFidelity: p(0),
  alternativeFidelity: p(1),
  alpha: p(1, 20),
  circuits: [{ id: 'c0', idealWeights: [0, 1, 2, 5], shots: 8 }],
};
const validation = (r: RcsMixturePlan, counts: readonly number[]) => ({
  planDigest: freezeRcsMixtureAudit(r).digest,
  cohortId: 'fresh',
  acquisitionStartTick: 13,
  circuits: [{ id: 'c0', counts }],
});
test('identical LXEB scalar can carry different exact likelihood evidence at equal verified sample count', () => {
  const a = evaluateRcsMixtureAudit(base, validation(base, [1, 0, 1, 6]));
  const b = evaluateRcsMixtureAudit(base, validation(base, [0, 2, 0, 6]));
  assert.equal(a.linearXeb, b.linearXeb);
  assert.equal(a.finiteModelLinearFidelity, b.finiteModelLinearFidelity);
  assert.equal(a.verifiedSamples, b.verifiedSamples);
  assert.equal(a.rejectedMixtureNull, false);
  assert.equal(b.rejectedMixtureNull, true);
});
test('exhaustive binomial null false rejection is bounded throughout declared mixture null', () => {
  const r = {
    ...base,
    nullMaximumFidelity: p(1, 4),
    circuits: [{ id: 'c0', idealWeights: [1, 3], shots: 20 }],
  };
  for (const phi of [0, 1 / 8, 1 / 4]) {
    const high = (1 - phi) / 2 + (phi * 3) / 4;
    let risk = 0,
      coef = 1;
    for (let k = 0; k <= 20; k++) {
      const actual = evaluateRcsMixtureAudit(r, validation(r, [20 - k, k])).rejectedMixtureNull;
      const independent = 4n ** 20n >= 20n * 7n ** BigInt(20 - k) * 3n ** BigInt(k);
      assert.equal(actual, independent);
      if (actual) risk += coef * high ** k * (1 - high) ** (20 - k);
      if (k < 20) coef = (coef * (20 - k)) / (k + 1);
    }
    assert.ok(risk > 0 && risk <= 0.05);
  }
});
test('uniform ideal circuit cannot identify mixture fidelity; all-zero ideal mass and inconsistent evidence reject', () => {
  const r = { ...base, circuits: [{ id: 'c0', idealWeights: [1, 1, 1, 1], shots: 8 }] };
  const v = validation(r, [8, 0, 0, 0]);
  const a = evaluateRcsMixtureAudit(r, v);
  assert.equal(a.linearXeb, 0);
  assert.equal(a.finiteModelLinearFidelity, null);
  assert.equal(a.rejectedMixtureNull, false);
  assert.throws(
    () => freezeRcsMixtureAudit({ ...r, circuits: [{ id: 'c0', idealWeights: [0, 0], shots: 8 }] }),
    /zero mass/,
  );
  assert.throws(() => freezeRcsMixtureAudit({ ...r, nullMaximumFidelity: p(1) }), /alternative/);
  assert.throws(
    () => evaluateRcsMixtureAudit(r, { ...v, acquisitionStartTick: 12 }),
    /frozen cohort/,
  );
  assert.throws(
    () => evaluateRcsMixtureAudit(r, { ...v, circuits: [{ id: 'c0', counts: [7, 0, 0, 0] }] }),
    /malformed/,
  );
  assert.throws(() => evaluateRcsMixtureAudit({ ...r, alpha: p(1, 10) }, v), /frozen cohort/);
  const scaled = { ...base, circuits: [{ ...base.circuits[0]!, idealWeights: [0, 2, 4, 10] }] };
  assert.equal(freezeRcsMixtureAudit(base).digest, freezeRcsMixtureAudit(scaled).digest);
});

test('16 independent categorical multinomial censuses verify threshold and conservative type-I bound', () => {
  let seed = 91;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const factorial = (n: number) => {
    let p = 1;
    for (let i = 2; i <= n; i++) p *= i;
    return p;
  };
  for (let sample = 0; sample < 16; sample++) {
    const weights = Array.from({ length: 4 }, () => 1 + draw(15)),
      n = 5,
      total = weights.reduce((s, w) => s + w, 0);
    const r = {
      ...base,
      nullMaximumFidelity: p(1, 3),
      alternativeFidelity: p(3, 4),
      alpha: p(1, 4),
      circuits: [{ id: 'c0', idealWeights: weights, shots: n }],
    };
    const q0 = weights.map((w) => 2 / 3 / 4 + w / total / 3),
      q1 = weights.map((w) => 1 / 4 / 4 + (3 * w) / total / 4);
    let all = 0,
      risk = 0;
    for (let a = 0; a <= n; a++)
      for (let b = 0; b <= n - a; b++)
        for (let c = 0; c <= n - a - b; c++) {
          const counts = [a, b, c, n - a - b - c];
          const mass =
            (factorial(n) / counts.reduce((s, k) => s * factorial(k), 1)) *
            counts.reduce((s, k, j) => s * q0[j]! ** k, 1);
          const lr = counts.reduce((s, k, j) => s * (q1[j]! / q0[j]!) ** k, 1);
          const actual = evaluateRcsMixtureAudit(r, validation(r, counts)).rejectedMixtureNull;
          if (Math.abs(lr - 4) > 1e-10) assert.equal(actual, lr >= 4);
          all += mass;
          if (actual) risk += mass;
        }
    assert.ok(Math.abs(all - 1) < 1e-12);
    assert.ok(risk <= 0.25 + 1e-12);
  }
});
