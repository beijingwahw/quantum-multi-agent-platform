import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRandomCircuitPauliSupport,
  type RandomCircuitPauliSupportRequest,
} from '../src/research/random-circuit-pauli-support.js';
const base = {
  contextId: 'local-Haar-moment',
  qubits: 2,
  initialSupport: [0],
  architecture: 'all-to-all' as const,
  steps: 1,
  maxWork: 1000000,
  maxIntegerBits: 1024,
};
test('one two-qubit Haar update exactly mixes the nonidentity support sector but does not claim full design', () => {
  const a = evaluateRandomCircuitPauliSupport(base);
  assert.equal(a.status, 'evaluated');
  assert.equal(a.denominator, '5');
  assert.deepEqual(
    a.distribution?.map((x) => x.numerator),
    ['1', '1', '3'],
  );
  assert.equal(a.totalVariation?.numerator, '0');
  assert.equal(a.relativeDesignCertified, false);
});
test('brickwall steps disclose actual two-qubit gate count and budget exhaustion never attaches a partial TV', () => {
  const a = evaluateRandomCircuitPauliSupport({
    ...base,
    qubits: 4,
    architecture: 'brickwall',
    steps: 8,
  });
  const b = evaluateRandomCircuitPauliSupport({
    ...base,
    qubits: 4,
    architecture: 'all-to-all',
    steps: 12,
  });
  assert.equal(a.twoQubitGates, 12);
  assert.equal(b.twoQubitGates, 12);
  assert.notEqual(a.contextDigest, b.contextDigest);
  const partial = evaluateRandomCircuitPauliSupport({
    ...base,
    qubits: 4,
    architecture: 'brickwall',
    steps: 4,
    maxWork: 2,
  });
  assert.equal(partial.status, 'budget-exceeded');
  assert.equal(partial.totalVariation, null);
});
test('compressed support recurrence matches explicit 4^n Pauli label second-moment enumeration', () => {
  for (const mode of ['all-to-all', 'brickwall'] as const)
    for (let n = 2; n <= 4; n++) {
      const req: RandomCircuitPauliSupportRequest = {
        ...base,
        qubits: n,
        architecture: mode,
        steps: 4,
        initialSupport: [n - 1],
      };
      let labels = Array<bigint>(4 ** n).fill(0n),
        den = 1n;
      labels[1 << (2 * (n - 1))] = 1n;
      const pairs = Array.from({ length: n }, (_, a) =>
        Array.from({ length: n }, (_, b) => [a, b] as const).filter((x) => x[0] < x[1]),
      ).flat();
      const apply = (edges: ReadonlyArray<readonly [number, number]>) => {
        const next = Array<bigint>(labels.length).fill(0n);
        for (let i = 1; i < labels.length; i++)
          for (const [a, b] of edges) {
            const ma = 3 << (2 * a),
              mb = 3 << (2 * b),
              v = labels[i]!;
            if ((i & (ma | mb)) === 0) next[i]! += 15n * v;
            else
              for (let j = 1; j < 16; j++)
                next[(i & ~(ma | mb)) | ((j & 3) << (2 * a)) | ((j >> 2) << (2 * b))]! += v;
          }
        labels = next;
        den *= 15n * BigInt(edges.length);
      };
      for (let t = 0; t < 4; t++) {
        if (mode === 'all-to-all') apply(pairs);
        else for (let q = t % 2; q + 1 < n; q += 2) apply([[q, q + 1]]);
      }
      const supports = Array<bigint>(1 << n).fill(0n);
      for (let i = 1; i < labels.length; i++) {
        let s = 0;
        for (let q = 0; q < n; q++) if (i & (3 << (2 * q))) s |= 1 << q;
        supports[s]! += labels[i]!;
      }
      const a = evaluateRandomCircuitPauliSupport(req);
      for (const p of a.distribution!)
        assert.equal(BigInt(p.numerator) * den, supports[p.support]! * BigInt(a.denominator!));
    }
});
test('same 12-gate four-site comparison uses all 15 nontrivial initial supports', () => {
  const worst = (architecture: 'all-to-all' | 'brickwall', steps: number) => {
    let p = 0n,
      q = 1n;
    for (let mask = 1; mask < 16; mask++) {
      const support = Array.from({ length: 4 }, (_, i) => i).filter((i) => (mask & (1 << i)) !== 0);
      const r = evaluateRandomCircuitPauliSupport({
        ...base,
        qubits: 4,
        initialSupport: support,
        architecture,
        steps,
      });
      assert.equal(r.twoQubitGates, 12);
      const a = BigInt(r.totalVariation!.numerator),
        b = BigInt(r.totalVariation!.denominator);
      if (a * q > p * b) {
        p = a;
        q = b;
      }
    }
    return { p, q };
  };
  assert.deepEqual(worst('all-to-all', 12), { p: 3625923672666943n, q: 83652750000000000n });
  assert.deepEqual(worst('brickwall', 8), { p: 32768n, q: 1328125n });
});
