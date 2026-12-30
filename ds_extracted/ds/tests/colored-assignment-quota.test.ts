import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeColoredAssignmentQuotas,
  type ColoredAssignmentQuotaRequest,
} from '../src/research/colored-assignment-quota.js';
const edge = (welfare: number, color: string) => ({ welfare, color, quotaUnits: 1 });
const r: ColoredAssignmentQuotaRequest = {
  tasks: ['a', 'b'],
  agents: ['0', '1'],
  quotas: [{ color: 'reserved', minimumUnits: 1 }],
  edges: [
    [edge(10, 'fast'), edge(1, 'reserved')],
    [edge(1, 'reserved'), edge(10, 'fast')],
  ].map((row) => row.map((e) => (e.color === 'fast' ? { ...e, color: null, quotaUnits: 0 } : e))),
  objective: 'strict-quotas',
  maxStates: 1000,
  maxTransitions: 1000,
};
test('strict quota exactly enforces the declared reservation class and quantifies additive welfare cost', () => {
  const e = optimizeColoredAssignmentQuotas(r);
  assert.equal(e.status, 'optimal-strict-quota');
  assert.equal(e.assignment?.welfareNumerator, (2n << 1074n).toString());
  assert.deepEqual(e.assignment?.pairs, [
    { task: 'a', agent: '1' },
    { task: 'b', agent: '0' },
  ]);
  const impossible = optimizeColoredAssignmentQuotas({
    ...r,
    quotas: [{ color: 'reserved', minimumUnits: 3 }],
  });
  assert.equal(impossible.status, 'strict-quota-infeasible');
  assert.equal(impossible.relaxedWitness?.totalDeficitUnits, 1);
  assert.equal(optimizeColoredAssignmentQuotas({ ...r, maxStates: 1 }).status, 'budget-exhausted');
});
test('32 seeded exact quota/welfare DPs match independent exhaustive hard-injection enumeration', () => {
  let seed = 199;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const edges = Array.from({ length: 3 }, () =>
      Array.from({ length: 4 }, () =>
        draw(5) === 0 ? null : edge(draw(15) - 5, draw(2) === 0 ? 'a' : 'b'),
      ),
    );
    const quotas = [
      { color: 'a', minimumUnits: draw(4) },
      { color: 'b', minimumUnits: draw(4) },
    ];
    let best: { deficit: number; welfare: number } | null = null;
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++)
        for (let c = 0; c < 4; c++) {
          if (new Set([a, b, c]).size !== 3) continue;
          const selected = [edges[0]![a], edges[1]![b], edges[2]![c]];
          if (selected.some((x) => x === null)) continue;
          const deficit = quotas.reduce(
            (s, q) =>
              s + Math.max(0, q.minimumUnits - selected.filter((e) => e?.color === q.color).length),
            0,
          );
          const welfare = selected.reduce((s, e) => s + e!.welfare, 0);
          if (
            best === null ||
            deficit < best.deficit ||
            (deficit === best.deficit && welfare > best.welfare)
          )
            best = { deficit, welfare };
        }
    const e = optimizeColoredAssignmentQuotas({
      tasks: ['0', '1', '2'],
      agents: ['0', '1', '2', '3'],
      edges,
      quotas,
      objective: 'minimum-total-deficit',
      maxStates: 10000,
      maxTransitions: 10000,
    });
    if (best === null) {
      assert.equal(e.status, 'hard-injection-infeasible');
      continue;
    }
    assert.equal(e.assignment?.totalDeficitUnits, best.deficit);
    assert.equal(e.assignment?.welfareNumerator, (BigInt(best.welfare) << 1074n).toString());
  }
});
test('sparse edge cells cannot silently become ineligible or uncolored', () => {
  const edges = r.edges.map((row) => [...row]);
  Reflect.deleteProperty(edges[0]!, 0);
  assert.throws(() => optimizeColoredAssignmentQuotas({ ...r, edges }), /Missing explicit/);
});
