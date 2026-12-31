import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  searchRepetitionLayout,
  verifyRepetitionLayout,
  type RepetitionLayoutSearch,
} from '../src/research/repetition-layout.js';
const vertex = (id: string, x: number, y: number, rbErrorPpm = 1000) => ({
  id,
  x,
  y,
  t1Ns: 50000,
  t2Ns: 30000,
  readoutErrorPpm: 1000,
  rbErrorPpm,
  simultaneousRbErrorPpm: rbErrorPpm + 1000,
});
const edges = (pairs: string[][]) => pairs.map(([a, b]) => ({ a: a!, b: b!, czErrorPpm: 1000 }));
const base: RepetitionLayoutSearch = {
  calibrationId: 'frozen',
  distance: 3,
  rounds: 3,
  qubits: [
    vertex('a', 0, 0),
    vertex('b', 1, 0),
    vertex('c', 2, 0),
    vertex('d', 3, 0),
    vertex('e', 4, 0),
    vertex('f', 0, 3, 0),
    vertex('g', 1, 3, 0),
  ],
  couplers: edges([
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'd'],
    ['d', 'e'],
    ['f', 'g'],
  ]),
  cutoffPpm: 50000,
  t1ReferenceNs: 50000,
  t2ReferenceNs: 30000,
  weights: {
    twoQubitPpm: 600000,
    readoutPpm: 200000,
    rbPpm: 150000,
    t1Ppm: 50000,
    t2Ppm: 50000,
    crosstalkPpm: 200000,
    bendPpm: 10000000,
  },
  beamWidth: 1,
  maxBeamWork: 10000,
  maxExactWork: 10000,
};
test('beam exhaustion is not infeasibility: cheap disconnected pair must not suppress exact path', () => {
  const r = searchRepetitionLayout(base);
  assert.equal(r.beam.status, 'no-feasible-layout-retained');
  assert.equal(r.exact.status, 'optimal-certified');
  assert.equal(r.exact.layout?.path.join(''), 'abcde');
  assert.equal(r.exact.absoluteGap?.numerator, '0');
});
test('geometric bending uses max, excludes predecessor, and exact replay matches objective', () => {
  const m = {
    ...base,
    qubits: [
      vertex('a', 0, 0),
      vertex('b', 1, 0),
      vertex('c', 1, 1),
      vertex('d', 0, 1),
      vertex('e', 0, 2),
    ],
    couplers: edges([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
    ]),
  };
  const r = verifyRepetitionLayout(m, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(r.nonconsecutiveContacts, 1);
  assert.equal(Number(r.bendCost.numerator) / Number(r.bendCost.denominator), 0.06);
  assert.equal(r.expectedCzGates, 12);
  assert.throws(() => verifyRepetitionLayout(m, ['a', 'b', 'c', 'e', 'd']), /coupler/);
});
test('exact budget retains honest lower bound and full exhaustion certifies infeasible', () => {
  const tiny = searchRepetitionLayout({ ...base, maxExactWork: 1 });
  assert.equal(tiny.exact.status, 'unresolved-budget-exhausted');
  assert.ok(tiny.exact.lowerBound);
  const no = searchRepetitionLayout({ ...base, couplers: [] });
  assert.equal(no.exact.status, 'infeasible-certified');
  assert.equal(no.exact.layout, null);
});
import { verifyRepetitionCompiledCzWorkload } from '../src/research/repetition-layout.js';
test('max geometric penalty rather than sum across several nonconsecutive spatial contacts', () => {
  const positions = [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
    [2, 2],
    [1, 2],
    [0, 2],
    [0, 1],
    [1, 1],
  ];
  const ids = positions.map((_, i) => String(i));
  const m = {
    ...base,
    distance: 5,
    qubits: positions.map(([x, y], i) => vertex(String(i), x!, y!)),
    couplers: edges(ids.slice(1).map((v, i) => [ids[i]!, v])),
  };
  const r = verifyRepetitionLayout(m, ids);
  assert.equal(r.nonconsecutiveContacts, 4);
  assert.equal(Number(r.bendCost.numerator) / Number(r.bendCost.denominator), 0.12);
});
test('compiler may preserve output but remove workload; exact CZ edge multiplicities and layout binding are required', () => {
  const path = ['a', 'b', 'c', 'd', 'e'],
    layout = verifyRepetitionLayout(base, path);
  const good = {
    sourceLayoutDigest: layout.layoutDigest,
    physicalQubitIds: path,
    czGates: Array.from({ length: 3 }, () =>
      path.slice(1).map((b, i) => ({ a: path[i]!, b })),
    ).flat(),
  };
  assert.equal(verifyRepetitionCompiledCzWorkload(base, path, good).accepted, true);
  assert.equal(
    verifyRepetitionCompiledCzWorkload(base, path, { ...good, czGates: [] }).accepted,
    false,
  );
  const wrong = [...good.czGates];
  wrong[0] = { a: 'a', b: 'c' };
  assert.equal(
    verifyRepetitionCompiledCzWorkload(base, path, { ...good, czGates: wrong }).accepted,
    false,
  );
  assert.equal(
    verifyRepetitionCompiledCzWorkload(base, path, { ...good, sourceLayoutDigest: 'other' })
      .accepted,
    false,
  );
});
