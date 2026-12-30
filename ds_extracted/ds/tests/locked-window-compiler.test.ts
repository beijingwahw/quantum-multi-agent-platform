import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileLockedWindows,
  compileContinuousLockedWindows,
  compileContinuousLockedWindowsSimplex,
  optimizeThreeGroupLockedDrive,
  auditLockedWindowSchedule,
} from '../src/research/locked-window-compiler.js';
test('PSD correlation can violate transitive locking; exact positive boundary replays', () => {
  const r = compileLockedWindows({
    groups: 3,
    totalTicks: 4,
    pairLockedTicks: [3, 1, 3],
    maxSearchNodes: 10000,
  });
  assert.equal(r.status, 'continuous-infeasible');
  if (r.status === 'continuous-infeasible')
    assert.deepEqual(r.witness.lhs, { numerator: 5, denominator: 4 });
  const a = compileLockedWindows({
    groups: 3,
    totalTicks: 4,
    pairLockedTicks: [3, 2, 3],
    maxSearchNodes: 10000,
  });
  assert.equal(a.status, 'feasible-certified');
  if (a.status === 'feasible-certified') {
    assert.equal(a.minimumWindowCountCertified, true);
    assert.equal(a.windows.length, 3);
    assert.ok(a.windows.every((w) => w.integerWindings.every((x) => x > 0)));
  }
});
test('stronger star facet excludes triangle-feasible four-group target', () => {
  const a = compileLockedWindows({
    groups: 4,
    totalTicks: 2,
    pairLockedTicks: [1, 1, 1, 0, 0, 0],
    maxSearchNodes: 10000,
  });
  assert.equal(a.status, 'continuous-infeasible');
  if (a.status === 'continuous-infeasible')
    assert.deepEqual(a.witness.lhs, { numerator: 3, denominator: 2 });
});
test('all 729 three-edge targets on eighths match independent continuous simplex feasibility and minimum support', () => {
  for (let a = 0; a <= 8; a++)
    for (let b = 0; b <= 8; b++)
      for (let c = 0; c <= 8; c++) {
        const target = [a, b, c],
          r = compileLockedWindows({
            groups: 3,
            totalTicks: 8,
            pairLockedTicks: target,
            maxSearchNodes: 10000,
          });
        let best = Infinity;
        for (let t = 0; t <= 16; t++) {
          const x = [t, 2 * a - t, 2 * b - t, 2 * c - t, 16 - 2 * (a + b + c) + 2 * t];
          if (x.every((v) => v >= 0)) best = Math.min(best, x.filter((v) => v > 0).length);
        }
        if (!Number.isFinite(best)) assert.equal(r.status, 'continuous-infeasible');
        else {
          assert.equal(r.status, 'feasible-certified');
          if (r.status === 'feasible-certified') {
            assert.equal(r.windows.length, best);
            const sum = r.windows.reduce(
              (s, w) => s + w.duration.numerator / w.duration.denominator,
              0,
            );
            assert.ok(Math.abs(sum - 1) < 1e-12);
            const pairs = [
              [0, 1],
              [0, 2],
              [1, 2],
            ];
            for (const [k, [i, j]] of pairs.entries()) {
              const got: number = r.windows.reduce(
                (s, w) =>
                  s +
                  (w.integerWindings[i!] === w.integerWindings[j!]
                    ? w.duration.numerator / w.duration.denominator
                    : 0),
                0,
              );
              assert.ok(Math.abs(got - target[k]! / 8) < 1e-12);
            }
          }
        }
      }
});
test('four-group exact grid search uses complete partitions and distinguishes exhaustion', () => {
  const target = [2, 1, 1, 1, 1, 2];
  const r = compileLockedWindows({
    groups: 4,
    totalTicks: 3,
    pairLockedTicks: target,
    maxSearchNodes: 100000,
  });
  assert.equal(r.status, 'feasible-certified');
  assert.equal(
    compileLockedWindows({ groups: 4, totalTicks: 3, pairLockedTicks: target, maxSearchNodes: 1 })
      .status,
    'search-budget-exhausted',
  );
});
test('independent four-group two-tick label census exactly reproduces all 729 grid decisions', () => {
  const pairs = [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ] as const,
    masks = new Set<string>();
  for (let state = 0; state < 256; state++) {
    const x = Array.from({ length: 4 }, (_, i) => (state >> (2 * i)) & 3);
    masks.add(pairs.map(([a, b]) => (x[a] === x[b] ? 1 : 0)).join(','));
  }
  const attainable = new Set<string>();
  for (const a of masks)
    for (const b of masks) {
      const x = a.split(',').map(Number),
        y = b.split(',').map(Number);
      attainable.add(x.map((v, i) => v + y[i]!).join(','));
    }
  for (let code = 0; code < 729; code++) {
    let q = code;
    const target = Array.from({ length: 6 }, () => {
      const x = q % 3;
      q = Math.floor(q / 3);
      return x;
    });
    const r = compileLockedWindows({
      groups: 4,
      totalTicks: 2,
      pairLockedTicks: target,
      maxSearchNodes: 100000,
    });
    assert.equal(r.status === 'feasible-certified', attainable.has(target.join(',')));
    assert.notEqual(r.status, 'search-budget-exhausted');
  }
});
test('four-group fractional continuous witness is feasible even though two-tick grid is infeasible', () => {
  const r = { groups: 4, totalTicks: 2, pairLockedTicks: [0, 1, 1, 1, 1, 1], maxBases: 10000 };
  assert.equal(
    compileLockedWindows({ ...r, maxSearchNodes: 100000 }).status,
    'infeasible-on-declared-integer-grid',
  );
  const c = compileContinuousLockedWindows(r);
  assert.equal(c.status, 'feasible-certified');
  if (c.status === 'feasible-certified') {
    assert.equal(c.bases, 6435);
    assert.equal(c.minimumWindowCountCertified, true);
    assert.equal(c.windows.length, 4);
    for (const x of c.windows) assert.deepEqual(x.duration, { numerator: '1', denominator: '4' });
  }
  const bad = compileContinuousLockedWindows({ ...r, pairLockedTicks: [1, 1, 1, 0, 0, 0] });
  assert.equal(bad.status, 'continuous-infeasible');
  assert.equal(bad.bases, 6435);
});
test('independent three-group analytic support census matches exact rational basis enumeration', () => {
  for (let a = 0; a <= 4; a++)
    for (let b = 0; b <= 4; b++)
      for (let c = 0; c <= 4; c++) {
        const model = { groups: 3, totalTicks: 4, pairLockedTicks: [a, b, c] };
        const analytic = compileLockedWindows({ ...model, maxSearchNodes: 10000 }),
          basis = compileContinuousLockedWindows({ ...model, maxBases: 100 });
        if (analytic.status === 'feasible-certified') {
          assert.equal(basis.status, 'feasible-certified');
          if (basis.status === 'feasible-certified')
            assert.equal(basis.windows.length, analytic.windows.length);
        } else assert.equal(basis.status, 'continuous-infeasible');
      }
});
test('truncated basis scan cannot assert exact minimum or continuous infeasibility', () => {
  const r = compileContinuousLockedWindows({
    groups: 4,
    totalTicks: 2,
    pairLockedTicks: [0, 1, 1, 1, 1, 1],
    maxBases: 1,
  });
  assert.notEqual(r.status, 'continuous-infeasible');
  if (r.status === 'feasible-certified') assert.equal(r.minimumWindowCountCertified, false);
  else assert.equal(r.status, 'basis-budget-exhausted');
});

