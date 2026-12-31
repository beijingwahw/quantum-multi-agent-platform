import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyCssCleaningSequence,
  boundLocalCircuitSpread,
  type CssCleaningSequenceRequest,
} from '../src/research/css-cleaning-sequence.js';

const checks = ['1111000', '1100110', '1010101'];
const line = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
const base: CssCleaningSequenceRequest = {
  qubits: 7,
  xChecks: checks,
  zChecks: checks,
  edges: line,
  cleanableRegions: [
    { id: 'A', qubits: [0, 1, 2] },
    { id: 'B', qubits: [3, 4, 5] },
  ],
  spread: 0,
  maxLevel: 3,
  maxTransitions: 100,
};
// Independent exhaustive normalizer modulo stabilizer span for this CSS code.
const bitmask = (indices: readonly number[]) => indices.reduce((a, i) => a | (1 << i), 0);
const rowMasks = checks.map((row) => bitmask([...row].flatMap((x, i) => (x === '1' ? [i] : []))));
const parity = (value: number) => [...value.toString(2)].filter((bit) => bit === '1').length % 2;
const stabilizers = new Set(
  Array.from({ length: 8 }, (_, mask) =>
    rowMasks.reduce((s, row, i) => s ^ (((mask >> i) & 1) !== 0 ? row : 0), 0),
  ),
);
function correctable(mask: number): boolean {
  for (let e = 0; e < 128; e++)
    if ((e & ~mask) === 0 && !stabilizers.has(e) && rowMasks.every((row) => parity(e & row) === 0))
      return false;
  return true;
}
function region(mask: number) {
  return Array.from({ length: 7 }, (_, i) => i).filter((i) => (mask & (1 << i)) !== 0);
}
function neighbor(mask: number, radius: number) {
  let result = 0;
  for (let i = 0; i < 7; i++)
    if (region(mask).some((j) => Math.abs(i - j) <= radius)) result |= 1 << i;
  return result;
}

test('Steane CSS verified cleaning sequence certifies level 2 at zero spread', () => {
  const result = certifyCssCleaningSequence(base);
  assert.equal(result.status, 'certified');
  assert.equal(result.level, 2);
  assert.equal(result.logicalQubits, 1);
  assert.deepEqual(
    result.regionRanks.map((r) => r.correctable),
    [true, true],
  );
  assert.deepEqual(
    result.steps.map((s) => s.cleanAwayFrom),
    ['A', 'B'],
  );
  assert.deepEqual(result.steps[1]!.intersection, [6]);
  assert.equal(result.steps[1]!.intersectionRank.correctable, true);
  assert.equal(result.steps[0]!.intersectionRank.correctable, false);
});

test('doubling neighborhoods makes positive spread fail in the declared region family, not universally', () => {
  const result = certifyCssCleaningSequence({ ...base, spread: 1 });
  assert.equal(result.status, 'no-sequence-in-candidates');
  assert.equal(result.level, null);
  assert.equal(result.completedLevels, 3);
  assert.equal(
    certifyCssCleaningSequence({ ...base, maxTransitions: 1 }).status,
    'budget-exhausted',
  );
});

test('all 128 possible erased regions agree with an independent exhaustive Steane logical census', () => {
  for (let start = 0; start < 128; start += 16) {
    const masks = Array.from({ length: Math.min(16, 128 - start) }, (_, i) => start + i);
    const result = certifyCssCleaningSequence({
      ...base,
      maxLevel: 1,
      cleanableRegions: masks.map((mask) => ({
        id: String(mask).padStart(3, '0'),
        qubits: region(mask),
      })),
    });
    for (const row of result.regionRanks) {
      const expected = correctable(Number(row.id));
      assert.equal(row.correctable, expected);
      assert.equal(row.logicalX, expected ? 0 : 1);
      assert.equal(row.logicalZ, expected ? 0 : 1);
    }
  }
});

test('bounded sequence search agrees with direct ordered enumeration on 64 line-graph cases', () => {
  let state = 98731;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % 128;
  };
  for (let fixture = 0; fixture < 64; fixture++) {
    const masks = Array.from({ length: 4 }, () => random());
    const spread = fixture % 3,
      maxLevel = 3;
    function brute(mask: number, depth: number): number | null {
      if (correctable(mask)) return depth;
      if (depth === maxLevel) return null;
      const options = masks
        .filter(correctable)
        .map((erased) => brute(mask & neighbor(127 ^ erased, spread * 2 ** depth), depth + 1))
        .filter((x): x is number => x !== null);
      return options.length > 0 ? Math.min(...options) : null;
    }
    const expected = brute(127, 0);
    const result = certifyCssCleaningSequence({
      ...base,
      spread,
      maxLevel,
      cleanableRegions: masks.map((mask, i) => ({ id: String(i), qubits: region(mask) })),
      maxTransitions: 1000,
    });
    assert.equal(result.level, expected);
    if (result.status === 'certified') {
      let intersection = 127;
      result.steps.forEach((step, i) => {
        const erased = masks[Number(step.cleanAwayFrom)]!;
        assert.ok(correctable(erased));
        assert.equal(step.radius, spread * 2 ** i);
        const expanded = neighbor(127 ^ erased, step.radius);
        intersection &= expanded;
        assert.deepEqual(step.neighborhood, region(expanded));
        assert.deepEqual(step.intersection, region(intersection));
      });
      assert.ok(correctable(intersection));
    }
  }
});

