import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  replayOnlineBellDispatch,
  generateOnlineBellTape,
  compareOnlineBellPolicies,
  type OnlineBellModel,
  type OnlineBellOperation,
  type BellGenerationTapeEntry,
} from '../src/research/online-entanglement-dispatch.js';
const op = (
  id: string,
  durationTicks: number,
  predecessors: readonly string[] = [],
  bell?: OnlineBellOperation['bell'],
  nominalStartTicks = 0,
): OnlineBellOperation => ({
  id,
  durationTicks,
  predecessors,
  resources: [id],
  nominalStartTicks,
  ...(bell === undefined ? {} : { bell }),
});
const model = (
  operations: readonly OnlineBellOperation[],
  links: readonly string[] = ['l'],
  expiryTicks = 10,
): OnlineBellModel => ({
  operations,
  links,
  expiryTicks,
  meanGenerationTicks: 2,
  lookaheadTicks: 10,
  maxCandidates: 9,
});
const tape = (
  operationId: string,
  linkId: string,
  ...generationDurations: number[]
): BellGenerationTapeEntry => ({ operationId, linkId, generationDurations });
test('strict expiry at the readiness boundary and release after the consuming packet ends', () => {
  const m = model(
    [
      op('prepare', 3),
      op('remote', 1, ['prepare'], { permittedLinkSets: [['l']], releaseAfterOperation: 'finish' }),
      op('finish', 2, ['remote']),
    ],
    ['l'],
    2,
  );
  const r = replayOnlineBellDispatch(m, [tape('remote', 'l', 1, 1)], 'fcfs');
  assert.equal(r.status, 'complete');
  assert.equal(r.makespanTicks, 7);
  assert.equal(r.expiredPairs, 1);
  assert.deepEqual(r.consumedPairAgeTicks, [0]);
  assert.deepEqual(
    r.events.filter((e) => e.linkId).map((e) => [e.kind, e.tick, e.cycle]),
    [
      ['generation-start', 0, 0],
      ['herald', 1, 0],
      ['expire', 3, 0],
      ['generation-start', 3, 1],
      ['herald', 4, 1],
      ['consume', 4, 1],
      ['release', 7, 1],
    ],
  );
});
test('distinct links must form a permitted complete reservation and simultaneous live pair set', () => {
  const m = model(
    [
      op('double', 2, [], { permittedLinkSets: [['l1', 'l2']] }),
      op('single', 1, [], { permittedLinkSets: [['l3']] }),
    ],
    ['l3', 'l2', 'l1'],
  );
  const r = replayOnlineBellDispatch(
    m,
    [tape('double', 'l1', 1), tape('double', 'l2', 4), tape('single', 'l3', 2)],
    'fcfs',
  );
  assert.equal(r.status, 'complete');
  assert.equal(r.makespanTicks, 6);
  assert.deepEqual(
    r.decisions.map((d) => [d.linkId, d.selectedOperationId]),
    [
      ['l1', 'double'],
      ['l2', 'double'],
      ['l3', 'single'],
    ],
  );
  const pair = r.events.filter((e) => e.kind === 'consume' && e.operationId === 'double');
  assert.deepEqual(
    pair.map((e) => [e.linkId, e.tick, e.ageTicks]),
    [
      ['l1', 4, 3],
      ['l2', 4, 0],
    ],
  );
});
test('paired tape draws keyed by demand and link do not reveal future outcomes to dispatch', () => {
  const m = model([
    op('a', 1, [], { permittedLinkSets: [['l']] }),
    op('b', 1, [], { permittedLinkSets: [['l']] }, 1),
    op('tail', 10, ['b']),
  ]);
  const t = [tape('a', 'l', 3), tape('b', 'l', 2)];
  const fcfs = replayOnlineBellDispatch(m, t, 'fcfs'),
    priority = replayOnlineBellDispatch(m, t, 'critical-minus-holding');
  assert.equal(fcfs.modelDigest, priority.modelDigest);
  assert.equal(fcfs.tapeDigest, priority.tapeDigest);
  assert.equal(fcfs.makespanTicks, 17);
  assert.equal(priority.makespanTicks, 13);
  const changed = replayOnlineBellDispatch(
    m,
    [tape('a', 'l', 30), tape('b', 'l', 20)],
    'critical-minus-holding',
  );
  assert.deepEqual(changed.decisions[0], priority.decisions[0]);
  assert.notEqual(changed.tapeDigest, priority.tapeDigest);
  const permuted = replayOnlineBellDispatch(
    { ...m, operations: [...m.operations].reverse() },
    [...t].reverse(),
    'fcfs',
  );
  assert.deepEqual(permuted, fcfs);
});
test('failure or exhausted budgets never produce a completion-time claim', () => {
  const m = model([
    op('a', 1, [], { permittedLinkSets: [['l']], releaseAfterOperation: 'b' }),
    op('b', 1, ['a'], { permittedLinkSets: [['l']] }),
  ]);
  const t = [tape('a', 'l', 1), tape('b', 'l', 1)];
  const dead = replayOnlineBellDispatch(m, t, 'fcfs');
  assert.equal(dead.status, 'deadlock');
  assert.equal(dead.makespanTicks, null);
  assert.equal(dead.completedOperations, 1);
  assert.equal(replayOnlineBellDispatch(m, [], 'fcfs').status, 'tape-exhausted');
  assert.equal(replayOnlineBellDispatch(m, t, 'fcfs', 1).status, 'budget-exhausted');
  const limited = replayOnlineBellDispatch(m, t, 'fcfs', 100, 1);
  assert.equal(limited.status, 'budget-exhausted');
  assert.equal(limited.chargedWorkUnits, 0);
  assert.equal(limited.makespanTicks, null);
  assert.throws(
    () => replayOnlineBellDispatch(model([op('x', 1, ['y']), op('y', 1, ['x'])]), [], 'fcfs'),
    /Cyclic/,
  );
  assert.throws(
    () =>
      replayOnlineBellDispatch(
        model([
          op('x', 1, [], { permittedLinkSets: [['l']], releaseAfterOperation: 'y' }),
          op('y', 1),
        ]),
        [],
        'fcfs',
      ),
    /release must follow/,
  );
  assert.throws(() => replayOnlineBellDispatch(m, [tape('a', 'l', 0)], 'fcfs'), /tick/);
  assert.throws(
    () => replayOnlineBellDispatch(m, [tape('a', 'l', 1), tape('a', 'l', 2)], 'fcfs'),
    /identity/,
  );
});

