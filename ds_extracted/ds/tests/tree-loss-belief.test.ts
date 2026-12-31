import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateTreeLossBeliefs,
  type TreeLossBeliefRequest,
} from '../src/research/tree-loss-belief.js';
import {
  evaluateExactLossSyndrome,
  type ExactLossSyndromeRequest,
} from '../src/research/exact-loss-syndrome.js';
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const tree: TreeLossBeliefRequest = {
  contextId: 'dem',
  maxWork: 10000,
  variables: [
    { id: 'ea', priorOne: 0.1 },
    { id: 'eb', priorOne: 0.2 },
    { id: 'fa', priorOne: 0.5 },
    { id: 'fb', priorOne: 0.5 },
    { id: 'ya', priorOne: 0.5 },
    { id: 'yb', priorOne: 0.5 },
  ],
  factors: [
    {
      id: 'atom',
      kind: 'loss',
      variables: ['fa', 'fb'],
      classes: [
        { id: 'A', mechanisms: ['fa'], probability: 0.5 },
        { id: 'B', mechanisms: ['fb'], probability: 0.5 },
      ],
    },
    { id: 'merge-a', kind: 'xor', variables: ['ea', 'fa', 'ya'], parity: 0 },
    { id: 'merge-b', kind: 'xor', variables: ['eb', 'fb', 'yb'], parity: 0 },
    { id: 'detector-a', kind: 'xor', variables: ['ya'], parity: 1 },
  ],
};
const exact: ExactLossSyndromeRequest = {
  contextId: 'dem',
  sourceDemDigest: 'source',
  independenceModel: 'declared-independent-background-and-flags',
  detectorIds: ['d'],
  logicalIds: ['a', 'b'],
  mechanisms: [
    { id: 'a', detectorIds: ['d'], logicalIds: ['a'], background: p('1', '10') },
    { id: 'b', detectorIds: [], logicalIds: ['b'], background: p('1', '5') },
  ],
  flags: [
    {
      contextId: 'dem',
      flagId: 'atom',
      classes: [
        { id: 'A', mechanisms: ['a'], exactProbability: p('1', '2') },
        { id: 'B', mechanisms: ['b'], exactProbability: p('1', '2') },
      ],
    },
  ],
  observedDetectors: ['d'],
  maxStates: 128,
  maxWork: 10000,
  maxRationalBits: 64,
};
test('two-pass forest messages match independent exact categorical syndrome marginals', () => {
  const r = evaluateTreeLossBeliefs(tree),
    oracle = evaluateExactLossSyndrome(exact);
  assert.equal(r.status, 'conditioned');
  assert.equal(r.marginals!.find((x) => x.variableId === 'ya')!.probabilityOne, 1);
  const marginal = oracle
    .logicalPosteriors!.filter((x) => x.word[1] === '1')
    .reduce(
      (sum, x) => sum + Number(x.probability.numerator) / Number(x.probability.denominator),
      0,
    );
  assert.ok(
    Math.abs(r.marginals!.find((x) => x.variableId === 'yb')!.probabilityOne - marginal) < 1e-13,
  );
});
test('forest verifier refuses cycles, conflicting parity and incomplete work', () => {
  const cycle = evaluateTreeLossBeliefs({
    ...tree,
    factors: [...tree.factors, { id: 'cycle', kind: 'xor', variables: ['ya', 'yb'], parity: 0 }],
  });
  assert.equal(cycle.status, 'cyclic-unsupported');
  assert.equal(cycle.marginals, null);
  const impossible = evaluateTreeLossBeliefs({
    ...tree,
    factors: [...tree.factors, { id: 'contradiction', kind: 'xor', variables: ['ya'], parity: 0 }],
  });
  assert.equal(impossible.status, 'inconsistent-evidence');
  const limited = evaluateTreeLossBeliefs({ ...tree, maxWork: 1 });
  assert.equal(limited.status, 'budget-exceeded');
  assert.equal(limited.marginals, null);
});
test('hard and subnormal log messages retain declared support in a forest', () => {
  const r = evaluateTreeLossBeliefs({
    contextId: 'dem',
    maxWork: 1000,
    variables: [{ id: 'x', priorOne: 0.5 }],
    factors: [
      {
        id: 'rare',
        kind: 'loss',
        variables: ['x'],
        classes: [
          { id: 'zero', mechanisms: [], logProbability: 0 },
          { id: 'rare', mechanisms: ['x'], logProbability: -1000 },
        ],
      },
    ],
  });
  assert.equal(r.status, 'conditioned');
  assert.equal(r.marginals![0]!.probabilityOne, 0);
  assert.ok(r.marginals![0]!.logOne! < -1000);
});

test('many acyclic parity graphs agree with independent brute-force joint enumeration', () => {
  let seed = 2026;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let trial = 0; trial < 50; trial++) {
    const variables = Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      priorOne: rng(5) / 4,
    }));
    const factors = variables.slice(1).map((v, i) => ({
      id: 'c' + v.id,
      kind: 'xor' as const,
      variables: [v.id, variables[rng(i + 1)]!.id],
      parity: rng(2) as 0 | 1,
    }));
    const report = evaluateTreeLossBeliefs({
      contextId: 'test',
      variables,
      factors,
      maxWork: 10000,
    });
    const ones = variables.map(() => 0);
    let z = 0;
    for (let mask = 0; mask < 32; mask++) {
      if (
        factors.some(
          (f) =>
            (((mask >> Number(f.variables[0])) ^ (mask >> Number(f.variables[1]))) & 1) !==
            f.parity,
        )
      )
        continue;
      const mass = variables.reduce(
        (w, v, i) => w * (mask & (1 << i) ? v.priorOne : 1 - v.priorOne),
        1,
      );
      z += mass;
      ones.forEach((_, i) => {
        if (mask & (1 << i)) ones[i]! += mass;
      });
    }
    if (z === 0) {
      assert.equal(report.status, 'inconsistent-evidence');
      continue;
    }
    assert.equal(report.status, 'conditioned');
    report.marginals!.forEach((m, i) =>
      assert.ok(Math.abs(m.probabilityOne - ones[i]! / z) < 1e-12),
    );
  }
});