test('normalized drive minimax can prefer an interior all-equal fraction over either minimum-support endpoint', () => {
  const r = optimizeThreeGroupLockedDrive({
    totalTicks: 8,
    pairLockedTicks: [2, 2, 3],
    maxNormalizedDrive: { numerator: 12, denominator: 1 },
  });
  assert.equal(r.status, 'optimal-ideal-drive');
  if (r.status === 'optimal-ideal-drive') {
    assert.deepEqual(r.peakNormalizedDrive, { numerator: '12', denominator: '1' });
    assert.deepEqual(r.allEqualFraction, { numerator: '1', denominator: '12' });
    assert.equal(r.windows.length, 5);
    assert.equal(r.meetsDeclaredNormalizedDriveCap, true);
  }
  const cap = optimizeThreeGroupLockedDrive({
    totalTicks: 8,
    pairLockedTicks: [2, 2, 3],
    maxNormalizedDrive: { numerator: 11, denominator: 1 },
  });
  assert.equal(cap.status, 'optimal-ideal-drive');
  if (cap.status === 'optimal-ideal-drive')
    assert.equal(cap.meetsDeclaredNormalizedDriveCap, false);
});
test('729 three-group targets independently replay exact winding rate and compare with dense interval search', () => {
  const value = (x: { numerator: string; denominator: string }) =>
    Number(x.numerator) / Number(x.denominator);
  for (let a = 0; a <= 8; a++)
    for (let b = 0; b <= 8; b++)
      for (let c = 0; c <= 8; c++) {
        const lo = Math.max(0, (a + b + c - 8) / 2),
          hi = Math.min(a, b, c),
          target = [a, b, c] as const;
        const r = optimizeThreeGroupLockedDrive({ totalTicks: 8, pairLockedTicks: target });
        if (lo > hi) {
          assert.equal(r.status, 'continuous-infeasible');
          continue;
        }
        assert.equal(r.status, 'optimal-ideal-drive');
        if (r.status !== 'optimal-ideal-drive') continue;
        const peak = value(r.peakNormalizedDrive);
        let sampleBest = Infinity;
        for (let j = 0; j <= 1000; j++) {
          const f = lo + ((hi - lo) * j) / 1000,
            lengths = [f, a - f, b - f, c - f, 8 - a - b - c + 2 * f],
            cls = [1, 2, 2, 2, 3];
          let raw = 0;
          for (let k = 0; k < 5; k++)
            if (lengths[k]! > 1e-12) raw = Math.max(raw, (8 * cls[k]!) / lengths[k]!);
          sampleBest = Math.min(sampleBest, raw);
        }
        assert.ok(peak <= sampleBest + 1e-8);
        const actual = Math.max(
          ...r.windows.map((w) => Math.max(...w.integerWindings) / value(w.duration)),
        );
        assert.ok(Math.abs(actual - peak) < 1e-9);
        const pairs = [
          [0, 1],
          [0, 2],
          [1, 2],
        ] as const;
        for (const [k, [u, v]] of pairs.entries()) {
          const got: number = r.windows.reduce(
            (s, w) => s + (w.integerWindings[u] === w.integerWindings[v] ? value(w.duration) : 0),
            0,
          );
          assert.ok(Math.abs(got - target[k]! / 8) < 1e-12);
        }
      }
});