// Independent unit-step reference for small fixtures (no event-queue jumps).
function unitTickOracle(m: OnlineBellModel, t: BellGenerationTapeEntry[]) {
  const operations = [...m.operations].sort((a, b) => a.id.localeCompare(b.id));
  const finish = new Map<string, number>(),
    done = new Set<string>(),
    usedResources = new Map<string, string>();
  const linkState = new Map<
    string,
    { id: string; remaining: number; age: number; consumed: boolean }
  >();
  const draws = new Map(
    t.map((e) => [JSON.stringify([e.operationId, e.linkId]), [...e.generationDurations]]),
  );
  let expired = 0;
  const ages: number[] = [];
  for (let time = 0; time < 100; time++) {
    for (const [id, end] of finish)
      if (end === time) {
        done.add(id);
        for (const [r, owner] of usedResources) if (owner === id) usedResources.delete(r);
      }
    for (const [link, s] of linkState) {
      if (s.consumed) {
        if (done.has(s.id)) linkState.delete(link);
      } else if (s.remaining > 0) s.remaining--;
      else if (++s.age === m.expiryTicks) {
        linkState.delete(link);
        expired++;
      }
    }
    for (const o of operations) {
      if (
        finish.has(o.id) ||
        o.predecessors.some((p) => !done.has(p)) ||
        o.resources.some((r) => usedResources.has(r))
      )
        continue;
      const needed = o.bell?.permittedLinkSets;
      const available = needed?.find((s) =>
        s.every((l) => {
          const state = linkState.get(l);
          return state?.id === o.id && state.remaining === 0 && !state.consumed;
        }),
      );
      if (needed && !available) continue;
      for (const l of available ?? []) {
        const s = linkState.get(l)!;
        ages.push(s.age);
        s.consumed = true;
      }
      finish.set(o.id, time + o.durationTicks);
      for (const r of o.resources) usedResources.set(r, o.id);
    }
    if (done.size === operations.length) return { time, expired, ages: ages.sort((a, b) => a - b) };
    for (const l of [...m.links].sort())
      if (!linkState.has(l)) {
        const o = operations
          .filter(
            (o) =>
              !finish.has(o.id) &&
              o.bell?.permittedLinkSets.some(
                (set) =>
                  set.includes(l) &&
                  set.length > [...linkState.values()].filter((s) => s.id === o.id).length &&
                  [...linkState].filter(([, s]) => s.id === o.id).every(([k]) => set.includes(k)),
              ),
          )
          .sort((a, b) => a.nominalStartTicks - b.nominalStartTicks || a.id.localeCompare(b.id))[0];
        if (!o) continue;
        const duration = draws.get(JSON.stringify([o.id, l]))?.shift();
        if (duration === undefined) return null;
        linkState.set(l, { id: o.id, remaining: duration, age: 0, consumed: false });
      }
  }
  return null;
}
test('event-jump FCFS matches an independent unit-tick simulator across 80 small seeded tapes', () => {
  let seed = 361;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  let completed = 0;
  for (let sample = 0; sample < 80; sample++) {
    const operations = [op('prepare', 1 + rnd(3))];
    for (let i = 0; i < 3; i++) {
      const id = `r${i}`,
        sets = rnd(3) === 0 ? [['l1', 'l2']] : [['l1'], ['l2']];
      operations.push({
        ...op(id, 1 + rnd(3), rnd(2) ? ['prepare'] : [], { permittedLinkSets: sets }, i),
        resources: [rnd(2) ? 'x' : 'y'],
      });
    }
    const m = { ...model(operations, ['l1', 'l2'], 2 + rnd(4)), lookaheadTicks: 100 };
    const t = operations
      .slice(1)
      .flatMap((o) =>
        m.links.map((l) => tape(o.id, l, ...Array.from({ length: 50 }, () => 1 + rnd(3)))),
      );
    const reference = unitTickOracle(m, t),
      r = replayOnlineBellDispatch(m, t, 'fcfs');
    if (reference) {
      completed++;
      assert.equal(r.status, 'complete');
      assert.equal(r.makespanTicks, reference.time);
      assert.equal(r.expiredPairs, reference.expired);
      assert.deepEqual(
        [...r.consumedPairAgeTicks].sort((a, b) => a - b),
        reference.ages,
      );
    } else assert.notEqual(r.status, 'complete');
  }
  assert.ok(completed >= 60);
});

