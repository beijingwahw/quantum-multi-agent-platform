import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileParityPhaseCircuit,
  optimizeFourQubitParityTCount,
  optimizeFiveQubitParityTCount,
  verifyParityPhaseCircuit,
  type ParityPhaseRequest,
  type ParityPhaseGate,
} from '../src/research/parity-phase-compiler.js';

const fixture: ParityPhaseRequest = {
  qubitCount: 4,
  maxGates: 100,
  terms: [
    { qubits: [0, 1], exponent: 1 },
    { qubits: [0, 1, 2], exponent: 3 },
    { qubits: [0, 2], exponent: 7 },
    { qubits: [3], exponent: 1 },
    { qubits: [3], exponent: 7 },
  ],
};
test('shared parity preparation halves CNOT count and exact cancellation eliminates T gates', () => {
  const r = compileParityPhaseCircuit(fixture);
  assert.equal(r.originalCnot, 8);
  assert.equal(r.reducedNaiveCnot, 8);
  assert.equal(r.optimizedCnot, 4);
  assert.equal(r.originalT, 5);
  assert.equal(r.optimizedT, 3);
  assert.equal(r.reducedTerms, 3);
  assert.ok(verifyParityPhaseCircuit(fixture, r.gates));
  assert.equal(verifyParityPhaseCircuit(fixture, r.gates.slice(0, -1)), false);
  const changed = r.gates.map((g) =>
    g.type === 'phase' ? { ...g, exponent: g.exponent === 7 ? 6 : g.exponent + 1 } : g,
  );
  assert.equal(verifyParityPhaseCircuit(fixture, changed), false);
});
test('64 random bounded term sets: independent computational-basis replay verifies every amplitude phase', () => {
  let seed = 91;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const mod = (x: number) => ((x % 8) + 8) % 8;
  for (let i = 0; i < 64; i++) {
    const n = 1 + draw(6),
      terms = Array.from({ length: 1 + draw(30) }, () => {
        const mask = 1 + draw(2 ** n - 1);
        return {
          qubits: Array.from({ length: n }, (_, q) => q).filter((q) => mask & (1 << q)),
          exponent: draw(33) - 16,
        };
      });
    const req = { qubitCount: n, terms, maxGates: 10000 };
    const r = compileParityPhaseCircuit(req);
    assert.ok(r.optimizedCnot <= r.reducedNaiveCnot);
    assert.ok(r.optimizedT <= r.originalT);
    for (let x = 0; x < 2 ** n; x++) {
      const ideal = mod(
        terms.reduce(
          (sum, t) => sum + t.exponent * t.qubits.reduce((z, q) => z ^ ((x >> q) & 1), 0),
          0,
        ),
      );
      let state = x,
        phase = 0;
      for (const g of r.gates) {
        if (g.type === 'cx') state ^= ((state >> g.control) & 1) << g.target;
        else phase = mod(phase + g.exponent * ((state >> g.target) & 1));
      }
      assert.equal(state, x);
      assert.equal(phase, ideal);
    }
  }
});
test('invalid wire, exponent, or gate budget cannot fabricate an equivalence result', () => {
  assert.throws(() => compileParityPhaseCircuit({ ...fixture, maxGates: 0 }), /gate budget/);
  assert.throws(
    () => compileParityPhaseCircuit({ ...fixture, terms: [{ qubits: [0, 0], exponent: 1 }] }),
    /Invalid/,
  );
  const r = compileParityPhaseCircuit(fixture);
  assert.equal(
    verifyParityPhaseCircuit(fixture, [...r.gates, { type: 'cx', control: 0, target: 0 }]),
    false,
  );
  assert.equal(
    verifyParityPhaseCircuit(fixture, [...r.gates, { type: 'phase', target: 4, exponent: 1 }]),
    false,
  );
  assert.equal(
    verifyParityPhaseCircuit(fixture, [...r.gates, { type: 'phase', target: 0, exponent: 0 }]),
    false,
  );
  assert.equal(
    verifyParityPhaseCircuit(fixture, [
      ...r.gates,
      { type: 'bogus', target: 0 } as unknown as ParityPhaseGate,
    ]),
    false,
  );
  const empty = compileParityPhaseCircuit({
    ...fixture,
    terms: [{ qubits: [0], exponent: 8 }],
    maxGates: 0,
  });
  assert.deepEqual(empty.gates, []);
});

