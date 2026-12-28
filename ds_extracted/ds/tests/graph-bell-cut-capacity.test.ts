import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGraphBellCutCapacity,
  type GraphBellCutCapacityRequest,
} from '../src/research/graph-bell-cut-capacity.js';
import { certifyGraphCutEntanglement } from '../src/research/graph-cut-entanglement.js';
const base = {
  adjacency: ['001', '000', '100'],
  modules: ['a', 'b', 'c'],
  placement: [0, 1, 2],
  deadlineRounds: 2,
  links: [
    { left: 0, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
    { left: 1, right: 2, initialPairs: 0, pairsPerRound: 1, startupRounds: 2 },
  ],
};
test('network Bell cut rank excludes a deadline before the delayed link can supply a pair', () => {
  const r = certifyGraphBellCutCapacity(base);
  assert.equal(r.status, 'deadline-infeasible');
  assert.equal(r.minimumRoundLowerBound, 3);
  assert.equal(r.cutsChecked, 3);
  assert.equal(r.bottleneck.requiredEbits, 1);
  assert.equal(r.bottleneck.capacityAtDeadline, 0);
  const pass = certifyGraphBellCutCapacity({ ...base, deadlineRounds: 3 });
  assert.equal(pass.status, 'passes-necessary-cuts');
  const bad = certifyGraphBellCutCapacity({ ...base, links: [base.links[0]!] });
  assert.equal(bad.status, 'disconnected-infeasible');
  assert.equal(bad.minimumRoundLowerBound, null);
});
test('declared initial Bell inventory and same-module graph edges are handled without double-charging a cut', () => {
  const r = certifyGraphBellCutCapacity({
    ...base,
    links: [base.links[0]!, { ...base.links[1]!, initialPairs: 1 }],
  });
  assert.equal(r.minimumRoundLowerBound, 1);
  const local = certifyGraphBellCutCapacity({
    adjacency: ['010', '100', '000'],
    modules: ['a', 'b'],
    placement: [0, 0, 1],
    links: [],
    deadlineRounds: 0,
  });
  assert.equal(local.status, 'passes-necessary-cuts');
  assert.equal(local.minimumRoundLowerBound, 0);
});
test('60 seeded networks match independently enumerated cut-by-time necessary conditions', () => {
  let s = 821;
  const rand = (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let i = 0; i < 60; i++) {
    const m = 2 + rand(4),
      n = m + rand(3),
      g = Array.from({ length: n }, () => Array<number>(n).fill(0));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) g[a]![b] = g[b]![a] = rand(2);
    const placement = Array.from({ length: n }, (_, j) => (j < m ? j : rand(m))),
      links: Array<GraphBellCutCapacityRequest['links'][number]> = [];
    for (let a = 0; a < m; a++)
      for (let b = a + 1; b < m; b++)
        if (rand(2) === 1)
          links.push({
            left: a,
            right: b,
            initialPairs: rand(2),
            pairsPerRound: rand(3),
            startupRounds: rand(4),
          });
    const adjacency = g.map((v) => v.join('')),
      modules = Array.from({ length: m }, (_, i) => String(i)),
      deadlineRounds = rand(6);
    const actual = certifyGraphBellCutCapacity({
      adjacency,
      modules,
      placement,
      links,
      deadlineRounds,
    });
    const cuts = Array.from({ length: (1 << m) - 1 }, (_, j) => j + 1);
    const needs = cuts.map((mask) => {
      const region = Array.from({ length: n }, (_, j) => j).filter(
        (j) => ((mask >> placement[j]!) & 1) !== 0,
      );
      const rank = certifyGraphCutEntanglement({ adjacency, region }).entanglementBits;
      return {
        rank,
        cross: links.filter((l) => ((mask >> l.left) & 1) !== ((mask >> l.right) & 1)),
      };
    });
    const ok = (t: number) =>
      needs.every(
        (c) =>
          c.cross.reduce(
            (s, l) => s + l.initialPairs + l.pairsPerRound * Math.max(0, t - l.startupRounds),
            0,
          ) >= c.rank,
      );
    const earliest = Array.from({ length: 20 }, (_, j) => j).find(ok) ?? null;
    assert.equal(actual.minimumRoundLowerBound, earliest);
    assert.equal(
      actual.status,
      earliest === null
        ? 'disconnected-infeasible'
        : ok(deadlineRounds)
          ? 'passes-necessary-cuts'
          : 'deadline-infeasible',
    );
  }
});
test('duplicate link declarations and invalid placement fail closed', () => {
  assert.throws(
    () => certifyGraphBellCutCapacity({ ...base, links: [base.links[0]!, base.links[0]!] }),
    /Duplicate/,
  );
  assert.throws(() => certifyGraphBellCutCapacity({ ...base, placement: [0, 0, 3] }), /placement/);
  const relay = certifyGraphBellCutCapacity({
    ...base,
    adjacency: ['01', '10'],
    placement: [0, 2],
  });
  assert.equal(relay.minimumRoundLowerBound, 3);
});
