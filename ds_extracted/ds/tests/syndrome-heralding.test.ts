import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  planSequentialHeralding,
  planSyndromeHeraldingRound,
  sequentialHeraldingCdf,
} from '../src/research/syndrome-heralding.js';
import { planSyndromeExtraction } from '../src/research/syndrome-partition.js';
import type { SyndromeCheck } from '../src/research/syndrome-partition.js';

describe('Sequential-v1 heralding model', () => {
  it('reproduces single-link and two-layer small closed forms', () => {
    assert.equal(sequentialHeraldingCdf(1, 0, 0), 1);
    assert.equal(sequentialHeraldingCdf(2, 0.5, 3), 0.875);
    assert.equal(sequentialHeraldingCdf(3, 0.5, 2), 0.25);
    assert.equal(sequentialHeraldingCdf(3, 0.5, 3), 0.5);
    assert.equal(sequentialHeraldingCdf(4, 0.5, 2), 0.1875);
    assert.equal(sequentialHeraldingCdf(4, 0.5, 3), 0.46875);
  });

  it('matches an independent finite-state binomial process for small weights', () => {
    // State (layer, completed links) with 2 = absorbed completion; this
    // propagates one slot at a time rather than using the convolution.
    for (const weight of [3, 4, 5, 6]) {
      const m = Math.floor(weight / 2);
      const required = weight % 2 === 0 ? m - 1 : m;
      for (const p of [0.2, 0.5, 0.8]) {
        let states = new Map<string, number>([['0:0', 1]]);
        for (let k = 1; k <= 8; k++) {
          const next = new Map<string, number>();
          for (const [key, mass] of states) {
            const [layer, successes] = key.split(':').map(Number) as [number, number];
            if (layer === 2) {
              next.set(key, (next.get(key) ?? 0) + mass);
              continue;
            }
            const remaining = m - successes;
            // Enumerate outcomes of all remaining independent links.
            for (let bits = 0; bits < 2 ** remaining; bits++) {
              let gained = 0;
              for (let i = 0; i < remaining; i++) gained += (bits >> i) & 1;
              const n = successes + gained;
              const destination =
                layer === 0 && n === m
                  ? '1:0'
                  : layer === 1 && n >= required
                    ? '2:0'
                    : `${layer}:${n}`;
              const probability = p ** gained * (1 - p) ** (remaining - gained);
              next.set(destination, (next.get(destination) ?? 0) + mass * probability);
            }
          }
          states = next;
          assert.ok(
            Math.abs(sequentialHeraldingCdf(weight, p, k) - (states.get('2:0') ?? 0)) < 1e-12,
          );
        }
      }
    }
  });

  it('is monotone over a bounded synthetic range with rare successful trials', () => {
    for (const weight of [2, 3, 4, 5, 6, 9]) {
      for (const p of [0, 1e-12, 0.01, 0.1, 0.5, 0.99, 1]) {
        let prev = 0;
        for (let k = 0; k <= 80; k++) {
          const current = sequentialHeraldingCdf(weight, p, k);
          assert.ok(current >= prev - 1e-14 && current >= 0 && current <= 1);
          prev = current;
        }
      }
    }
    assert.ok(sequentialHeraldingCdf(2, 1e-20, 1) > 0);
  });

  it('finds the minimum cutoff including the measurement buffer', () => {
    const r = planSequentialHeralding({
      weight: 2,
      trialSuccessProbability: 0.1,
      bufferSlots: 3,
      maxTotalSlots: 100,
      targetSuccess: 0.9,
    });
    assert.equal(r.trialSlots, 22);
    assert.equal(r.totalSlots, 25);
    assert.ok(r.modeledSuccessAtCutoff >= 0.9);
    assert.ok(sequentialHeraldingCdf(2, 0.1, 21) < 0.9);
    assert.equal(
      planSequentialHeralding({
        weight: 2,
        trialSuccessProbability: 0.1,
        bufferSlots: 3,
        maxTotalSlots: 24,
        targetSuccess: 0.9,
      }).eligible,
      false,
    );
  });

  it('brackets a small cutoff without evaluating the full large budget', () => {
    const r = planSequentialHeralding({
      weight: 4,
      trialSuccessProbability: 0.1,
      bufferSlots: 3,
      maxTotalSlots: 100000,
      targetSuccess: 0.9,
    });
    assert.equal(r.trialSlots, 35);
    assert.equal(r.totalSlots, 38);
    assert.ok(r.largestCdfProbeSlots <= 64);
    assert.ok(r.cdfEvaluations <= 14);
    for (const weight of [1, 2, 3, 4, 5]) {
      for (const p of [0, 0.1, 0.5, 1]) {
        for (const targetSuccess of [0.05, 0.5, 0.95]) {
          const expected =
            Array.from({ length: 15 }, (_, k) => k).find(
              (k) => sequentialHeraldingCdf(weight, p, k) >= targetSuccess,
            ) ?? null;
          const actual = planSequentialHeralding({
            weight,
            trialSuccessProbability: p,
            bufferSlots: 1,
            maxTotalSlots: 15,
            targetSuccess,
          });
          assert.equal(actual.trialSlots, expected);
        }
      }
    }
  });

  it('never rounds finite stochastic preparation into certain success', () => {
    const base = { weight: 2, bufferSlots: 1, maxTotalSlots: 1000, targetSuccess: 1 };
    assert.equal(
      planSequentialHeralding({ ...base, trialSuccessProbability: 0.99 }).eligible,
      false,
    );
    assert.equal(planSequentialHeralding({ ...base, trialSuccessProbability: 1 }).trialSlots, 1);
    assert.equal(planSequentialHeralding({ ...base, trialSuccessProbability: 0 }).eligible, false);
    assert.equal(
      planSequentialHeralding({ ...base, trialSuccessProbability: 1, bufferSlots: 1001 }).reason,
      'buffer-budget',
    );
    assert.throws(() => sequentialHeraldingCdf(2.5, 0.2, 10));
    assert.throws(() => sequentialHeraldingCdf(2, 1.2, 10));
    assert.throws(() => sequentialHeraldingCdf(2, 0.2, 100001));
  });

  it('uses parallel disjoint check maxima, sums phase groups, and rejects insufficient budget', () => {
    const checks: SyndromeCheck[] = [
      { id: 'a', phase: 'X', modules: [0, 1] },
      { id: 'b', phase: 'X', modules: [2, 3, 4] },
      { id: 'c', phase: 'Z', modules: [0, 2] },
    ];
    const groups = planSyndromeExtraction(5, checks).phases.flatMap((p) => p.groups);
    const profiles = [
      { checkId: 'a', trialSuccessProbability: 0.5, bufferSlots: 1 },
      { checkId: 'b', trialSuccessProbability: 0.5, bufferSlots: 1 },
      { checkId: 'c', trialSuccessProbability: 1, bufferSlots: 2 },
    ];
    const r = planSyndromeHeraldingRound(5, checks, groups, profiles, 0.75, 9);
    assert.equal(r.eligible, true);
    assert.deepEqual(
      r.groups.map((g) => g.totalSlots),
      [6, 3],
    );
    assert.equal(r.totalSlots, 9);
    assert.equal(r.modeledAllChecksLowerBound, 0.78125);
    const short = planSyndromeHeraldingRound(5, checks, groups, profiles, 0.75, 8);
    assert.equal(short.eligible, false);
    assert.ok(short.reasons.includes('round-slot-budget'));
    assert.throws(() =>
      planSyndromeHeraldingRound(5, checks, groups, profiles.slice(0, 2), 0.75, 9),
    );
    assert.throws(() =>
      planSyndromeHeraldingRound(5, checks, groups, [...profiles, profiles[0]!], 0.75, 9),
    );
  });
});
