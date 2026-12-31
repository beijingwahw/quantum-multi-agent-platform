import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezePauliPulseEvidence,
  validateFrozenPauliPulse,
  selectPauliPulseFromPilot,
  type FrozenPauliPulseRequest,
} from '../src/research/frozen-pauli-pulse-evidence.js';
const rational = (numerator: number, denominator = 1) => ({ numerator, denominator });
const plan: FrozenPauliPulseRequest = {
  pilotCohortId: 'pilot',
  freezeTick: 10,
  maxMagnitudes: 1,
  sectors: [{ id: 'a', halfAngleTangent: rational(1, 4), quadratureRatio: rational(1) }],
  targetGain: rational(0),
  bettingScale: rational(1),
  alpha: rational(1, 20),
};
const val = (p: FrozenPauliPulseRequest, plus: number, minus: number) => ({
  planDigest: freezePauliPulseEvidence(p).digest,
  validationCohortId: 'validation',
  acquiredAfterTick: 11,
  counts: [{ id: 'a', plus, minus }],
});
const num = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('exact half-angle and AM-GM support factors reproduce a sharp rational threshold', () => {
  const f = freezePauliPulseEvidence(plan);
  assert.deepEqual(f.sectors[0]!.lowerPlus, { numerator: '6', denominator: '17' });
  assert.deepEqual(f.sectors[0]!.lowerMinus, { numerator: '-10', denominator: '17' });
  assert.deepEqual(f.sectors[0]!.positiveFactor, { numerator: '23', denominator: '17' });
  assert.deepEqual(f.sectors[0]!.negativeFactor, { numerator: '7', denominator: '17' });
  // 23^10 /17^10 > 20; nine is insufficient.
  assert.equal(validateFrozenPauliPulse(plan, val(plan, 10, 0)).accepted, true);
  assert.equal(validateFrozenPauliPulse(plan, val(plan, 9, 0)).accepted, false);
  const exact = { ...plan, alpha: rational(17, 23) };
  assert.equal(validateFrozenPauliPulse(exact, val(exact, 1, 0)).accepted, true); // equality is allowed
});
test('exhaustive binomial null risk is bounded by the declared alpha, not fitted on validation', () => {
  const p = 0.62,
    N = 20;
  const angle = 2 * Math.atan(0.25),
    bias = 2 * p - 1;
  const gain = bias * Math.sin(angle) - Math.sqrt(1 - bias * bias) * (1 - Math.cos(angle));
  assert.ok(gain < 0);
  let risk = 0,
    coefficient = 1;
  for (let k = 0; k <= N; k++) {
    const accepted = validateFrozenPauliPulse(plan, val(plan, k, N - k)).accepted;
    if (accepted) risk += coefficient * p ** k * (1 - p) ** (N - k);
    if (k < N) coefficient = (coefficient * (N - k)) / (k + 1);
  }
  assert.ok(risk > 0 && risk <= 0.05);
});
test('256 independent two-sector signed Bloch laws validate the linear lower support and null-factor expectation', () => {
  const p = {
    ...plan,
    sectors: [
      { id: 'a', halfAngleTangent: rational(1, 4), quadratureRatio: rational(3, 2) },
      { id: 'b', halfAngleTangent: rational(-1, 4), quadratureRatio: rational(2, 3) },
    ],
    targetGain: rational(1, 10),
    bettingScale: rational(1, 2),
  };
  const f = freezePauliPulseEvidence(p);
  assert.equal(f.distinctMagnitudes, 1);
  let seed = 37,
    nulls = 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) / 65536;
  };
  for (let i = 0; i < 256; i++) {
    const w = rand(),
      a = 2 * rand() - 1,
      b = 2 * rand() - 1;
    const samples = [
      { weight: w, bias: a, angle: 2 * Math.atan(0.25) },
      { weight: 1 - w, bias: b, angle: -2 * Math.atan(0.25) },
    ];
    let gain = 0,
      support = 0,
      factor = 0;
    for (const [j, s] of samples.entries()) {
      const plus = (s.weight * (1 + s.bias)) / 2,
        minus = (s.weight * (1 - s.bias)) / 2,
        row = f.sectors[j]!;
      gain +=
        s.weight *
        (s.bias * Math.sin(s.angle) - Math.sqrt(1 - s.bias * s.bias) * (1 - Math.cos(s.angle)));
      support += plus * num(row.lowerPlus) + minus * num(row.lowerMinus);
      factor += plus * num(row.positiveFactor) + minus * num(row.negativeFactor);
    }
    assert.ok(support <= gain + 1e-12);
    if (gain <= 0.1) {
      nulls++;
      assert.ok(factor <= 1 + 1e-12);
    }
  }
  assert.ok(nulls > 100);
});
test('freeze binds normalized plan, and overlapping/early/missing/out-of-budget records are rejected', () => {
  const v = val(plan, 10, 1);
  assert.throws(
    () => validateFrozenPauliPulse(plan, { ...v, validationCohortId: 'pilot' }),
    /separately acquired/,
  );
  assert.throws(
    () => validateFrozenPauliPulse(plan, { ...v, acquiredAfterTick: 10 }),
    /separately acquired/,
  );
  assert.throws(
    () => validateFrozenPauliPulse({ ...plan, targetGain: rational(1, 20) }, v),
    /separately acquired/,
  );
  assert.throws(
    () => validateFrozenPauliPulse(plan, { ...v, counts: [{ id: 'other', plus: 1, minus: 1 }] }),
    /mismatch/,
  );
  assert.throws(
    () => validateFrozenPauliPulse(plan, { ...v, counts: [{ id: 'a', plus: 4097, minus: 0 }] }),
    /Invalid/,
  );
  assert.throws(
    () => freezePauliPulseEvidence({ ...plan, bettingScale: rational(100) }),
    /Negative/,
  );
  assert.throws(
    () =>
      freezePauliPulseEvidence({
        ...plan,
        sectors: [
          ...plan.sectors,
          { id: 'b', halfAngleTangent: rational(1, 3), quadratureRatio: rational(1) },
        ],
      }),
    /magnitude budget/,
  );
  const scaled = { ...plan, sectors: [{ ...plan.sectors[0]!, halfAngleTangent: rational(2, 8) }] };
  assert.equal(freezePauliPulseEvidence(scaled).digest, freezePauliPulseEvidence(plan).digest);
});