test('invalid/noncommuting CSS, graph and region input fail closed; uncleanable region is excluded', () => {
  assert.throws(
    () => certifyCssCleaningSequence({ ...base, zChecks: ['1000000'] }),
    /Noncommuting/,
  );
  assert.throws(() => certifyCssCleaningSequence({ ...base, edges: [] }), /connected/);
  assert.throws(
    () => certifyCssCleaningSequence({ ...base, edges: [...line, [1, 0]] }),
    /duplicate graph/,
  );
  assert.throws(
    () =>
      certifyCssCleaningSequence({ ...base, cleanableRegions: [{ id: 'bad', qubits: [1, 1] }] }),
    /region qubits/,
  );
  const result = certifyCssCleaningSequence({
    ...base,
    cleanableRegions: [{ id: 'all', qubits: region(127) }],
  });
  assert.equal(result.status, 'no-sequence-in-candidates');
  assert.equal(result.regionRanks[0]!.correctable, false);
});

test('bidirectional causal support gives an upper bound on circuit spread, tighter than layer count', () => {
  const chain = boundLocalCircuitSpread({
    qubits: 7,
    edges: line,
    layers: [[[0, 1]], [[1, 2]], [[4, 5]], [[5, 6]]],
  });
  assert.equal(chain.spreadUpper, 2);
  assert.deepEqual(chain.perSite[0]!.forward, [0, 1, 2]);
  assert.deepEqual(chain.perSite[0]!.reverse, [0, 1]);
  assert.deepEqual(chain.perSite[2]!.reverse, [0, 1, 2]);
  assert.equal(chain.codePreservationVerified, false);
  const transversal = boundLocalCircuitSpread({
    qubits: 7,
    edges: line,
    layers: [[[0], [1], [2], [3], [4], [5], [6]]],
  });
  assert.equal(transversal.spreadUpper, 0);
  assert.equal(certifyCssCleaningSequence({ ...base, spread: transversal.spreadUpper }).level, 2);
  assert.throws(
    () =>
      boundLocalCircuitSpread({
        qubits: 7,
        edges: line,
        layers: [
          [
            [0, 1],
            [1, 2],
          ],
        ],
      }),
    /Overlapping/,
  );
});

test('64 exact Clifford-conjugation fixtures independently verify forward and reverse support envelopes', () => {
  type Gate = { kind: 'H' | 'S' | 'CX' | 'SWAP'; sites: readonly number[] };
  let state = 8741;
  const random = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 7) % n;
  };
  const n = 5,
    edges = Array.from({ length: n - 1 }, (_, i) => [i, i + 1] as const);
  function conjugate(gates: readonly Gate[], site: number, pauli: number): number[] {
    const x = Array<boolean>(n).fill(false),
      z = Array<boolean>(n).fill(false);
    x[site] = (pauli & 1) !== 0;
    z[site] = (pauli & 2) !== 0;
    for (const gate of gates) {
      const a = gate.sites[0]!,
        b = gate.sites[1]!;
      if (gate.kind === 'H') [x[a], z[a]] = [z[a]!, x[a]!];
      else if (gate.kind === 'S') z[a] = z[a] !== x[a];
      else if (gate.kind === 'CX') {
        x[b] = x[b] !== x[a];
        z[a] = z[a] !== z[b];
      } else {
        [x[a], x[b]] = [x[b]!, x[a]!];
        [z[a], z[b]] = [z[b]!, z[a]!];
      }
    }
    return Array.from({ length: n }, (_, i) => i).filter((i) => x[i] || z[i]);
  }
  for (let trial = 0; trial < 64; trial++) {
    const gates: Gate[] = Array.from({ length: 12 }, () => {
      const kind = (['H', 'S', 'CX', 'SWAP'] as const)[random(4)]!;
      const a = random(n),
        b = (a + 1 + random(n - 1)) % n;
      return { kind, sites: kind === 'H' || kind === 'S' ? [a] : [a, b] };
    });
    const result = boundLocalCircuitSpread({
      qubits: n,
      edges,
      layers: gates.map((g) => [g.sites]),
    });
    for (let site = 0; site < n; site++)
      for (let pauli = 1; pauli < 4; pauli++) {
        const forward = conjugate(gates, site, pauli),
          reverse = conjugate([...gates].reverse(), site, pauli);
        // The inverse S differs only by Pauli sign, not symplectic support.
        assert.ok(forward.every((p) => result.perSite[site]!.forward.includes(p)));
        assert.ok(reverse.every((p) => result.perSite[site]!.reverse.includes(p)));
        assert.ok([...forward, ...reverse].every((p) => Math.abs(site - p) <= result.spreadUpper));
      }
  }
});
