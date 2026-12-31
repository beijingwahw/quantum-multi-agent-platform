import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyVerifiedLinearSynthesis,
  digestLinearRegion,
  digestLinearRegionProgram,
  recordLinearSynthesis,
  recoverVerifiedLinearSynthesis,
  type LinearRegion,
  type LinearRegionOperation,
  type LinearSynthesisMethod,
} from '../src/research/verified-linear-synthesis-recovery.js';

const region = (
  wires: string[],
  pairs: Array<[number, number]>,
  contextId = 'fixture',
): LinearRegion => {
  const operations: LinearRegionOperation[] = pairs.map(([a, b], i) => ({
    id: 'g' + i,
    kind: 'cnot',
    control: wires[a]!,
    target: wires[b]!,
  }));
  return {
    contextId,
    wires,
    regionIds: operations.map((o) => o.id),
    program: [
      { id: 'before', kind: 'opaque', canonicalPayload: 'before' },
      ...operations,
      { id: 'after', kind: 'opaque', canonicalPayload: 'after' },
    ],
  };
};
const complete = (n: number) =>
  Array.from({ length: n }, (_, control) =>
    Array.from({ length: n }, (_, target) => ({ control, target })).filter(
      (a) => a.control !== a.target,
    ),
  ).flat();
const request = (
  source: LinearRegion,
  rows: string[],
  method: LinearSynthesisMethod,
  delivered = source,
) => ({
  source,
  record: recordLinearSynthesis(source, rows, method),
  delivered,
  expectedDeliveredProgramDigest: digestLinearRegionProgram(delivered),
  expectedDeliveredRegionDigest: digestLinearRegion(delivered),
  allowedArcs: complete(source.wires.length),
  maxStates: 10_000,
  maxLayerApplications: 250_000,
  maxGatesPerCandidate: 1000,
  maxPreprocessingLayers: 16,
});
test('verified lowering recovery preserves ordered logical bindings and distinguishes invocation from improvement', () => {
  const source = region(['a', 'b', 'c'], [[0, 1]]);
  const delivered = region(
    ['p2', 'p0', 'p1'],
    [
      [1, 2],
      [1, 2],
      [0, 1],
    ],
  );
  for (const method of ['exact-depth', 'gaussian', 'positive-gain-layer'] as const) {
    const got = recoverVerifiedLinearSynthesis(
      request(source, ['100', '110', '001'], method, delivered),
    );
    assert.equal(got.status, 'replacement-verified');
    assert.equal(got.requested, method);
    assert.equal(got.originalCost.depth, 3);
    assert.deepEqual(got.candidateCost, { depth: 1, cnotCount: 1 });
    assert.deepEqual(got.replacementLayers, [[{ control: 'p2', target: 'p0' }]]);
    assert.equal(got.wholeProgramEquivalenceClaimed, false);
    const noGain = recoverVerifiedLinearSynthesis(request(source, ['100', '110', '001'], method));
    assert.equal(noGain.status, 'verified-not-improved');
    assert.equal(noGain.candidateVerified, true);
    assert.equal(noGain.replacementProposed, false);
  }
});
test('stale records, changed payload, crossed wire, swapped bindings and ambiguous anchors fail closed', () => {
  const source = region(['a', 'b', 'c'], [[0, 1]]);
  const r = request(source, ['100', '110', '001'], 'exact-depth');
  assert.throws(
    () => recordLinearSynthesis(source, ['100', '010', '001'], 'exact-depth'),
    /descriptor/,
  );
  assert.throws(
    () =>
      recoverVerifiedLinearSynthesis({ ...r, record: { ...r.record, sourceRegionDigest: 'bad' } }),
    /Stale/,
  );
  assert.throws(
    () =>
      recoverVerifiedLinearSynthesis({ ...r, delivered: { ...source, wires: ['b', 'a', 'c'] } }),
    /ordered region/,
  );
  assert.throws(
    () =>
      recoverVerifiedLinearSynthesis({
        ...r,
        delivered: {
          ...source,
          program: [...source.program, { id: 'g0', kind: 'opaque', canonicalPayload: 'x' }],
        },
      }),
    /ambiguous/,
  );
  assert.throws(() => digestLinearRegionProgram({ ...source, wires: ['a', 'd', 'c'] }), /boundary/);
  assert.throws(
    () => digestLinearRegionProgram({ ...source, regionIds: ['before', 'g0'] }),
    /Only CNOT/,
  );
  assert.throws(
    () => digestLinearRegionProgram({ ...source, regionIds: ['g0', 'after', 'before'] }),
    /contiguous/,
  );
  assert.throws(
    () => recoverVerifiedLinearSynthesis({ ...r, record: { ...r.record, method: 'gaussian' } }),
    /Stale/,
  );
  assert.throws(
    () => recoverVerifiedLinearSynthesis({ ...r, expectedDeliveredRegionDigest: 'bad' }),
    /Delivered/,
  );
  const altered = {
    ...source,
    program: source.program.map((o) =>
      o.kind === 'opaque' ? { ...o, canonicalPayload: 'changed' } : o,
    ),
  };
  assert.throws(() => recoverVerifiedLinearSynthesis({ ...r, delivered: altered }), /Delivered/);
});
test('directed topology, exact width and resource caps are not hidden synthesis successes', () => {
  const source = region(['a', 'b', 'c'], [[0, 1]]);
  const r = request(source, ['100', '110', '001'], 'exact-depth');
  assert.equal(
    recoverVerifiedLinearSynthesis({ ...r, allowedArcs: [{ control: 1, target: 0 }] }).status,
    'unreachable',
  );
  assert.equal(recoverVerifiedLinearSynthesis({ ...r, maxStates: 1 }).status, 'budget-exceeded');
  assert.equal(
    recoverVerifiedLinearSynthesis({
      ...r,
      allowedArcs: [
        { control: 0, target: 2 },
        { control: 2, target: 1 },
      ],
    }).status,
    'replacement-verified',
  );
  const wide = region(['a', 'b', 'c', 'd', 'e', 'f'], [[0, 1]]);
  const unsupported = recoverVerifiedLinearSynthesis(
    request(wide, ['100000', '110000', '001000', '000100', '000010', '000001'], 'exact-depth'),
  );
  assert.equal(unsupported.status, 'unsupported-width');
  assert.equal(unsupported.invoked, false);
  assert.equal(unsupported.descriptorRecovered, true);
});
test('32 deterministic random three-wire regions agree with independent basis-state truth tables', () => {
  let seed = 39;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let k = 0; k < 32; k++) {
    const wires = ['a', 'b', 'c'];
    const pairs: Array<[number, number]> = [];
    for (let j = 0; j < 5; j++) {
      const a = next() % 3,
        b = (a + 1 + (next() % 2)) % 3;
      pairs.push([a, b]);
    }
    const simulate = (input: number, gates: ReadonlyArray<[number, number]>) => {
      const bits = wires.map((_, i) => (input >> i) & 1);
      for (const [a, b] of gates) bits[b]! ^= bits[a]!;
      return bits;
    };
    const columns = wires.map((_, i) => simulate(1 << i, pairs));
    const rows = wires.map((_, i) => columns.map((col) => col[i]).join(''));
    const source = region(wires, pairs);
    const delivered = region(wires, [...pairs, [0, 1], [0, 1], [1, 2], [1, 2]]);
    const got = recoverVerifiedLinearSynthesis(request(source, rows, 'exact-depth', delivered));
    assert.equal(got.status, 'replacement-verified');
    const emitted = got
      .replacementLayers!.flat()
      .map((g): [number, number] => [wires.indexOf(g.control), wires.indexOf(g.target)]);
    for (let input = 0; input < 8; input++)
      assert.deepEqual(simulate(input, emitted), simulate(input, pairs));
  }
});

