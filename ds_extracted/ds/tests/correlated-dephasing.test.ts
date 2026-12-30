import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeCorrelatedDephasing,
  allocateIndependentDephasingEchoBudget,
  optimizeCorrelatedDephasingTiming,
  optimizeSharedSourceDephasing,
  selectCorrelatedEchoRiskPlan,
} from '../src/research/correlated-dephasing.js';
const base = {
  correlation: { numerator: 9, denominator: 10 },
  stationaryVariance: { numerator: 1, denominator: 100 },
  exposures: Array.from({ length: 4 }, (_, i) => ({ tick: i, weight: 1 })),
  maxEchoes: 1,
  maxWork: 100000,
};
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('static coherent covariance scales quadratically without an echo and cancels with balanced sign', () => {
  const r = optimizeCorrelatedDephasing({ ...base, correlation: { numerator: 1, denominator: 1 } });
  assert.equal(r.status, 'optimal-in-declared-echo-family');
  if (r.status === 'optimal-in-declared-echo-family') {
    assert.deepEqual(r.phaseVariance, { numerator: '0', denominator: '1' });
    assert.deepEqual(r.noEchoPhaseVariance, { numerator: '4', denominator: '25' });
    assert.deepEqual(r.independentSameMarginalVariance, { numerator: '1', denominator: '25' });
    assert.equal(r.echoes, 1);
  }
});
test('negative temporal correlations can prefer no echo; white-noise limit is sign independent', () => {
  const r = optimizeCorrelatedDephasing({
    ...base,
    correlation: { numerator: -1, denominator: 1 },
  });
  if (r.status === 'optimal-in-declared-echo-family') {
    assert.equal(r.echoes, 0);
    assert.equal(v(r.phaseVariance), 0);
  } else assert.fail('expected solution');
  const a = optimizeCorrelatedDephasing({ ...base, correlation: { numerator: 0, denominator: 1 } });
  if (a.status === 'optimal-in-declared-echo-family')
    assert.deepEqual(a.phaseVariance, a.independentSameMarginalVariance);
  else assert.fail('expected solution');
});
test('128 tiny independent full covariance/echo censuses reproduce exact finite minimum', () => {
  let seed = 97;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 128; i++) {
    const n = 2 + draw(7),
      rho = draw(11) - 5,
      cap = draw(n);
    let tick = 0;
    const exposures = Array.from({ length: n }, () => ({
      tick: (tick += 1 + draw(3)),
      weight: 1 + draw(3),
    }));
    const r = optimizeCorrelatedDephasing({
      ...base,
      correlation: { numerator: rho, denominator: 5 },
      maxEchoes: cap,
      exposures,
    });
    let best = Infinity;
    for (let mask = 0; mask < 1 << (n - 1); mask++) {
      const signs = Array.from({ length: n }, (_, j) =>
        j === 0 ? 1 : (mask >> (j - 1)) & 1 ? -1 : 1,
      );
      if (signs.filter((s, j) => j > 0 && s !== signs[j - 1]).length > cap) continue;
      let variance = 0;
      for (let j = 0; j < n; j++)
        for (let k = 0; k < n; k++)
          variance +=
            (signs[j]! *
              signs[k]! *
              exposures[j]!.weight *
              exposures[k]!.weight *
              (rho / 5) ** Math.abs(exposures[j]!.tick - exposures[k]!.tick)) /
            100;
      best = Math.min(best, variance);
    }
    assert.equal(r.status, 'optimal-in-declared-echo-family');
    if (r.status === 'optimal-in-declared-echo-family') {
      assert.ok(Math.abs(v(r.phaseVariance) - best) < 1e-12);
      const I = -Math.expm1(-Math.max(0, best) / 2) / 2;
      assert.ok(
        v(r.plusStateInfidelityLower) <= I + 1e-12 && v(r.plusStateInfidelityUpper) >= I - 1e-12,
      );
    }
  }
});
test('work exhaustion is explicit and invalid covariance rejects', () => {
  assert.equal(optimizeCorrelatedDephasing({ ...base, maxWork: 1 }).status, 'budget-exhausted');
  assert.throws(
    () => optimizeCorrelatedDephasing({ ...base, correlation: { numerator: 2, denominator: 1 } }),
    /Invalid/,
  );
});
test('zero declared marginal variance needs no echo pulses', () => {
  const a = optimizeCorrelatedDephasing({
    ...base,
    stationaryVariance: { numerator: 0, denominator: 1 },
  });
  assert.equal(a.status, 'optimal-in-declared-echo-family');
  if (a.status === 'optimal-in-declared-echo-family') {
    assert.equal(a.echoes, 0);
    assert.deepEqual(a.phaseVariance, { numerator: '0', denominator: '1' });
  }
});

