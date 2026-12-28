import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rescheduleFixedCnotCircuit,
  verifyFixedCnotLayers,
} from '../src/research/fixed-cnot-rescheduling.js';
import type { FixedCnotCircuit } from '../src/research/fixed-cnot-rescheduling.js';

const paper: FixedCnotCircuit = {
  numQubits: 5,
  gates: [
    { control: 1, target: 0 },
    { control: 1, target: 4 },
    { control: 1, target: 3 },
    { control: 3, target: 0 },
    { control: 3, target: 2 },
  ],
};
test('Appendix B fixture reaches 3 layers and proves fixed-sequence exchange optimum', () => {
  const r = rescheduleFixedCnotCircuit(paper, 10000);
  assert.equal(r.certificate.depth, 3);
  assert.equal(r.status, 'proven-optimal-fixed-exchange');
  assert.equal(r.lowerBoundDepth, 3);
  assert.equal(r.certificate.gateCount, 5);
  assert.equal(r.absoluteGap, 0);
  assert.ok(r.initialGreedyDepth >= 3);
  const other = verifyFixedCnotLayers(paper, [[2], [1, 3], [0, 4]]);
  assert.equal(other.linearTransformDigest, r.certificate.linearTransformDigest);
});
test('same-control gates may exchange, not share a layer; noncommuting gates cannot cross', () => {
  const c = {
    numQubits: 4,
    gates: [
      { control: 0, target: 1 },
      { control: 0, target: 2 },
      { control: 1, target: 3 },
    ],
  };
  assert.doesNotThrow(() => verifyFixedCnotLayers(c, [[1], [0], [2]]));
  assert.throws(() => verifyFixedCnotLayers(c, [[0, 1], [2]]), /resource-overlap/);
  assert.throws(() => verifyFixedCnotLayers(c, [[2], [0], [1]]), /dependency-violation/);
  assert.throws(() => verifyFixedCnotLayers(c, [[0], [1]]), /missing-operation/);
  assert.throws(() => verifyFixedCnotLayers(c, [[0], [0], [2]]), /duplicate/);
});
function brute(c: FixedCnotCircuit): number {
  const n = c.gates.length,
    all = (1 << n) - 1,
    seen = new Map<number, number>([[all, 0]]);
  function rec(mask: number): number {
    const known = seen.get(mask);
    if (known !== undefined) return known;
    const ready = c.gates.map(
      (g, i) =>
        !(mask & (1 << i)) &&
        c.gates
          .slice(0, i)
          .every(
            (p, j) => (mask & (1 << j)) !== 0 || (p.control !== g.target && p.target !== g.control),
          ),
    );
    let best = Infinity;
    for (let subset = 1; subset <= all; subset++) {
      const used = new Set<number>();
      let ok = true;
      for (let i = 0; i < n; i++)
        if (subset & (1 << i)) {
          const g = c.gates[i]!;
          if (!ready[i] || used.has(g.control) || used.has(g.target)) {
            ok = false;
            break;
          }
          used.add(g.control);
          used.add(g.target);
        }
      if (ok) best = Math.min(best, 1 + rec(mask | subset));
    }
    seen.set(mask, best);
    return best;
  }
  return rec(0);
}
function apply(c: FixedCnotCircuit, order: readonly number[], input: number): number {
  let y = input;
  for (const i of order) {
    const g = c.gates[i]!;
    if (y & (1 << g.control)) y ^= 1 << g.target;
  }
  return y;
}
test('60 seeded circuits: independent subset schedule DP + complete basis truth-table replay', () => {
  let seed = 1402;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < 60; i++) {
    const numQubits = 2 + draw(5),
      gates = Array.from({ length: 2 + draw(7) }, () => {
        const control = draw(numQubits);
        return { control, target: (control + 1 + draw(numQubits - 1)) % numQubits };
      });
    const c = { numQubits, gates },
      r = rescheduleFixedCnotCircuit(c, 100000);
    assert.equal(r.status, 'proven-optimal-fixed-exchange');
    assert.equal(r.certificate.depth, brute(c));
    const source = gates.map((_, i) => i),
      result = r.certificate.layers.flat();
    for (let x = 0; x < 1 << numQubits; x++) assert.equal(apply(c, source, x), apply(c, result, x));
  }
});
test('source identity and dimensions remain distinct; empty identity and bounded-search semantics', () => {
  const identity = rescheduleFixedCnotCircuit({ numQubits: 4, gates: [] }, 100);
  assert.equal(identity.certificate.depth, 0);
  assert.equal(identity.status, 'proven-optimal-fixed-exchange');
  assert.notEqual(
    identity.certificate.sourceDigest,
    rescheduleFixedCnotCircuit({ numQubits: 5, gates: [] }).certificate.sourceDigest,
  );
  const r = rescheduleFixedCnotCircuit(paper, 1);
  assert.ok(r.certificate.depth >= r.lowerBoundDepth);
  assert.equal(r.status, r.absoluteGap ? 'feasible-gap' : 'proven-optimal-fixed-exchange');
  assert.throws(
    () => rescheduleFixedCnotCircuit({ numQubits: 2, gates: [{ control: 0, target: 0 }] }),
    /endpoints/,
  );
  assert.throws(() => rescheduleFixedCnotCircuit(paper, -1), /budget/);
});

test('rejects sparse layer arrays rather than certifying unobserved occurrences', () => {
  const inner = new Array<number>(2);
  inner[0] = 2;
  assert.throws(() => verifyFixedCnotLayers(paper, [inner, [1, 3], [0, 4]]), /Empty or invalid/);
  const outer = new Array<readonly number[]>(4);
  outer[0] = [2];
  outer[2] = [1, 3];
  outer[3] = [0, 4];
  assert.throws(() => verifyFixedCnotLayers(paper, outer), /Invalid CNOT layer count/);
});
