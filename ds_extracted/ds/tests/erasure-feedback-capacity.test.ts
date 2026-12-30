import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditErasureFeedbackCapacity,
  planErasureFeedbackDeadline,
} from '../src/research/erasure-feedback-capacity.js';
const base = {
  dimension: 2,
  messageCount: '4',
  errorTolerance: { numerator: '11', denominator: '64' },
  erasures: {
    kind: 'iid' as const,
    transmissions: 4,
    probability: { numerator: '1', denominator: '2' },
  },
};
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('published strict no-feedback gap is not misclassified as no-feedback achievability', () => {
  const r = auditErasureFeedbackCapacity(base);
  assert.equal(r.maximumMessages, '4');
  assert.deepEqual(r.optimalFeedbackAverageSuccess, { numerator: '53', denominator: '64' });
  assert.deepEqual(r.firstInfeasibleAverageError, { numerator: '11', denominator: '40' });
  assert.equal(r.meetsFeedbackAverageErrorTarget, true);
  assert.equal(
    r.scope,
    'exact-ideal-classical-feedback-erasure-capacity-not-unassisted-achievability',
  );
});
test('endpoint erasures and a correlated block-erasure histogram', () => {
  const r = auditErasureFeedbackCapacity({
    ...base,
    erasures: { kind: 'survivor-histogram', weights: ['1', '0', '0', '0', '1'] },
  });
  assert.deepEqual(r.optimalFeedbackAverageSuccess, { numerator: '5', denominator: '8' });
  assert.equal(r.maximumMessages, '1');
  assert.equal(
    auditErasureFeedbackCapacity({
      ...base,
      errorTolerance: { numerator: '0', denominator: '1' },
      erasures: { ...base.erasures, probability: { numerator: '0', denominator: '1' } },
    }).maximumMessages,
    '16',
  );
  assert.equal(
    auditErasureFeedbackCapacity({
      ...base,
      erasures: { ...base.erasures, probability: { numerator: '1', denominator: '1' } },
    }).maximumMessages,
    '1',
  );
});
test('64 independent exhaustive erasure patterns and integer message-size scans', () => {
  let seed = 17;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const n = draw(7),
      d = 2 + draw(3),
      m = 1 + draw(25),
      e = draw(5),
      den = 5,
      p = draw(6) / 5;
    const r = auditErasureFeedbackCapacity({
      dimension: d,
      messageCount: String(m),
      errorTolerance: { numerator: String(e), denominator: String(den) },
      erasures: {
        kind: 'iid',
        transmissions: n,
        probability: { numerator: String(p * 5), denominator: '5' },
      },
    });
    const terms = Array.from({ length: 2 ** n }, (_, mask) => {
      let k = 0;
      for (let j = 0; j < n; j++) k += (mask >> j) & 1;
      return { k, w: (1 - p) ** k * p ** (n - k) };
    });
    const success = (M: number) => terms.reduce((s, x) => s + x.w * Math.min(1, d ** x.k / M), 0);
    assert.ok(Math.abs(v(r.optimalFeedbackAverageSuccess) - success(m)) < 1e-12);
    let lo = 1,
      hi = Math.floor(d ** n / (1 - e / den)) + 2;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (success(mid) >= 1 - e / den - 1e-12) lo = mid;
      else hi = mid;
    }
    assert.equal(r.maximumMessages, String(lo));
  }
});
test('reject malformed probabilities, message sizes and empty mass', () => {
  assert.throws(() => auditErasureFeedbackCapacity({ ...base, messageCount: '0' }), /one message/);
  assert.throws(
    () =>
      auditErasureFeedbackCapacity({
        ...base,
        errorTolerance: { numerator: '1', denominator: '1' },
      }),
    /probability/,
  );
  assert.throws(
    () =>
      auditErasureFeedbackCapacity({
        ...base,
        erasures: { kind: 'survivor-histogram', weights: ['0'] },
      }),
    /Empty/,
  );
});

