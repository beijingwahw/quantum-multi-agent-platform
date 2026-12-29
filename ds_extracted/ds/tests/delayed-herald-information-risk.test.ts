import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateDelayedHeraldInformationRisk as risk,
  type DelayedHeraldInformationRiskRequest,
} from '../src/research/delayed-herald-information-risk.js';
const context = {
  contextId: 'ctx',
  features: [
    { id: 'syndrome', kind: 'causal' },
    { id: 'herald', kind: 'causal' },
    { id: 'loss-time', kind: 'oracle-only' },
  ] as const,
  logicalOrder: ['L'],
  cutoffTicks: [0, 2, 5, 10],
  maximumConditionalAverageRisk: { numerator: 1, denominator: 10 },
  maxRationalBits: 512,
  maxWork: 100000,
};
const scenario = (i: number, logicalWord: string, heraldTick: number | null, lossTime: string) => ({
  id: 's' + i,
  logicalWord,
  probability: { numerator: 1, denominator: 2 },
  observations: [
    { featureId: 'syndrome', value: 'same', availableTick: 0 },
    { featureId: 'herald', value: heraldTick === null ? null : 'loss', availableTick: heraldTick },
    { featureId: 'loss-time', value: lossTime, availableTick: null },
  ],
});
test('same-cutoff exact loss-timing oracle is distinct from physically available delayed-herald reports', () => {
  const r = risk({
    ...context,
    scenarios: [scenario(0, '0', 5, 'early'), scenario(1, '1', 5, 'late')],
  });
  for (const x of r.causal) {
    assert.deepEqual(x.averageBayesRisk, { numerator: '1', denominator: '2' });
    assert.deepEqual(x.sameCutoffOracleAverageBayesRisk, { numerator: '0', denominator: '1' });
  }
  assert.equal(r.earliestEvaluatedCausalCutoffMeetingRisk, null);
  assert.equal(r.oracleRiskTargetMet, true);
});
test('missing on-time herald is information, but a future report cannot be used ahead of arrival', () => {
  const r = risk({
    ...context,
    scenarios: [scenario(0, '0', 2, 'early'), scenario(1, '1', 5, 'late')],
  });
  assert.deepEqual(
    r.causal.map((x) => x.averageBayesRisk.numerator),
    ['1', '0', '0', '0'],
  );
  assert.equal(r.earliestEvaluatedCausalCutoffMeetingRisk, 2);
  const noReport = risk({
    ...context,
    scenarios: [scenario(0, '0', 2, 'early'), scenario(1, '1', null, 'late')],
  });
  assert.equal(noReport.earliestEvaluatedCausalCutoffMeetingRisk, 2);
});
test('48 independent finite integer mass partitions verify causal and oracle risk at every cutoff', () => {
  let seed = 716;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  for (let c = 0; c < 48; c++) {
    const count = 2 + rng(10),
      weights = Array.from({ length: count }, () => 1 + rng(10)),
      total = weights.reduce((a, b) => a + b, 0);
    const scenarios = weights.map((n, i) => ({
      ...scenario(i, String(rng(2)), rng(2) === 1 ? 2 + rng(5) : null, String(rng(3))),
      probability: { numerator: n, denominator: total },
    }));
    const o: DelayedHeraldInformationRiskRequest = { ...context, scenarios };
    const r = risk(o);
    for (const row of r.causal) {
      for (const oracle of [false, true]) {
        const classes = new Map<string, [number, number]>();
        for (const s of scenarios) {
          const h = s.observations[1]!,
            key = JSON.stringify([
              h.availableTick !== null && h.availableTick <= row.cutoffTick
                ? h.availableTick
                : null,
              oracle ? s.observations[2]!.value : null,
            ]);
          const p = classes.get(key) ?? [0, 0];
          p[Number(s.logicalWord) as 0 | 1] += s.probability.numerator;
          classes.set(key, p);
        }
        const err = [...classes.values()].reduce((sum, p) => sum + Math.min(...p), 0);
        const actual = oracle ? row.sameCutoffOracleAverageBayesRisk : row.averageBayesRisk;
        assert.equal(
          BigInt(actual.numerator) * BigInt(total),
          BigInt(err) * BigInt(actual.denominator),
          'case ' + c,
        );
      }
    }
  }
});
test('rejects oracle timing leakage, incomplete joint population and arithmetic/work caps', () => {
  const s = [scenario(0, '0', 2, 'early'), scenario(1, '1', 5, 'late')];
  assert.throws(
    () =>
      risk({
        ...context,
        scenarios: [
          {
            ...s[0]!,
            observations: s[0]!.observations.map((o) =>
              o.featureId === 'loss-time' ? { ...o, availableTick: 0 } : o,
            ),
          },
          s[1]!,
        ],
      }),
    /oracle-only/,
  );
  assert.throws(() => risk({ ...context, scenarios: [s[0]!] }), /sum to one/);
  assert.throws(() => risk({ ...context, scenarios: s, maxWork: 1 }), /bounded/);
  assert.throws(() => risk({ ...context, scenarios: s, cutoffTicks: [2, 0] }), /bounded/);
});
