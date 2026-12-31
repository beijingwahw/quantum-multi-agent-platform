import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyNonpreemptiveSporadicDecoderEdf } from '../src/research/nonpreemptive-sporadic-edf.js';
const c = (id: string, t: number, s: number, d: number) => ({
  id,
  minimumInterarrivalTicks: t,
  serviceTicks: s,
  relativeDeadlineTicks: d,
});
const run = (contexts: Array<ReturnType<typeof c>>, maxHorizonTicks = 100) =>
  certifyNonpreemptiveSporadicDecoderEdf({
    contexts,
    maxHorizonTicks,
    maxCriticalEvents: 1000,
    maxWork: 10000,
  });
test('preemptive feasible sporadic demand does not imply nonpreemptive admission; concrete blocking bound is separate', () => {
  const unsafe = run([c('urgent', 5, 1, 2), c('long', 10, 4, 10)]);
  assert.equal(unsafe.preemptive.status, 'certified-all-sporadic-arrivals');
  assert.equal(unsafe.status, 'blocking-bound-not-certified');
  assert.deepEqual(unsafe.witness, {
    intervalTicks: '2',
    demandTicks: '1',
    blockingTicks: '4',
    blockingContextId: 'long',
  });
  assert.equal(
    run([c('urgent', 5, 1, 3), c('short', 10, 1, 10)]).status,
    'sufficient-nonpreemptive-admission',
  );
  assert.equal(
    run([c('a', 5, 3, 3), c('b', 5, 3, 3)]).status,
    'preemptive-prerequisite-not-certified',
  );
});
test('implicit deadlines still require unlike-period blocking checks; budget exhaustion is not a certificate', () => {
  assert.equal(run([c('a', 3, 1, 3), c('b', 20, 2, 20)], 1).status, 'blocking-budget-exhausted');
  assert.equal(
    run([c('a', 4, 2, 4), c('b', 4, 2, 4)], 1).status,
    'sufficient-nonpreemptive-admission',
  );
});
test('admitted small sporadic task families survive independent exhaustive finite integer release traces', () => {
  const sets = [
    [c('a', 3, 1, 2), c('b', 4, 1, 3)],
    [c('a', 4, 1, 2), c('b', 5, 1, 4)],
    [c('a', 5, 2, 3), c('b', 7, 1, 5)],
  ];
  for (const contexts of sets) {
    assert.equal(run(contexts).status, 'sufficient-nonpreemptive-admission');
    const patterns = (gap: number) => {
      const out: number[][] = [];
      for (let mask = 0; mask < 1 << 8; mask++) {
        const arrivals = Array.from({ length: 8 }, (_, i) => i).filter((i) => mask & (1 << i));
        if (arrivals.every((x, i) => i === 0 || x - arrivals[i - 1]! >= gap)) out.push(arrivals);
      }
      return out;
    };
    for (const first of patterns(contexts[0]!.minimumInterarrivalTicks))
      for (const second of patterns(contexts[1]!.minimumInterarrivalTicks)) {
        const jobs = [first, second]
          .flatMap((arrivals, i) =>
            arrivals.map((t) => ({
              release: t,
              deadline: t + contexts[i]!.relativeDeadlineTicks,
              cost: contexts[i]!.serviceTicks,
            })),
          )
          .sort((a, b) => a.release - b.release);
        let time = 0;
        while (jobs.length > 0) {
          const ready = jobs
            .filter((j) => j.release <= time)
            .sort((a, b) => a.deadline - b.deadline);
          if (ready.length === 0) {
            time = jobs[0]!.release;
            continue;
          }
          const next = ready[0]!;
          time += next.cost;
          assert.ok(time <= next.deadline);
          jobs.splice(jobs.indexOf(next), 1);
        }
      }
  }
});