test('pilot chooses bounded magnitudes across opposed sectors, then requires fresh validation', () => {
  const r = {
    ...plan,
    positiveHalfAngleGrid: [rational(1, 4), rational(1, 2)],
    counts: [
      { id: 'a', plus: 95, minus: 5 },
      { id: 'b', plus: 5, minus: 95 },
    ],
  };
  const chosen = selectPauliPulseFromPilot(r);
  assert.equal(chosen.status, 'frozen-for-fresh-validation');
  assert.ok(chosen.selected);
  const f = freezePauliPulseEvidence(chosen.selected);
  assert.equal(f.distinctMagnitudes, 1);
  assert.ok(chosen.selected.sectors[0]!.halfAngleTangent.numerator > 0);
  assert.ok(chosen.selected.sectors[1]!.halfAngleTangent.numerator < 0);
  assert.equal(chosen.planDigest, f.digest);
  assert.throws(
    () =>
      validateFrozenPauliPulse(chosen.selected, {
        planDigest: f.digest,
        validationCohortId: 'pilot',
        acquiredAfterTick: 11,
        counts: r.counts,
      }),
    /separately acquired/,
  );
  const idle = selectPauliPulseFromPilot({ ...r, counts: [{ id: 'a', plus: 50, minus: 50 }] });
  assert.equal(idle.status, 'abstain-on-pilot');
  assert.equal(idle.selected, null);
});
test('16 independent assignment censuses reproduce exact pilot grid optimization', () => {
  let seed = 52;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 16; k++) {
    const r = {
      ...plan,
      bettingScale: rational(1, 4),
      maxMagnitudes: 1 + draw(2),
      positiveHalfAngleGrid: [rational(1, 4), rational(1, 2)],
      counts: Array.from({ length: 3 }, (_, j) => ({
        id: 's' + j,
        plus: draw(20),
        minus: draw(20),
      })),
    };
    const n = r.counts.reduce((s, c) => s + c.plus + c.minus, 0);
    const result = selectPauliPulseFromPilot(r);
    let best = 0;
    const angles = [rational(0), rational(1, 4), rational(-1, 4), rational(1, 2), rational(-1, 2)];
    for (let assignment = 0; assignment < 125; assignment++) {
      const a = Array.from({ length: 3 }, (_, i) => angles[Math.floor(assignment / 5 ** i) % 5]!);
      const magnitudes = new Set(
        a.filter((x) => x.numerator !== 0).map((x) => Math.abs(x.numerator) / x.denominator),
      );
      if (magnitudes.size > r.maxMagnitudes) continue;
      let score = 0,
        valid = true;
      for (const [i, row] of r.counts.entries()) {
        const u = a[i]!.numerator / a[i]!.denominator,
          phi = 2 * Math.atan(u);
        const t =
          Math.max(1, Math.round(1000 * Math.sqrt((row.minus + 1) / (row.plus + 1)))) / 1000;
        const plus = Math.sin(phi) - (1 - Math.cos(phi)) * t,
          minus = -Math.sin(phi) - (1 - Math.cos(phi)) / t;
        if (1 + plus / 4 < 0 || 1 + minus / 4 < 0) {
          valid = false;
          break;
        }
        score += row.plus * plus + row.minus * minus;
      }
      if (valid) best = Math.max(best, score / n);
    }
    assert.ok(Math.abs(num(result.empiricalMinorant) - best) < 1e-12);
  }
});
