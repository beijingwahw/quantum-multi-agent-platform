import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyGraphRegionalPurity } from '../src/research/graph-regional-purity.js';

const grid = (w: number, h: number) =>
  Array.from({ length: w * h }, (_, i) =>
    Array.from({ length: w * h }, (_, j) =>
      Math.abs((i % w) - (j % w)) + Math.abs(Math.floor(i / w) - Math.floor(j / w)) === 1
        ? '1'
        : '0',
    ).join(''),
  );
const sorted = (x: readonly string[]) => [...x].sort();
const adjacency = grid(4, 4),
  driven = [5, 6],
  target = [0, 1, 4, 5, 8, 9, 12, 13];
const outputRows = ['XI', 'ZI', 'YI'];
const rows = (supports: ReadonlyArray<readonly number[]>) =>
  outputRows.map((output) => ({ output, spectatorSupports: supports }));

// Independent exhaustive graph stabilizer group multiplication on binary labels.
// Deliberately uses array parity and support evaluation rather than elimination.
function exhaustive(g: readonly string[], b: readonly number[], s: readonly number[]) {
  const allowed = new Set([...b, ...s]),
    counts = new Map<string, number>();
  for (let x = 0; x < 2 ** g.length; x++) {
    const p = Array.from({ length: g.length }, (_, i) => {
      const z = [...g[i]!].reduce((acc, v, j) => acc ^ (v === '1' ? (x >> j) & 1 : 0), 0);
      return ['I', 'X', 'Z', 'Y'][((x >> i) & 1) + 2 * z]!;
    });
    if (p.some((v, i) => v !== 'I' && !allowed.has(i))) continue;
    const key = b.map((i) => p[i]).join('');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
test('frontier 4x4 bulk example: equally ranked wrong geometry fails, corner repairs all rows', () => {
  const upper = [0, 1, 2, 3, 4, 7];
  const bad = certifyGraphRegionalPurity({ adjacency, driven, target, rows: rows([upper]) });
  assert.equal(bad.identifiable, false);
  assert.deepEqual(sorted(bad.requiredInputPaulis), ['II', 'XZ', 'YZ', 'ZI']);
  assert.deepEqual(sorted(bad.rows[0]!.available), ['II', 'IZ', 'ZI', 'ZZ']);
  assert.equal(bad.missingDirectionWitness!.purityGapNumerator, '8');
  assert.equal(bad.missingDirectionWitness!.purityGapDenominator, '1024');
  const good = certifyGraphRegionalPurity({
    adjacency,
    driven,
    target,
    rows: rows([[0, 1, 2, 9]]),
  });
  assert.equal(good.identifiable, true);
  assert.equal(good.missingDirectionWitness, null);
  assert.deepEqual(sorted(good.rows[0]!.available), ['II', 'XZ', 'YZ', 'ZI']);
  const counts = exhaustive(
    adjacency,
    driven,
    target.filter((q) => !driven.includes(q)),
  );
  assert.deepEqual(sorted([...counts.keys()]), sorted(good.requiredInputPaulis));
  assert.deepEqual([...counts.values()], [8, 8, 8, 8]);
  assert.deepEqual(
    sorted([...exhaustive(adjacency, driven, upper).keys()]),
    sorted(bad.rows[0]!.available),
  );
});

test('separate supports and output rows are not silently closed under Pauli multiplication', () => {
  // Two individual supports provide ZI and XZ separately, but not their
  // product YZ. Access on XI cannot fill missing data on the ZI output row.
  const corner = [0, 1, 2, 9];
  const separate = certifyGraphRegionalPurity({
    adjacency,
    driven,
    target,
    rows: [
      { output: 'XI', spectatorSupports: [corner] },
      {
        output: 'ZI',
        spectatorSupports: [
          [0, 1, 2],
          [0, 9],
        ],
      },
      { output: 'YI', spectatorSupports: [corner] },
    ],
  });
  assert.equal(separate.identifiable, false);
  const z = separate.rows.find((r) => r.output === 'ZI')!;
  const a = exhaustive(adjacency, driven, [0, 1, 2]),
    b = exhaustive(adjacency, driven, [0, 9]);
  assert.deepEqual(sorted(z.available), sorted([...new Set([...a.keys(), ...b.keys()])]));
  assert.deepEqual(z.missing, ['YZ']);
  assert.equal(separate.missingDirectionWitness!.outputPauli, 'ZI');
  assert.equal(separate.rows.find((r) => r.output === 'XI')!.missing.length, 0);
});

test('small seeded graph supports match independent exhaustive projection and equal fibres', () => {
  let rng = 41;
  const coin = () => (rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) >>> 31;
  for (let trial = 0; trial < 36; trial++) {
    const n = 6,
      m = Array.from({ length: n }, () => Array<number>(n).fill(0));
    // Guarantee a nonisolated one-qubit driven block, which is maximally mixed.
    m[0]![1] = m[1]![0] = 1;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) if (i !== 0 || j !== 1) m[i]![j] = m[j]![i] = coin();
    const g = m.map((r) => r.join('')),
      s = Array.from({ length: n - 1 }, (_, i) => i + 1).filter(() => coin() === 1);
    const exact = exhaustive(g, [0], s);
    const out = certifyGraphRegionalPurity({
      adjacency: g,
      driven: [0],
      target: [0, ...s],
      rows: ['X', 'Y', 'Z'].map((output) => ({ output, spectatorSupports: [s] })),
    });
    assert.equal(out.identifiable, true);
    assert.deepEqual(sorted(out.requiredInputPaulis), sorted([...exact.keys()]));
    assert.ok([...exact.values()].every((v) => String(v) === out.targetFiberMultiplicity));
  }
});
test('rejects unsupported non-maximally-mixed block, invalid graph and row or spectator overlap', () => {
  assert.throws(
    () => certifyGraphRegionalPurity({ adjacency: ['0'], driven: [0], target: [0], rows: [] }),
    /maximally mixed/,
  );
  assert.throws(
    () =>
      certifyGraphRegionalPurity({ adjacency: ['01', '00'], driven: [0], target: [0], rows: [] }),
    /symmetric/,
  );
  assert.throws(
    () => certifyGraphRegionalPurity({ adjacency, driven, target, rows: rows([[5]]) }),
    /overlaps/,
  );
  assert.throws(
    () =>
      certifyGraphRegionalPurity({
        adjacency,
        driven,
        target,
        rows: [{ output: 'IX', spectatorSupports: [] }],
      }),
    /output Pauli/,
  );
});
