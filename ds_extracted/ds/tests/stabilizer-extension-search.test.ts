import assert from 'node:assert/strict';
import test from 'node:test';
import {
  searchStabilizerExtension as search,
  findMinimalStabilizerExtension,
  minimizePreservedStabilizerCheckWeight,
  type StabilizerExtensionRequest,
} from '../src/research/stabilizer-extension-search.js';

test('one added check resolves joint old/new repetition-code ambiguity while retaining original checks and logical dimension', () => {
  const base = {
    originalQubits: 3,
    originalStabilizers: [
      { word: 'ZZI', sign: 1 },
      { word: 'IZZ', sign: 1 },
    ] as const,
    maxCandidates: 10000,
  };
  const old = search({ ...base, extraQubits: 0, errors: ['III', 'XII', 'IXX'] });
  assert.equal(old.status, 'infeasible-preserved-check-family');
  assert.equal(old.oldConflictCosets, 1);
  const extended = search({ ...base, extraQubits: 1, errors: ['IIII', 'XIII', 'IXXI'] });
  assert.equal(extended.status, 'found');
  assert.equal(extended.logicalQubits, 1);
  assert.equal(extended.qubits, 4);
  assert.equal(extended.addedStabilizers.length, 1);
  assert.equal(extended.klCertificate?.status, 'correctable-on-declared-span');
});

test('complete small search proves infeasibility only within preserved-check family; truncated search remains unknown', () => {
  const request = {
    originalQubits: 1,
    extraQubits: 1,
    originalStabilizers: [],
    errors: ['II', 'XI', 'YI', 'ZI', 'IX', 'IY', 'IZ'],
    maxCandidates: 100,
  };
  assert.equal(search(request).status, 'infeasible-preserved-check-family');
  assert.equal(search({ ...request, maxCandidates: 1 }).status, 'budget-exhausted');
  const work = search({ ...request, maxSearchWork: 1 });
  assert.equal(work.status, 'budget-exhausted');
  assert.equal(work.searchWork, 1);
});

const letters = ['I', 'X', 'Y', 'Z'];
function product(a: string, b: string) {
  const table = [
    ['I', 'X', 'Y', 'Z'],
    ['X', 'I', 'Z', 'Y'],
    ['Y', 'Z', 'I', 'X'],
    ['Z', 'Y', 'X', 'I'],
  ];
  return [...a].map((x, i) => table[letters.indexOf(x)]![letters.indexOf(b[i]!)]!).join('');
}
function commute(a: string, b: string) {
  return [...a].filter((x, i) => x !== 'I' && b[i] !== 'I' && x !== b[i]).length % 2 === 0;
}
function words(n: number): string[] {
  return n === 0 ? [''] : words(n - 1).flatMap((prefix) => letters.map((c) => prefix + c));
}
test('64 independent brute physical Pauli extension enumerations agree with quotient search', () => {
  let seed = 7181;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const old = ['ZZI'];
    const universe = words(3);
    const errors = [
      'III',
      ...Array.from({ length: 3 + random(5) }, () => universe[random(universe.length)]!),
    ];
    const expected = universe.some((g) => {
      const span = new Set(['III', old[0]!, g, product(old[0]!, g)]);
      if (span.size !== 4 || !commute(g, old[0]!)) return false;
      return errors.every((a) =>
        errors.every((b) => {
          const pair = product(a, b);
          return span.has(pair) || !commute(pair, g) || !commute(pair, old[0]!);
        }),
      );
    });
    const result = search({
      originalQubits: 2,
      extraQubits: 1,
      originalStabilizers: [{ word: 'ZZ', sign: trial % 2 === 0 ? 1 : -1 }],
      errors,
      maxCandidates: 1000,
    });
    assert.equal(result.status === 'found', expected);
    if (result.status === 'found')
      assert.equal(result.klCertificate.status, 'correctable-on-declared-span');
  }
});

