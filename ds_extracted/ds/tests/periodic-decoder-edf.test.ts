import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyPeriodicDecoderEdf,
  searchExactPeriodicDecoderCycle,
  verifyPeriodicDecoderCycle,
  type PeriodicDecoderRequest,
} from '../src/research/periodic-decoder-edf.js';
const base: PeriodicDecoderRequest = {
  contextId: 'decoder',
  tickUnit: 'tick',
  maxJobs: 1000,
  maxHyperperiodTicks: 1000,
  contexts: [
    { id: 'a', periodTicks: 4, phaseTicks: 0, serviceTicks: 1, deadlineTicks: 3 },
    { id: 'b', periodTicks: 6, phaseTicks: 1, serviceTicks: 1, deadlineTicks: 4 },
  ],
};
test('closed cycle gives a repeatable schedule and independent replay rejects tampered timing', () => {
  const r = certifyPeriodicDecoderEdf(base);
  assert.equal(r.status, 'repeatable-cycle');
  assert.equal(r.hyperperiod, 12);
  assert.equal(r.records.length, 5);
  assert.ok(verifyPeriodicDecoderCycle(base, r.records));
  assert.equal(verifyPeriodicDecoderCycle(base, r.records.slice(1)), false);
  assert.equal(
    verifyPeriodicDecoderCycle(
      base,
      r.records.map((v, i) => (i === 0 ? { ...v, start: -1 } : v)),
    ),
    false,
  );
  assert.equal(
    verifyPeriodicDecoderCycle(
      base,
      r.records.map((v, i) => (i === 0 ? { ...v, end: v.end + 1 } : v)),
    ),
    false,
  );
});
test('nonpreemptive EDF miss is not global infeasibility; voluntary idle alternative is feasible', () => {
  const r = {
    ...base,
    contexts: [
      { id: 'a', periodTicks: 10, phaseTicks: 0, serviceTicks: 5, deadlineTicks: 10 },
      { id: 'b', periodTicks: 10, phaseTicks: 1, serviceTicks: 1, deadlineTicks: 2 },
    ],
  };
  const bad = certifyPeriodicDecoderEdf(r);
  assert.equal(bad.status, 'edf-deadline-missed');
  assert.ok(
    verifyPeriodicDecoderCycle(r, [
      { contextId: 'b', sequence: 0, release: 1, deadline: 3, start: 1, end: 2 },
      { contextId: 'a', sequence: 0, release: 0, deadline: 10, start: 2, end: 7 },
    ]),
  );
});
test('valid finite job ending after boundary is not a periodic certificate; exact budget exhaustion distinct', () => {
  const r = {
    ...base,
    contexts: [{ id: 'late', periodTicks: 5, phaseTicks: 4, serviceTicks: 2, deadlineTicks: 5 }],
  };
  assert.equal(certifyPeriodicDecoderEdf(r).status, 'unclosed-cycle');
  assert.equal(
    certifyPeriodicDecoderEdf({ ...base, maxHyperperiodTicks: 11 }).status,
    'budget-exhausted',
  );
  assert.equal(certifyPeriodicDecoderEdf({ ...base, maxJobs: 4 }).status, 'budget-exhausted');
  assert.throws(
    () =>
      certifyPeriodicDecoderEdf({ ...base, contexts: [{ ...base.contexts[0]!, phaseTicks: 4 }] }),
    /Invalid/,
  );
});
test('64 independent integer-time scheduler traces reproduce the policy decision and first failing job', () => {
  let seed = 37;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const contexts = Array.from({ length: 2 + draw(3) }, (_, i) => {
      const p = 2 + draw(4);
      return {
        id: String(i),
        periodTicks: p,
        phaseTicks: draw(p),
        serviceTicks: 1 + draw(p),
        deadlineTicks: 1 + draw(p),
      };
    });
    const r = { ...base, contexts };
    let H = 1;
    while (contexts.some((c) => H % c.periodTicks !== 0)) H++;
    const jobs = contexts.flatMap((c) =>
      Array.from({ length: H / c.periodTicks }, (_, seq) => ({
        id: c.id,
        seq,
        release: c.phaseTicks + seq * c.periodTicks,
        deadline: c.phaseTicks + seq * c.periodTicks + c.deadlineTicks,
        service: c.serviceTicks,
      })),
    );
    let status = 'repeatable-cycle',
      t = 0;
    const reference: Array<{
      contextId: string;
      sequence: number;
      release: number;
      deadline: number;
      start: number;
      end: number;
    }> = [];
    while (jobs.length) {
      const ready = jobs
        .filter((j) => j.release <= t)
        .sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id) || a.seq - b.seq);
      if (!ready.length) {
        t++;
        continue;
      }
      const j = ready[0]!;
      jobs.splice(jobs.indexOf(j), 1);
      const end = t + j.service;
      reference.push({
        contextId: j.id,
        sequence: j.seq,
        release: j.release,
        deadline: j.deadline,
        start: t,
        end,
      });
      if (end > j.deadline) {
        status = 'edf-deadline-missed';
        break;
      }
      if (end > H) {
        status = 'unclosed-cycle';
        break;
      }
      t = end;
    }
    const actual = certifyPeriodicDecoderEdf(r);
    assert.equal(actual.status, status);
    assert.deepEqual(actual.records, reference);
  }
});

test('bounded exact closed-cycle search rescues the nonpreemptive EDF negative control', () => {
  const r = {
    ...base,
    contexts: [
      { id: 'a', periodTicks: 10, phaseTicks: 0, serviceTicks: 5, deadlineTicks: 10 },
      { id: 'b', periodTicks: 10, phaseTicks: 1, serviceTicks: 1, deadlineTicks: 2 },
    ],
  };
  const x = searchExactPeriodicDecoderCycle(r, 100);
  assert.equal(x.status, 'feasible');
  assert.ok(verifyPeriodicDecoderCycle(r, x.records));
  assert.equal(x.records[0]!.contextId, 'b');
  assert.equal(x.records[0]!.start, 1);
  assert.equal(searchExactPeriodicDecoderCycle(r, 0).status, 'budget-exhausted');
  const late = {
    ...base,
    contexts: [{ id: 'late', periodTicks: 5, phaseTicks: 4, serviceTicks: 2, deadlineTicks: 5 }],
  };
  assert.equal(searchExactPeriodicDecoderCycle(late, 100).status, 'infeasible-closed-cycle');
});
test('32 independent complete permutation searches reproduce bounded closed-cycle feasibility', () => {
  let seed = 97;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let q = 0; q < 32; q++) {
    const contexts = Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      periodTicks: 6,
      phaseTicks: draw(4),
      serviceTicks: 1 + draw(3),
      deadlineTicks: 1 + draw(6),
    }));
    const r = { ...base, contexts };
    const permutations = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    const expected = permutations.some((arr) => {
      let t = 0;
      for (const i of arr) {
        const c = contexts[i]!;
        t = Math.max(t, c.phaseTicks) + c.serviceTicks;
        if (t > Math.min(6, c.phaseTicks + c.deadlineTicks)) return false;
      }
      return true;
    });
    const result = searchExactPeriodicDecoderCycle(r, 100);
    assert.equal(result.status, expected ? 'feasible' : 'infeasible-closed-cycle');
    if (expected) assert.ok(verifyPeriodicDecoderCycle(r, result.records));
  }
});