test('independent actual-turn verifier rejects labels, phase sums, and mismatched durations', () => {
  const r = { groups: 3, totalTicks: 8, pairLockedTicks: [2, 2, 3] as const };
  const candidate = optimizeThreeGroupLockedDrive(r);
  assert.equal(candidate.status, 'optimal-ideal-drive');
  if (candidate.status !== 'optimal-ideal-drive') return;
  const audit = auditLockedWindowSchedule({
    ...r,
    windows: candidate.windows,
    maxNormalizedDrive: { numerator: 12, denominator: 1 },
  });
  assert.equal(audit.status, 'verified-ideal-overlaps');
  if (audit.status === 'verified-ideal-overlaps') {
    assert.deepEqual(audit.peakNormalizedDrive, { numerator: '12', denominator: '1' });
    assert.equal(audit.meetsDeclaredNormalizedDriveCap, true);
  }
  const badCap = auditLockedWindowSchedule({
    ...r,
    windows: candidate.windows,
    maxNormalizedDrive: { numerator: 11, denominator: 1 },
  });
  assert.equal(badCap.status, 'verified-ideal-overlaps');
  if (badCap.status === 'verified-ideal-overlaps')
    assert.equal(badCap.meetsDeclaredNormalizedDriveCap, false);
  const windows = candidate.windows.map((w) => ({ ...w, integerWindings: [...w.integerWindings] }));
  windows[0]!.integerWindings[0] = -windows[0]!.integerWindings[1]!;
  assert.equal(auditLockedWindowSchedule({ ...r, windows }).status, 'invalid');
  const badLabel = candidate.windows.map((w) => ({
    ...w,
    equalRateGroups: [...w.equalRateGroups],
  }));
  badLabel[0]!.equalRateGroups[0] = 2;
  assert.equal(auditLockedWindowSchedule({ ...r, windows: badLabel }).status, 'invalid');
  const badTime = candidate.windows.map((w) => ({ ...w, duration: { ...w.duration } }));
  badTime[0]!.duration.numerator = '2';
  assert.equal(auditLockedWindowSchedule({ ...r, windows: badTime }).status, 'invalid');
});

