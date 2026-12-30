import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCommutingQep } from '../src/research/commuting-qep.js';
const base = {
  qubits: 3,
  flipMask: 5,
  terms: [
    { id: 'out', zMask: 4, coefficient: 0.3 },
    { id: 'a', zMask: 1, coefficient: -0.4 },
    { id: 'b', zMask: 3, coefficient: 0.5 },
    { id: 'c', zMask: 6, coefficient: 0.8 },
  ],
  outputId: 'out',
  rounds: 1,
  coupling: 0.7,
  ancillaGap: 1.2,
  interactionTime: 0.8,
  probeHalfWidth: 0.2,
  maxWork: 100000,
};
test('finite equilibrium-propagation output gradient matches independent parameter changes', () => {
  for (const rounds of [1, 2, 13, 100]) {
    const r = { ...base, rounds },
      a = evaluateCommutingQep(r);
    assert.equal(a.normalization, 1);
    assert.ok(a.minPopulation >= 0 && a.maxPopulation <= 1);
    for (const [i, t] of r.terms.entries()) {
      const h = 1e-5,
        plus = evaluateCommutingQep({
          ...r,
          terms: r.terms.map((s, j) => ({ ...s, coefficient: s.coefficient + (j === i ? h : 0) })),
        });
      const minus = evaluateCommutingQep({
        ...r,
        terms: r.terms.map((s, j) => ({ ...s, coefficient: s.coefficient - (j === i ? h : 0) })),
      });
      assert.ok(
        Math.abs((plus.output - minus.output) / (2 * h) - a.terms[i]!.instantOutputDerivative) <
          1e-8,
        t.id,
      );
    }
  }
});
test('two probe fields equal the independently integrated field-averaged response', () => {
  const a = evaluateCommutingQep({ ...base, rounds: 3 });
  for (const [i] of base.terms.entries()) {
    let integral = 0;
    const intervals = 200;
    for (let j = 0; j <= intervals; j++) {
      const s = -base.probeHalfWidth + (2 * base.probeHalfWidth * j) / intervals;
      const b = evaluateCommutingQep({
        ...base,
        rounds: 3,
        terms: base.terms.map((t) => ({
          ...t,
          coefficient: t.coefficient + (t.id === 'out' ? s : 0),
        })),
      });
      integral +=
        (j === 0 || j === intervals ? 1 : j % 2 === 0 ? 2 : 4) *
        b.terms[i]!.instantOutputDerivative;
    }
    assert.ok(
      Math.abs(integral / (3 * intervals) - a.terms[i]!.fieldAveragedOutputDerivative) < 1e-8,
    );
  }
});
test('zero-energy partners remain uniform and unsupported terms reject even at zero coefficient', () => {
  const a = evaluateCommutingQep({
    ...base,
    terms: base.terms.map((t) => ({ ...t, coefficient: 0 })),
  });
  assert.equal(a.output, 0);
  assert.equal(a.minPopulation, 1 / 8);
  assert.equal(a.maxPopulation, 1 / 8);
  assert.throws(
    () =>
      evaluateCommutingQep({
        ...base,
        terms: [...base.terms, { id: 'bad', zMask: 5, coefficient: 0 }],
      }),
    /anticommutation/,
  );
  assert.throws(() => evaluateCommutingQep({ ...base, maxWork: 1 }), /work cap/);
});

test('128 independent round-by-round population recurrences agree with affine powering through 1024 rounds', () => {
  let seed = 193;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const qubits = 1 + draw(4),
      N = 1 << qubits,
      flipMask = 1 + draw(N - 1);
    const eigen = (m: number, s: number) =>
      (m & s).toString(2).replace(/0/g, '').length % 2 ? -1 : 1;
    const masks = Array.from({ length: N - 1 }, (_, j) => j + 1).filter(
      (m) => eigen(m, flipMask) === -1,
    );
    const r = {
      ...base,
      qubits,
      flipMask,
      terms: masks.map((zMask, j) => ({
        zMask,
        id: String(j),
        coefficient: (draw(101) - 50) / 10,
      })),
      outputId: '0',
      rounds: 1 + draw(1024),
      coupling: (1 + draw(100)) / 100,
      ancillaGap: (1 + draw(100)) / 10,
      interactionTime: (1 + draw(100)) / 10,
    };
    const a = evaluateCommutingQep(r);
    const expectation = (probe: number) => {
      const E = Array.from({ length: N }, (_, s) =>
        r.terms.reduce(
          (total, t, j) => total + (t.coefficient + (j === 0 ? probe : 0)) * eigen(t.zMask, s),
          0,
        ),
      );
      const q = E.map((e) => {
        const omega = Math.hypot(e - r.ancillaGap / 2, r.coupling);
        return ((r.coupling * Math.sin(r.interactionTime * omega)) / omega) ** 2;
      });
      let p = Array<number>(N).fill(1 / N);
      for (let j = 0; j < r.rounds; j++)
        p = p.map((v, s) => v * (1 - q[s]!) + p[s ^ flipMask]! * q[s ^ flipMask]!);
      return masks.map((m) => p.reduce((v, pop, s) => v + pop * eigen(m, s), 0));
    };
    const x = expectation(0),
      plus = expectation(base.probeHalfWidth),
      minus = expectation(-base.probeHalfWidth);
    for (const [j, t] of a.terms.entries()) {
      assert.ok(Math.abs(x[j]! - t.expectation) < 1e-10);
      assert.ok(
        Math.abs(
          (plus[j]! - minus[j]!) / (2 * base.probeHalfWidth) - t.fieldAveragedOutputDerivative,
        ) < 1e-9,
      );
    }
  }
});
