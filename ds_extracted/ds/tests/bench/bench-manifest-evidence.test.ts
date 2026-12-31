import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBenchmark, checkRun } from '../../src/bench/runner.js';
import { renderJson, renderMarkdown, summarize } from '../../src/bench/report.js';
import { greedyOpponent, hungarianOpponent } from '../../src/bench/opponents.js';
import type { BenchInstanceSpec } from '../../src/bench/generator.js';
const specs: BenchInstanceSpec[] = [
  { track: 'linear', m: 2, n: 3, seed: 100 },
  { track: 'linear', m: 2, n: 3, seed: 200 },
];
test('inventing a coherent but undeclared instance cannot replace a lost matrix cell', () => {
  const run = runBenchmark(specs, [greedyOpponent, hungarianOpponent]);
  const victim = run.rows[0]!;
  const forged = {
    ...run,
    rows: [{ ...victim, seed: 999, instanceId: 'linear-m2n3-s999' }, ...run.rows.slice(1)],
  };
  assert.ok(checkRun(forged).length > 0);
  assert.throws(() => renderJson(forged), /illegal run/);
});
test('a solver cannot change the independent scoring model or contaminate the next solver', () => {
  const clean = runBenchmark(specs, [hungarianOpponent]);
  const mutated = runBenchmark(specs, [
    {
      id: 'mutating',
      kind: 'classical',
      solve: (p) => {
        p.weights[0]![0] = 1000;
        return { assignment: [0, 0], ms: 0 };
      },
    },
    hungarianOpponent,
  ]);
  assert.equal(mutated.rows[0]!.status, 'invalid');
  assert.equal(mutated.rows[0]!.welfare, null);
  assert.deepEqual(
    mutated.rows.filter((r) => r.solver === 'hungarian').map((r) => r.welfare),
    clean.rows.map((r) => r.welfare),
  );
  assert.deepEqual(checkRun(mutated), []);
});
test('failure and skipped cells survive JSON roundtrip without fabricated mean gaps', () => {
  const run = runBenchmark(specs, [
    {
      id: 'broken',
      kind: 'quantum',
      solve: () => {
        throw Error('fixture');
      },
    },
    { ...greedyOpponent, maxQubits: 1 },
    hungarianOpponent,
  ]);
  assert.equal(run.rows.length, 6);
  assert.equal(run.rows[0]!.status, 'solver-error');
  assert.equal(run.rows[2]!.status, 'skipped');
  const roundTrip = JSON.parse(renderJson(run)) as typeof run;
  assert.deepEqual(checkRun(roundTrip), []);
  assert.equal(renderMarkdown(roundTrip), renderMarkdown(run));
  assert.equal(summarize(run).find((x) => x.solver === 'broken')!.meanGap, null);
  const forged = {
    ...run,
    rows: run.rows.map((r) => (r.status === 'ok' ? { ...r, hit: !r.hit } : r)),
  };
  assert.ok(checkRun(forged).length > 0);
});
