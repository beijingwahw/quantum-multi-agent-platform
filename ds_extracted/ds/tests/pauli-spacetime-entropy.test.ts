import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePauliSpacetimeEntropy as evaluate,
  type PauliSpacetimeEntropyRequest,
} from '../src/research/pauli-spacetime-entropy.js';
const base = { orderedQubits: ['q'], maxCompositionPairs: 10000, maxIntegerBits: 128 };
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-10, `${a} != ${b}`);
function stage(id: string, weights: ReadonlyArray<readonly [string, number | string]>) {
  return { id, outcomes: weights.map(([pauli, weight]) => ({ pauli, weight })) };
}
test('identity temporal channel, fully depolarizing and dephasing Choi special cases', () => {
  const identity = evaluate({ ...base, stages: [stage('id', [['I', 1]])] });
  assert.equal(identity.status, 'evaluated');
  const i = identity.entropies;
  close(i.asymptoticSpacetimeConditionalBits, -1);
  close(i.unsmoothedChoiMinConditionalBits, -1);
  close(i.unsmoothedChoiMaxConditionalBits, -1);
  const dep = evaluate({
    ...base,
    stages: [
      stage('dep', [
        ['I', 1],
        ['X', 1],
        ['Y', 1],
        ['Z', 1],
      ]),
    ],
  });
  close(dep.entropies!.asymptoticSpacetimeConditionalBits, 1);
  close(dep.entropies!.unsmoothedChoiMinConditionalBits, 1);
  close(dep.entropies!.unsmoothedChoiMaxConditionalBits, 1);
  const dephase = evaluate({
    ...base,
    stages: [
      stage('phase', [
        ['I', 1],
        ['Z', 1],
      ]),
    ],
  });
  close(dephase.entropies!.asymptoticSpacetimeConditionalBits, 0);
  assert.equal(dephase.entropies!.minEntropyExactSign, 'zero');
});
test('equal average fidelity can hide opposite coherent-information signs', () => {
  const a = evaluate({
    ...base,
    stages: [
      stage('biased', [
        ['I', 3],
        ['Z', 2],
      ]),
    ],
  });
  const b = evaluate({
    ...base,
    stages: [
      stage('isotropic', [
        ['I', 9],
        ['X', 2],
        ['Y', 2],
        ['Z', 2],
      ]),
    ],
  });
  assert.equal(
    Number(a.averageGateFidelity!.numerator) / Number(a.averageGateFidelity!.denominator),
    Number(b.averageGateFidelity!.numerator) / Number(b.averageGateFidelity!.denominator),
  );
  assert.ok(a.entropies!.coherentInformationForMaximallyMixedInputBits > 0);
  assert.ok(b.entropies!.coherentInformationForMaximallyMixedInputBits < 0);
});
test('same marginal phase noise but correlated joint errors reduce the joint Choi entropy relative to the independent distribution', () => {
  const two = { ...base, orderedQubits: ['a', 'b'] };
  const correlated = evaluate({
    ...two,
    stages: [
      stage('paired', [
        ['II', 1],
        ['ZZ', 1],
      ]),
    ],
  });
  const independent = evaluate({
    ...two,
    stages: [
      stage('product', [
        ['II', 1],
        ['IZ', 1],
        ['ZI', 1],
        ['ZZ', 1],
      ]),
    ],
  });
  close(correlated.entropies!.asymptoticSpacetimeConditionalBits, -1);
  close(independent.entropies!.asymptoticSpacetimeConditionalBits, 0);
});
test('independent sequential convolution matches direct Pauli product table on 128 seeded cases', () => {
  const labels = ['I', 'X', 'Y', 'Z'];
  const multiplication = [
    ['I', 'X', 'Y', 'Z'],
    ['X', 'I', 'Z', 'Y'],
    ['Y', 'Z', 'I', 'X'],
    ['Z', 'Y', 'X', 'I'],
  ];
  let seed = 812;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const paulis = labels.flatMap((a) => labels.map((b) => a + b));
  for (let trial = 0; trial < 128; trial++) {
    const a = paulis.map((p) => [p, 1 + random(7)] as const);
    const b = paulis.map((p) => [p, 1 + random(7)] as const);
    const result = evaluate({
      ...base,
      orderedQubits: ['a', 'b'],
      stages: [stage('first', a), stage('second', b)],
      independentStages: true,
    });
    assert.equal(result.status, 'evaluated');
    const census = new Map<string, number>();
    for (const [x, px] of a)
      for (const [y, py] of b) {
        const prod = [0, 1]
          .map((i) => multiplication[labels.indexOf(x[i]!)]![labels.indexOf(y[i]!)]!)
          .join('');
        census.set(prod, (census.get(prod) ?? 0) + px * py);
      }
    for (const row of result.spectrum)
      assert.equal(Number(row.probability.numerator), census.get(row.pauli));
  }
});
test('unknown dependence and exhausted composition are not mislabeled as final channel evidence', () => {
  const req: PauliSpacetimeEntropyRequest = {
    ...base,
    stages: [stage('X', [['X', 1]]), stage('Z', [['Z', 1]])],
  };
  assert.throws(() => evaluate(req), /independent-stage/);
  const partial = evaluate({ ...req, independentStages: true, maxCompositionPairs: 1 });
  assert.equal(partial.status, 'composition-budget-exhausted');
  assert.equal(partial.completedStages, 1);
  assert.equal(partial.entropies, null);
  const exact = evaluate({ ...req, independentStages: true });
  assert.equal(exact.spectrum?.[0]?.pauli, 'Y');
  const big = evaluate({
    ...base,
    maxIntegerBits: 4096,
    stages: [
      stage('big', [
        ['I', (1n << 2000n).toString()],
        ['Z', (1n << 2000n).toString()],
      ]),
    ],
  });
  close(big.entropies!.asymptoticSpacetimeConditionalBits, 0);
});
