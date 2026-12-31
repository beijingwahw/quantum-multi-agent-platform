import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifySporadicDecoderEdf } from '../src/research/sporadic-decoder-edf.js';
const c = (id: string, t: number, s: number, d: number) => ({
  id,
  minimumInterarrivalTicks: t,
  serviceTicks: s,
  relativeDeadlineTicks: d,
});
const run = (contexts: Array<ReturnType<typeof c>>, maxHorizonTicks = 100000) =>
  certifySporadicDecoderEdf({
    contexts,
    maxHorizonTicks,
    maxCriticalEvents: 100000,
    maxWork: 1000000,
  });
test('utilization alone cannot admit constrained sporadic deadlines; exact critical demand returns concrete witness', () => {
  const infeasible = run([c('a', 10, 3, 4), c('b', 10, 3, 4)]);
  assert.equal(infeasible.status, 'infeasible-demand');
  assert.deepEqual(infeasible.witness?.intervalTicks, '4');
  assert.deepEqual(infeasible.witness?.demandTicks, '6');
  assert.equal(run([c('a', 10, 5, 5), c('b', 10, 6, 8)]).status, 'infeasible-utilization');
  assert.equal(run([c('a', 10, 3, 4), c('b', 10, 3, 8)]).status, 'certified-all-sporadic-arrivals');
});
test('saturated implicit-deadline loads avoid hyperperiod expansion, constrained saturated loads check exact repeat or return exhausted', () => {
  assert.equal(
    run([c('a', 6, 3, 6), c('b', 10, 5, 10)], 1).status,
    'certified-all-sporadic-arrivals',
  );
  assert.equal(
    run([c('a', 4, 2, 2), c('b', 4, 2, 4)], 4).status,
    'certified-all-sporadic-arrivals',
  );
  assert.equal(run([c('a', 4, 2, 2), c('b', 4, 2, 4)], 3).status, 'budget-exhausted');
});
test('exact finite bound matches independent exhaustive demand census over 128 seeded task sets', () => {
  let seed = 741;
  const random = (m: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % m;
  };
  for (let trial = 0; trial < 128; trial++) {
    const contexts = Array.from({ length: 3 }, (_, i) => {
      const t = 2 + random(6),
        d = 1 + random(t),
        s = 1 + random(t);
      return c(String(i), t, s, d);
    });
    const result = run(contexts);
    let failure = false;
    for (let t = 1; t <= 420; t++) {
      const demand = contexts.reduce(
        (a, c) =>
          a +
          Math.max(0, 1 + Math.floor((t - c.relativeDeadlineTicks) / c.minimumInterarrivalTicks)) *
            c.serviceTicks,
        0,
      );
      if (demand > t) {
        failure = true;
        break;
      }
    }
    assert.equal(
      result.status === 'certified-all-sporadic-arrivals',
      !failure,
      JSON.stringify(contexts),
    );
  }
});