test('two added checks preserve dimension and receive mandatory phase-aware KL replay', () => {
  const request: StabilizerExtensionRequest = {
    originalQubits: 1,
    extraQubits: 2,
    originalStabilizers: [],
    errors: ['III', 'XII', 'IXI', 'IIX'],
    maxCandidates: 20000,
  };
  const result = search(request);
  assert.equal(result.status, 'found');
  assert.equal(result.addedStabilizers.length, 2);
  assert.equal(result.logicalQubits, 1);
  assert.equal(result.klCertificate?.status, 'correctable-on-declared-span');
});

test('minimal preserving extension proves smaller sizes before reporting a one-ancilla solution', () => {
  const request = {
    originalQubits: 3,
    originalStabilizers: [
      { word: 'ZZI', sign: 1 },
      { word: 'IZZ', sign: 1 },
    ] as const,
    errors: ['III', 'XII', 'IXX'],
    maxExtraQubits: 2,
    maxCandidates: 10000,
  };
  const result = findMinimalStabilizerExtension(request);
  assert.equal(result.status, 'minimal-in-family');
  assert.equal(result.minimumExtraQubits, 1);
  assert.deepEqual(result.completedInfeasibleSizes, [0]);
  const zero = findMinimalStabilizerExtension({ ...request, errors: ['III', 'XII', 'IXI', 'IIX'] });
  assert.equal(zero.minimumExtraQubits, 0);
  const incomplete = findMinimalStabilizerExtension({ ...request, maxCandidates: 1 });
  assert.equal(incomplete.status, 'budget-exhausted');
  assert.equal(incomplete.minimumExtraQubits, null);
  assert.deepEqual(incomplete.completedInfeasibleSizes, [0]);
});

test('signed coset weight optimization reduces a check without changing its stabilizer constraint', () => {
  const request = {
    qubits: 4,
    preservedStabilizers: [{ word: 'ZZII', sign: -1 as const }],
    addedStabilizers: [{ word: 'ZZZX', sign: 1 as const }],
    maxCombinationsPerCheck: 2,
  };
  const result = minimizePreservedStabilizerCheckWeight(request);
  assert.equal(result.complete, true);
  assert.deepEqual(result.checks[0]!.optimized, { word: 'IIZX', sign: -1 });
  assert.deepEqual(result.checks[0]!.multipliers, [0]);
  assert.equal(result.totalOriginalCost, 4);
  assert.equal(result.totalOptimizedCost, 2);
  const bounded = minimizePreservedStabilizerCheckWeight({
    ...request,
    maxCombinationsPerCheck: 1,
  });
  assert.equal(bounded.complete, false);
  assert.equal(bounded.totalOptimizedCost, 4);
});

test('phase from two local anticommutations is retained in the optimized signed check', () => {
  const result = minimizePreservedStabilizerCheckWeight({
    qubits: 2,
    preservedStabilizers: [{ word: 'XX', sign: 1 }],
    addedStabilizers: [{ word: 'ZZ', sign: 1 }],
    siteWeights: [0, 0],
    maxCombinationsPerCheck: 2,
  });
  // Equal cost retains original, and noncommuting single-site checks reject.
  assert.deepEqual(result.checks[0]!.optimized, { word: 'ZZ', sign: 1 });
  assert.throws(
    () =>
      minimizePreservedStabilizerCheckWeight({
        qubits: 1,
        preservedStabilizers: [{ word: 'X', sign: 1 }],
        addedStabilizers: [{ word: 'Z', sign: 1 }],
        maxCombinationsPerCheck: 2,
      }),
    /bounded|commuting/,
  );
  // Here each product has two local anticommutations and cancels the other two sites.
  const phased = minimizePreservedStabilizerCheckWeight({
    qubits: 4,
    preservedStabilizers: [{ word: 'XXXX', sign: 1 }],
    addedStabilizers: [{ word: 'ZZXX', sign: 1 }],
    maxCombinationsPerCheck: 2,
  });
  assert.deepEqual(phased.checks[0]!.optimized, { word: 'YYII', sign: -1 });
});
