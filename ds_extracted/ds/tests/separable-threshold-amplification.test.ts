import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planSeparableThresholdAmplification,
  planHeterogeneousSeparableThreshold,
  evaluateAntisymmetricPairedTest,
} from '../src/research/separable-threshold-amplification.js';
const base = {
  singleTestSoundnessUpper: { numerator: 1, denominator: 2 },
  independentHonestSuccessLower: { numerator: 9, denominator: 10 },
  falseAcceptanceTarget: { numerator: 1, denominator: 20 },
  falseRejectionTarget: { numerator: 1, denominator: 20 },
  maxRepetitions: 512,
  witnessQubitsPerTest: 8,
};
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('separable adversary soundness uses half exponent rather than falsely IID exponent', () => {
  const a = planSeparableThresholdAmplification(base);
  assert.equal(a.status, 'minimum-repetitions-for-declared-bounds');
  if (a.status === 'minimum-repetitions-for-declared-bounds') {
    assert.ok(Math.sqrt(v(a.separableFalseAcceptanceUpperSquared)) <= 0.05);
    assert.ok(v(a.independentHonestFalseRejectionUpper) <= 0.05);
    assert.equal(a.witnessQubits, 8 * a.repetitions);
    assert.equal(a.upperBoundRequiresSquareRoot, true);
    assert.equal(
      planSeparableThresholdAmplification({ ...base, maxRepetitions: a.repetitions - 1 }).status,
      'no-certified-threshold-within-cap',
    );
  }
});
test('64 tiny independent threshold censuses with explicit binomial outcomes match the exact minimum', () => {
  let seed = 97;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const sn = draw(5),
      an = sn + 1 + draw(5 - sn),
      s = sn / 5,
      a = an / 5,
      alpha = (1 + draw(5)) / 6,
      beta = (1 + draw(5)) / 6,
      cap = 1 + draw(8);
    const result = planSeparableThresholdAmplification({
      ...base,
      singleTestSoundnessUpper: { numerator: sn, denominator: 5 },
      independentHonestSuccessLower: { numerator: an, denominator: 5 },
      falseAcceptanceTarget: { numerator: Math.round(alpha * 6), denominator: 6 },
      falseRejectionTarget: { numerator: Math.round(beta * 6), denominator: 6 },
      maxRepetitions: cap,
    });
    let found: { n: number; m: number } | undefined;
    for (let n = 1; n <= cap && !found; n++)
      for (let m = 1; m <= n; m++) {
        const x = m / n,
          D =
            x <= s
              ? 0
              : s === 0
                ? Infinity
                : x * Math.log(x / s) + (x === 1 ? 0 : (1 - x) * Math.log((1 - x) / (1 - s)));
        const sound = Math.exp((-n * D) / 2);
        let reject = 0;
        for (let mask = 0; mask < 2 ** n; mask++) {
          let k = 0;
          for (let j = 0; j < n; j++) k += (mask >> j) & 1;
          if (k < m) reject += a ** k * (1 - a) ** (n - k);
        }
        if (sound <= alpha + 1e-12 && reject <= beta + 1e-12) {
          found = { n, m };
          break;
        }
      }
    if (!found) assert.equal(result.status, 'no-certified-threshold-within-cap');
    else {
      assert.equal(result.status, 'minimum-repetitions-for-declared-bounds');
      if (result.status === 'minimum-repetitions-for-declared-bounds')
        assert.deepEqual({ n: result.repetitions, m: result.acceptAtLeast }, found);
    }
  }
});
test('zero single-copy separable acceptance and perfect honest witness exact endpoint', () => {
  const a = planSeparableThresholdAmplification({
    ...base,
    singleTestSoundnessUpper: { numerator: 0, denominator: 1 },
    independentHonestSuccessLower: { numerator: 1, denominator: 1 },
  });
  assert.equal(a.status, 'minimum-repetitions-for-declared-bounds');
  if (a.status === 'minimum-repetitions-for-declared-bounds') {
    assert.equal(a.repetitions, 1);
    assert.equal(a.acceptAtLeast, 1);
    assert.deepEqual(a.separableFalseAcceptanceUpperSquared, { numerator: '0', denominator: '1' });
  }
});