test('global echo budget prioritizes the independently noisier phase source', () => {
  const r = allocateIndependentDephasingEchoBudget({
    qubits: [
      {
        id: 'high',
        model: {
          ...base,
          correlation: { numerator: 1, denominator: 1 },
          stationaryVariance: { numerator: 1, denominator: 10 },
        },
      },
      {
        id: 'low',
        model: {
          ...base,
          correlation: { numerator: 1, denominator: 1 },
          stationaryVariance: { numerator: 1, denominator: 100 },
        },
      },
    ],
    totalEchoBudget: 1,
    maxWork: 100000,
  });
  assert.equal(r.status, 'optimal-declared-global-echo-budget');
  if (r.status === 'optimal-declared-global-echo-budget') {
    assert.equal(r.assignments[0]!.echoes, 1);
    assert.equal(r.assignments[1]!.echoes, 0);
    assert.deepEqual(r.phaseVariance, { numerator: '4', denominator: '25' });
  }
});
test('64 independent brute joint sign allocations match global exact covariance budget', () => {
  let seed = 23;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const cap = draw(4);
    const qubits = Array.from({ length: 3 }, (_, j) => ({
      id: String(j),
      model: {
        ...base,
        correlation: { numerator: draw(7) - 3, denominator: 3 },
        stationaryVariance: { numerator: 1 + draw(4), denominator: 100 },
        exposures: [
          { tick: 0, weight: 1 },
          { tick: 1, weight: 1 + draw(2) },
          { tick: 3, weight: 1 },
        ],
        maxEchoes: 2,
      },
    }));
    const a = allocateIndependentDephasingEchoBudget({
      qubits,
      totalEchoBudget: cap,
      maxWork: 100000,
    });
    let best = Infinity;
    for (let mask = 0; mask < 64; mask++) {
      let echoes = 0,
        s = 0;
      for (const [j, q] of qubits.entries()) {
        const z = [1, (mask >> (2 * j)) & 1 ? -1 : 1, (mask >> (2 * j + 1)) & 1 ? -1 : 1];
        echoes += Number(z[0] !== z[1]) + Number(z[1] !== z[2]);
        for (let i = 0; i < 3; i++)
          for (let l = 0; l < 3; l++)
            s +=
              (z[i]! *
                z[l]! *
                q.model.exposures[i]!.weight *
                q.model.exposures[l]!.weight *
                (q.model.correlation.numerator / 3) **
                  Math.abs(q.model.exposures[i]!.tick - q.model.exposures[l]!.tick) *
                q.model.stationaryVariance.numerator) /
              100;
      }
      if (echoes <= cap) best = Math.min(best, s);
    }
    assert.equal(a.status, 'optimal-declared-global-echo-budget');
    if (a.status === 'optimal-declared-global-echo-budget')
      assert.ok(Math.abs(v(a.phaseVariance) - best) < 1e-11);
  }
});