test('seeded geometric tape keys are invariant to input order and model p=1 is exact', () => {
  const m = model(
    [
      op('a', 1, [], { permittedLinkSets: [['l1'], ['l2']] }),
      op('b', 1, [], { permittedLinkSets: [['l2']] }),
    ],
    ['l2', 'l1'],
  );
  const g = { episodeSeed: 'holdout-7', successProbability: 0.2, cyclesPerDemandLink: 32 };
  const first = generateOnlineBellTape(m, g);
  assert.deepEqual(
    first,
    generateOnlineBellTape(
      { ...m, operations: [...m.operations].reverse(), links: [...m.links].reverse() },
      g,
    ),
  );
  assert.notDeepEqual(first, generateOnlineBellTape(m, { ...g, episodeSeed: 'holdout-8' }));
  assert.ok(
    first.every(
      (e) =>
        e.generationDurations.length === 32 &&
        e.generationDurations.every((x) => Number.isSafeInteger(x) && x >= 1),
    ),
  );
  assert.ok(
    generateOnlineBellTape(m, { ...g, successProbability: 1 }).every((e) =>
      e.generationDurations.every((x) => x === 1),
    ),
  );
  assert.throws(() => generateOnlineBellTape(m, { ...g, successProbability: 0 }), /generator/);
});
test('fixed paired cohort preserves incomplete outcomes and refuses full-cohort mean on missing tape', () => {
  const m = model([
    op('a', 1, [], { permittedLinkSets: [['l']] }),
    op('b', 1, [], { permittedLinkSets: [['l']] }, 1),
    op('tail', 10, ['b']),
  ]);
  const t = [tape('a', 'l', 3), tape('b', 'l', 2)];
  const complete = compareOnlineBellPolicies(m, [{ scenarioId: 'one', tape: t }], 15);
  assert.deepEqual(complete.meanMakespanTicks, { fcfs: 17, priority: 13, fcfsMinusPriority: 4 });
  assert.deepEqual(complete.deadlineComparison, {
    bothMeet: 0,
    onlyFcfsMeets: 0,
    onlyPriorityMeets: 1,
    neitherMeets: 0,
    unresolved: 0,
  });
  const mixed = compareOnlineBellPolicies(
    m,
    [
      { scenarioId: 'two', tape: [] },
      { scenarioId: 'one', tape: t },
    ],
    15,
  );
  assert.equal(mixed.scenarios, 2);
  assert.equal(mixed.bothComplete, 1);
  assert.equal(mixed.meanMakespanTicks, null);
  assert.equal(mixed.deadlineComparison.unresolved, 1);
  assert.equal(mixed.confidenceClaimAllowed, false);
  assert.deepEqual(
    mixed,
    compareOnlineBellPolicies(
      m,
      [
        { scenarioId: 'one', tape: t },
        { scenarioId: 'two', tape: [] },
      ],
      15,
    ),
  );
  assert.throws(
    () =>
      compareOnlineBellPolicies(
        m,
        [
          { scenarioId: 'one', tape: t },
          { scenarioId: 'one', tape: [] },
        ],
        15,
      ),
    /duplicate/,
  );
});