test('independent verifier accepts the continuous grid-gap witness and rejects the wrong target', () => {
  const r = { groups: 4, totalTicks: 2, pairLockedTicks: [0, 1, 1, 1, 1, 1] };
  const a = compileContinuousLockedWindows({ ...r, maxBases: 10000 });
  assert.equal(a.status, 'feasible-certified');
  if (a.status === 'feasible-certified') {
    const replay = auditLockedWindowSchedule({ ...r, windows: a.windows });
    assert.equal(replay.status, 'verified-ideal-overlaps');
    assert.equal(
      auditLockedWindowSchedule({ ...r, pairLockedTicks: [1, 1, 1, 1, 1, 1], windows: a.windows })
        .status,
      'invalid',
    );
  }
});

test('phase-I provides exact separating witness or fractional grid-gap solution', () => {
  const bad = compileContinuousLockedWindowsSimplex({
    groups: 4,
    totalTicks: 2,
    pairLockedTicks: [1, 1, 1, 0, 0, 0],
    maxPivots: 1000,
  });
  assert.equal(bad.status, 'continuous-infeasible-certified');
  if (bad.status === 'continuous-infeasible-certified') {
    assert.deepEqual(
      bad.dualWitness.map((x) => x.numerator),
      ['-1', '1', '1', '1', '-1', '-1', '-1'],
    );
    assert.deepEqual(bad.contradiction, { numerator: '1', denominator: '1' });
  }
  const target = { groups: 4, totalTicks: 2, pairLockedTicks: [0, 1, 1, 1, 1, 1] };
  const a = compileContinuousLockedWindowsSimplex({ ...target, maxPivots: 1000 });
  assert.equal(a.status, 'feasible-certified');
  if (a.status === 'feasible-certified')
    assert.equal(
      auditLockedWindowSchedule({ ...target, windows: a.windows }).status,
      'verified-ideal-overlaps',
    );
  assert.equal(
    compileContinuousLockedWindowsSimplex({ ...target, maxPivots: 1 }).status,
    'pivot-budget-exhausted',
  );
});
test('independent five-group partition census replays dual certificates and all feasible schedules', () => {
  let seed = 91;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) pairs.push([i, j]);
  const cols = new Set<string>();
  for (let label = 0; label < 5 ** 5; label++) {
    let z = label;
    const a = Array.from({ length: 5 }, () => {
      const d = z % 5;
      z = Math.floor(z / 5);
      return d;
    });
    cols.add([1, ...pairs.map(([i, j]) => (a[i] === a[j] ? 1 : 0))].join(','));
  }
  assert.equal(cols.size, 52);
  const masks = [...cols].map((s) => s.split(',').map(Number));
  for (let k = 0; k < 64; k++) {
    const D = 4,
      target = Array<number>(10).fill(0);
    if (k < 32) {
      for (let i = 0; i < D; i++) {
        const x = masks[draw(masks.length)]!;
        for (let j = 0; j < 10; j++) target[j]! += x[j + 1]!;
      }
    } else for (let j = 0; j < 10; j++) target[j] = draw(D + 1);
    const r = { groups: 5, totalTicks: D, pairLockedTicks: target, maxPivots: 10000 },
      a = compileContinuousLockedWindowsSimplex(r);
    if (k < 32) assert.equal(a.status, 'feasible-certified');
    if (a.status === 'feasible-certified')
      assert.equal(
        auditLockedWindowSchedule({ ...r, windows: a.windows }).status,
        'verified-ideal-overlaps',
      );
    else {
      assert.equal(a.status, 'continuous-infeasible-certified');
      if (a.status === 'continuous-infeasible-certified') {
        const common = a.dualWitness.reduce((s, x) => s * BigInt(x.denominator), 1n),
          y = a.dualWitness.map((x) => BigInt(x.numerator) * (common / BigInt(x.denominator)));
        assert.ok(masks.every((x) => x.reduce((s, v, i) => s + BigInt(v) * y[i]!, 0n) <= 0n));
        assert.ok([D, ...target].reduce((s, v, i) => s + BigInt(v) * y[i]!, 0n) > 0n);
      }
    }
  }
});