test('positive correlation without echo prefers longest available gap', () => {
  const a = optimizeCorrelatedDephasingTiming({
    correlation: { numerator: 1, denominator: 2 },
    stationaryVariance: { numerator: 1, denominator: 1 },
    exposures: [
      { earliestTick: 0, latestTick: 0, weight: 1 },
      { earliestTick: 1, latestTick: 5, weight: 1 },
    ],
    horizon: 5,
    maxEchoes: 0,
    maxWork: 1000,
  });
  assert.equal(a.status, 'optimal-in-declared-timing-and-echo-family');
  if (a.status === 'optimal-in-declared-timing-and-echo-family') {
    assert.equal(a.completionTick, 5);
    assert.deepEqual(a.phaseVariance, { numerator: '33', denominator: '16' });
  }
  const b = optimizeCorrelatedDephasingTiming({
    correlation: { numerator: 1, denominator: 2 },
    stationaryVariance: { numerator: 1, denominator: 1 },
    exposures: [
      { earliestTick: 0, latestTick: 0, weight: 1 },
      { earliestTick: 1, latestTick: 5, weight: 1 },
    ],
    horizon: 5,
    maxEchoes: 1,
    maxWork: 1000,
  });
  if (b.status === 'optimal-in-declared-timing-and-echo-family') {
    assert.equal(b.completionTick, 1);
    assert.deepEqual(b.phaseVariance, { numerator: '1', denominator: '1' });
  } else assert.fail('expected feasible');
});
test('64 tiny independent exhaustive timing and echo choices reproduce optimal covariance', () => {
  let seed = 991;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const n = 2 + draw(3),
      rho = (draw(7) - 3) / 3,
      cap = draw(n);
    const exposures = Array.from({ length: n }, (_, j) => ({
      earliestTick: j,
      latestTick: j + draw(3),
      weight: 1 + draw(3),
    }));
    const a = optimizeCorrelatedDephasingTiming({
      correlation: { numerator: Math.round(rho * 3), denominator: 3 },
      stationaryVariance: { numerator: 1, denominator: 10 },
      exposures,
      horizon: 8,
      maxEchoes: cap,
      maxWork: 100000,
    });
    let best = Infinity;
    function visit(t: number[], s: number[], pulses: number) {
      const k = t.length;
      if (k === n) {
        let variance = 0;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            variance +=
              (s[i]! *
                s[j]! *
                exposures[i]!.weight *
                exposures[j]!.weight *
                rho ** Math.abs(t[i]! - t[j]!)) /
              10;
        best = Math.min(best, variance);
        return;
      }
      for (
        let x = Math.max(exposures[k]!.earliestTick, k === 0 ? 0 : t[k - 1]! + 1);
        x <= exposures[k]!.latestTick;
        x++
      )
        for (const sign of k === 0 ? [1] : [1, -1]) {
          const p = pulses + Number(k > 0 && s[k - 1] !== sign);
          if (p <= cap) visit([...t, x], [...s, sign], p);
        }
    }
    visit([], [], 0);
    assert.equal(a.status, 'optimal-in-declared-timing-and-echo-family');
    if (a.status === 'optimal-in-declared-timing-and-echo-family')
      assert.ok(Math.abs(v(a.phaseVariance) - best) < 1e-11);
  }
});
test('timing-window conflict is infeasible, not budget exhaustion', () => {
  const r = {
    correlation: { numerator: 1, denominator: 2 },
    stationaryVariance: { numerator: 1, denominator: 1 },
    horizon: 2,
    maxEchoes: 1,
    maxWork: 1000,
  };
  assert.equal(
    optimizeCorrelatedDephasingTiming({
      ...r,
      exposures: [
        { earliestTick: 1, latestTick: 1, weight: 1 },
        { earliestTick: 1, latestTick: 1, weight: 1 },
      ],
    }).status,
    'infeasible-timing-windows',
  );
  assert.equal(
    optimizeCorrelatedDephasingTiming({
      ...r,
      maxWork: 1,
      exposures: [
        { earliestTick: 0, latestTick: 2, weight: 1 },
        { earliestTick: 1, latestTick: 2, weight: 1 },
      ],
    }).status,
    'budget-exhausted',
  );
});
test('zero declared timing-noise scale chooses earliest schedule without echoes', () => {
  const a = optimizeCorrelatedDephasingTiming({
    correlation: { numerator: 1, denominator: 2 },
    stationaryVariance: { numerator: 0, denominator: 1 },
    horizon: 5,
    maxEchoes: 1,
    maxWork: 10,
    exposures: [
      { earliestTick: 0, latestTick: 0, weight: 1 },
      { earliestTick: 1, latestTick: 5, weight: 1 },
    ],
  });
  assert.equal(a.status, 'optimal-in-declared-timing-and-echo-family');
  if (a.status === 'optimal-in-declared-timing-and-echo-family') {
    assert.equal(a.completionTick, 1);
    assert.equal(a.echoes, 0);
  }
});