test('heterogeneous tilt-grid soundness and independent honest rejection match exhaustive thresholds', () => {
  let seed = 178;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const tests = Array.from({ length: 1 + draw(7) }, (_, i) => {
      const s = draw(5),
        a = s + 1 + draw(5 - s);
      return {
        id: String(i),
        soundnessUpper: { numerator: s, denominator: 5 },
        honestSuccessLower: { numerator: a, denominator: 5 },
        witnessQubits: 1 + draw(10),
      };
    });
    const alpha = (1 + draw(5)) / 6,
      beta = (1 + draw(5)) / 6,
      tilts = [1, 2, 3, 5, 10],
      n = tests.length;
    const r = planHeterogeneousSeparableThreshold({
      tests,
      rationalTilts: tilts.map((x) => ({ numerator: x, denominator: 1 })),
      falseAcceptanceTarget: { numerator: Math.round(alpha * 6), denominator: 6 },
      falseRejectionTarget: { numerator: Math.round(beta * 6), denominator: 6 },
    });
    let found = -1;
    for (let m = 1; m <= n; m++) {
      let sound2 = Math.min(
        ...tilts.map(
          (z) =>
            tests.reduce((v, t) => v * (1 + ((z - 1) * t.soundnessUpper.numerator) / 5), 1) /
            z ** m,
        ),
      );
      if (m === n)
        sound2 = Math.min(
          sound2,
          tests.reduce((v, t) => (v * t.soundnessUpper.numerator) / 5, 1),
        );
      let reject = 0;
      for (let mask = 0; mask < 2 ** n; mask++) {
        let k = 0,
          p = 1;
        for (let j = 0; j < n; j++) {
          const a = tests[j]!.honestSuccessLower.numerator / 5;
          if ((mask >> j) & 1) {
            k++;
            p *= a;
          } else p *= 1 - a;
        }
        if (k < m) reject += p;
      }
      if (sound2 <= alpha ** 2 + 1e-12 && reject <= beta + 1e-12) {
        found = m;
        break;
      }
    }
    if (found < 0) assert.equal(r.status, 'no-certified-threshold-in-grid');
    else {
      assert.equal(r.status, 'minimum-acceptance-threshold-in-grid');
      if (r.status === 'minimum-acceptance-threshold-in-grid') assert.equal(r.acceptAtLeast, found);
    }
  }
});
test('published antisymmetric sharpness family has exact above-iid acceptance despite fully separate laboratories', () => {
  const r = evaluateAntisymmetricPairedTest(4, 2, 1);
  assert.deepEqual(r.singleSeparableAcceptance, { numerator: '1', denominator: '2' });
  assert.deepEqual(r.independentCopyProductAcceptance, { numerator: '1', denominator: '4' });
  assert.deepEqual(r.exactSeparableAcrossLabsAcceptance, { numerator: '3', denominator: '8' });
  assert.deepEqual(r.universalHalfExponentUpper, { numerator: '1', denominator: '2' });
  assert.equal(r.strictFailureOfIndependentProduct, true);
  // Independently expand the two antisymmetric projectors
  // (I-F_1)(I-F_2)/4 on locally maximally entangled register pairs.
  for (let d = 2; d <= 8; d++) {
    const amplitudes = new Map<string, number>();
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) amplitudes.set([i, i, j, j].join(','), 1 / d);
    let expectation = 0;
    for (const [key, amp] of amplitudes.entries()) {
      const q = key.split(',').map(Number);
      for (let mask = 0; mask < 4; mask++) {
        const z = [...q];
        if (mask & 1) [z[0], z[2]] = [z[2]!, z[0]!];
        if (mask & 2) [z[1], z[3]] = [z[3]!, z[1]!];
        expectation +=
          (amp * (amplitudes.get(z.join(',')) ?? 0) * (mask === 1 || mask === 2 ? -1 : 1)) / 4;
      }
    }
    assert.ok(
      Math.abs(
        expectation -
          v(evaluateAntisymmetricPairedTest(d, 2, 1).exactSeparableAcrossLabsAcceptance),
      ) < 1e-12,
    );
  }
});
