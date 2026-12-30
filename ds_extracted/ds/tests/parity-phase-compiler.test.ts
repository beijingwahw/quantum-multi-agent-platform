import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileParityPhaseCircuit,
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