test('four-wire null phase polynomial cancels 15 distinct odd terms; eight-to-seven alternative is exact', () => {
  const terms = Array.from({ length: 15 }, (_, i) => ({
    qubits: Array.from({ length: 4 }, (_, q) => q).filter((q) => (i + 1) & (1 << q)),
    exponent: 1,
  }));
  const r = { qubitCount: 4, maxGates: 10000, terms };
  const a = optimizeFourQubitParityTCount(r);
  assert.equal(a.baseline.optimizedT, 15);
  assert.equal(a.minimumOddT, 0);
  assert.deepEqual(a.tOptimized.gates, []);
  const b = optimizeFourQubitParityTCount({ ...r, terms: terms.slice(0, 8) });
  assert.equal(b.baseline.optimizedT, 8);
  assert.equal(b.tOptimized.optimizedT, 7);
  assert.equal(b.changed, true);
  for (let x = 0; x < 16; x++) {
    let state = x,
      phase = 0;
    for (const g of b.tOptimized.gates) {
      if (g.type === 'cx') state ^= ((state >> g.control) & 1) << g.target;
      else phase = (phase + g.exponent * ((state >> g.target) & 1)) % 8;
    }
    const ideal =
      terms
        .slice(0, 8)
        .reduce((sum, t) => sum + t.qubits.reduce((z, q) => z ^ ((x >> q) & 1), 0), 0) % 8;
    assert.equal(state, x);
    assert.equal(phase, ideal);
  }
  assert.throws(() => optimizeFourQubitParityTCount({ ...r, qubitCount: 5 }), /four wires/);
});
test('independent exhaustive odd null-pattern census verifies only zero and all-ones meet necessary constraints', () => {
  const pop = (n: number) => {
    let k = 0;
    while (n) {
      n &= n - 1;
      k++;
    }
    return k;
  };
  const constraints = Array.from({ length: 14 }, (_, i) => i + 1).map((m) => {
    let row = 0;
    for (let mask = 1; mask < 16; mask++) if ((mask & m) === m) row |= 1 << (mask - 1);
    return row;
  });
  const accepted: number[] = [];
  for (let v = 0; v < 1 << 15; v++)
    if (constraints.every((c) => pop(c & v) % 2 === 0)) accepted.push(v);
  assert.deepEqual(accepted, [0, 32767]);
});

test('five-wire affine null generator independently cancels 16 odd parity terms', () => {
  const terms = Array.from({ length: 31 }, (_, i) => i + 1)
    .filter((m) => m & 1)
    .map((mask) => ({
      qubits: Array.from({ length: 5 }, (_, i) => i).filter((i) => mask & (1 << i)),
      exponent: 1,
    }));
  const a = optimizeFiveQubitParityTCount({ qubitCount: 5, maxGates: 10000, terms });
  assert.equal(a.baseline.optimizedT, 16);
  assert.equal(a.minimumOddT, 0);
  assert.equal(a.candidatesExamined, 64);
  assert.equal(a.tOptimized.optimizedT, 0);
});
test('32 independent affine Hamming distance searches match five-wire minimum T count', () => {
  let seed = 157;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 32; i++) {
    const exponents = Array.from({ length: 31 }, () => draw(8));
    const terms = exponents.map((e, j) => ({
      exponent: e,
      qubits: Array.from({ length: 5 }, (_, q) => q).filter((q) => (j + 1) & (1 << q)),
    }));
    let best = 31;
    for (let b = 0; b < 2; b++)
      for (let linear = 0; linear < 32; linear++) {
        let cost = 0;
        for (let mask = 1; mask < 32; mask++) {
          let f = b;
          for (let q = 0; q < 5; q++) f ^= ((mask >> q) & 1) * ((linear >> q) & 1);
          cost += (exponents[mask - 1]! % 2) ^ f;
        }
        best = Math.min(best, cost);
      }
    const r = optimizeFiveQubitParityTCount({ qubitCount: 5, maxGates: 10000, terms });
    assert.equal(r.minimumOddT, best);
    assert.equal(r.tOptimized.optimizedT, best);
  }
});