test('shared anticorrelated source cancels GHZ phase though false independent model does not', () => {
  const r = optimizeSharedSourceDephasing({
    qubits: 2,
    sources: [
      {
        correlation: { numerator: 1, denominator: 1 },
        stationaryVariance: { numerator: 1, denominator: 10 },
        mixing: [1, -1],
      },
    ],
    exposures: [
      { tick: 0, weights: [1, 1] },
      { tick: 1, weights: [1, 1] },
    ],
    maxEchoes: 0,
    maxWork: 1000,
  });
  assert.equal(r.status, 'optimal-in-declared-shared-source-echo-family');
  if (r.status === 'optimal-in-declared-shared-source-echo-family') {
    assert.deepEqual(r.phaseVariance, { numerator: '0', denominator: '1' });
    assert.deepEqual(r.discardedCrossQubitCovarianceApproximation, {
      numerator: '4',
      denominator: '5',
    });
  }
});
test('64 independent brute joint spatial-temporal sign masks reproduce exact optimum', () => {
  let seed = 196;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const n = 3,
      cap = draw(5),
      sources = Array.from({ length: 2 }, () => ({
        correlation: { numerator: draw(7) - 3, denominator: 3 },
        stationaryVariance: { numerator: 1 + draw(4), denominator: 10 },
        mixing: [draw(5) - 2, draw(5) - 2],
      }));
    const exposures = Array.from({ length: n }, (_, i) => ({
      tick: i,
      weights: [draw(3), draw(3)],
    }));
    const r = optimizeSharedSourceDephasing({
      qubits: 2,
      sources,
      exposures,
      maxEchoes: cap,
      maxWork: 10000,
    });
    let best = Infinity;
    for (let m = 0; m < 16; m++) {
      const masks = [0, m & 3, m >> 2];
      let echoes = 0;
      for (let i = 1; i < n; i++)
        for (let j = 0; j < 2; j++) echoes += ((masks[i]! ^ masks[i - 1]!) >> j) & 1;
      if (echoes > cap) continue;
      let variance = 0;
      for (const s of sources) {
        const a = masks.map((m, i) =>
          s.mixing.reduce(
            (v, c, j) => v + c * exposures[i]!.weights[j]! * ((m >> j) & 1 ? -1 : 1),
            0,
          ),
        );
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            variance +=
              (a[i]! *
                a[j]! *
                (s.correlation.numerator / 3) ** Math.abs(i - j) *
                s.stationaryVariance.numerator) /
              10;
      }
      best = Math.min(best, variance);
    }
    assert.equal(r.status, 'optimal-in-declared-shared-source-echo-family');
    if (r.status === 'optimal-in-declared-shared-source-echo-family')
      assert.ok(Math.abs(v(r.phaseVariance) - best) < 1e-10);
  }
});
test('shared-source work cap and malformed mixing vector reject explicitly', () => {
  const r = {
    qubits: 2,
    sources: [
      {
        correlation: { numerator: 1, denominator: 2 },
        stationaryVariance: { numerator: 1, denominator: 10 },
        mixing: [1, 1],
      },
    ],
    exposures: [
      { tick: 0, weights: [1, 1] },
      { tick: 2, weights: [1, 1] },
    ],
    maxEchoes: 1,
    maxWork: 1,
  };
  assert.equal(optimizeSharedSourceDephasing(r).status, 'budget-exhausted');
  assert.throws(
    () => optimizeSharedSourceDephasing({ ...r, sources: [{ ...r.sources[0]!, mixing: [1] }] }),
    /Invalid shared-source/,
  );
});

test('perfect echo is not automatically selected under an explicit bad-pulse upper bound', () => {
  const model = { ...base, correlation: { numerator: 1, denominator: 1 } };
  const high = selectCorrelatedEchoRiskPlan({
    model,
    badPulseProbabilityUpper: { numerator: 1, denominator: 10 },
    maxWork: 10000,
  });
  assert.equal(high.status, 'optimal-declared-risk-upper-bound');
  if (high.status === 'optimal-declared-risk-upper-bound') {
    assert.equal(high.selected.echoes, 0);
    assert.deepEqual(high.combinedInfidelityUpper, { numerator: '1', denominator: '25' });
  }
  const low = selectCorrelatedEchoRiskPlan({
    model,
    badPulseProbabilityUpper: { numerator: 1, denominator: 1000 },
    maxWork: 10000,
  });
  assert.equal(low.status, 'optimal-declared-risk-upper-bound');
  if (low.status === 'optimal-declared-risk-upper-bound') {
    assert.equal(low.selected.echoes, 1);
    assert.deepEqual(low.combinedInfidelityUpper, { numerator: '1', denominator: '1000' });
  }
});
test('64 tiny brute sign-and-pulse-fault upper bounds agree with exact risk selection', () => {
  let seed = 34;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const n = 2 + draw(5),
      rho = draw(7) - 3,
      cap = draw(n),
      p = draw(10),
      exposures = Array.from({ length: n }, (_, i) => ({ tick: i, weight: 1 + draw(3) }));
    const model = {
      ...base,
      correlation: { numerator: rho, denominator: 3 },
      maxEchoes: cap,
      exposures,
    };
    const a = selectCorrelatedEchoRiskPlan({
      model,
      badPulseProbabilityUpper: { numerator: p, denominator: 100 },
      maxWork: 100000,
    });
    let best = Infinity;
    for (let m = 0; m < 1 << (n - 1); m++) {
      const signs = Array.from({ length: n }, (_, j) =>
          j === 0 ? 1 : (m >> (j - 1)) & 1 ? -1 : 1,
        ),
        echoes = signs.filter((s, j) => j > 0 && s !== signs[j - 1]).length;
      if (echoes > cap) continue;
      let V = 0;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          V +=
            (signs[i]! *
              signs[j]! *
              exposures[i]!.weight *
              exposures[j]!.weight *
              (rho / 3) ** Math.abs(i - j)) /
            100;
      best = Math.min(best, Math.min(1, Math.min(0.5, Math.max(0, V) / 4) + (echoes * p) / 100));
    }
    assert.equal(a.status, 'optimal-declared-risk-upper-bound');
    if (a.status === 'optimal-declared-risk-upper-bound')
      assert.ok(Math.abs(v(a.combinedInfidelityUpper) - best) < 1e-12);
  }
});