test('application replaces only the bound span and can erase verified identity', () => {
  const source = region(
    ['a', 'b'],
    [
      [0, 1],
      [0, 1],
    ],
  );
  const r = request(source, ['10', '01'], 'exact-depth');
  const got = applyVerifiedLinearSynthesis(r);
  assert.equal(got.applied, true);
  assert.deepEqual(got.program, [source.program[0], source.program.at(-1)]);
  assert.deepEqual(got.replacementIds, []);
  assert.notEqual(got.programDigest, r.expectedDeliveredProgramDigest);
  const simple = region(['a', 'b'], [[0, 1]]);
  const noChange = applyVerifiedLinearSynthesis(request(simple, ['10', '11'], 'exact-depth'));
  assert.equal(noChange.applied, false);
  assert.deepEqual(noChange.program, simple.program);
  const noisy = region(
    ['a', 'b'],
    [
      [0, 1],
      [0, 1],
      [0, 1],
    ],
  );
  const shrink = applyVerifiedLinearSynthesis(request(simple, ['10', '11'], 'exact-depth', noisy));
  assert.equal(shrink.applied, true);
  assert.equal(shrink.program.length, 3);
  assert.deepEqual(shrink.program[0], noisy.program[0]);
  assert.deepEqual(shrink.program[2], noisy.program.at(-1));
  assert.equal(
    shrink.programDigest,
    digestLinearRegionProgram({
      ...noisy,
      program: shrink.program,
      regionIds: shrink.replacementIds,
    }),
  );
});