test('deadline reserves real feedback wait between sends, not after receiver arrival', () => {
  const r = {
    dimension: 2,
    messageCount: '4',
    errorTolerance: { numerator: '11', denominator: '64' },
    probability: { numerator: '1', denominator: '2' },
    forwardCycles: 3,
    feedbackCycles: 2,
    deadlineCycles: 18,
    maxTransmissions: 32,
  };
  const a = planErasureFeedbackDeadline(r);
  assert.equal(a.status, 'minimum-transmissions');
  if (a.status === 'minimum-transmissions') {
    assert.equal(a.transmissions, 4);
    assert.equal(a.receiverDeadlineCycles, 18);
    assert.equal(a.senderConfirmationCycles, 20);
    assert.equal(a.previousBlock?.meetsFeedbackAverageErrorTarget, false);
  }
  assert.equal(
    planErasureFeedbackDeadline({ ...r, deadlineCycles: 17 }).status,
    'infeasible-at-deadline',
  );
  const zero = planErasureFeedbackDeadline({ ...r, messageCount: '1', deadlineCycles: 0 });
  assert.equal(zero.status, 'minimum-transmissions');
  if (zero.status === 'minimum-transmissions') assert.equal(zero.transmissions, 0);
});
test('64 tiny deadline plans match independent enumeration of erasure patterns and block durations', () => {
  let seed = 107;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const dimension = 2 + draw(3),
      M = 1 + draw(8),
      forwardCycles = 1 + draw(4),
      feedbackCycles = draw(5),
      deadlineCycles = draw(20),
      e = draw(4),
      p = draw(5);
    const r = planErasureFeedbackDeadline({
      dimension,
      messageCount: String(M),
      errorTolerance: { numerator: String(e), denominator: '4' },
      probability: { numerator: String(p), denominator: '4' },
      forwardCycles,
      feedbackCycles,
      deadlineCycles,
      maxTransmissions: 6,
    });
    let best = -1;
    for (let n = 0; n <= 6; n++) {
      if (n > 0 && n * forwardCycles + (n - 1) * feedbackCycles > deadlineCycles) break;
      let success = 0;
      for (let mask = 0; mask < 2 ** n; mask++) {
        let k = 0;
        for (let j = 0; j < n; j++) k += (mask >> j) & 1;
        success += (1 - p / 4) ** k * (p / 4) ** (n - k) * Math.min(1, dimension ** k / M);
      }
      if (success >= 1 - e / 4 - 1e-12) {
        best = n;
        break;
      }
    }
    if (best < 0) assert.equal(r.status, 'infeasible-at-deadline');
    else {
      assert.equal(r.status, 'minimum-transmissions');
      if (r.status === 'minimum-transmissions') assert.equal(r.transmissions, best);
    }
  }
});

test('128 exact independent convolution histograms agree with linear binomial recurrence', () => {
  let seed = 318901;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const den = 1 + draw(10000),
      num = draw(den + 1),
      eDen = 1 + draw(1000),
      eNum = draw(eDen),
      n = draw(48);
    const r = {
      dimension: 2 + draw(200),
      messageCount: String(1 + draw(2 ** 20)),
      errorTolerance: { numerator: String(eNum), denominator: String(eDen) },
    };
    let mass = [1n];
    for (let i = 0; i < n; i++) {
      const next = Array<bigint>(mass.length + 1).fill(0n);
      for (const [k, w] of mass.entries()) {
        next[k]! += w * BigInt(num);
        next[k + 1]! += w * BigInt(den - num);
      }
      mass = next;
    }
    const a = auditErasureFeedbackCapacity({
      ...r,
      erasures: {
        kind: 'iid',
        transmissions: n,
        probability: { numerator: String(num), denominator: String(den) },
      },
    });
    const b = auditErasureFeedbackCapacity({
      ...r,
      erasures: { kind: 'survivor-histogram', weights: mass.map(String) },
    });
    assert.deepEqual(a, b);
  }
});
