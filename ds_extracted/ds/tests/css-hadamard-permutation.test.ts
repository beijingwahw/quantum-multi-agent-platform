import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssHadamardPermutation,
  type CssLogicalBasis,
} from '../src/research/css-hadamard-permutation.js';
const check = ['0001111', '0110011', '1010101'];
const steane: CssLogicalBasis = {
  physicalQubits: 7,
  xChecks: check,
  zChecks: check,
  logicalX: ['1111111'],
  logicalZ: ['1111111'],
};
test('certifies transversal H on the Steane code with exact logical X/Z interchange', () => {
  const result = certifyCssHadamardPermutation({
    source: steane,
    target: steane,
    sitePermutation: [0, 1, 2, 3, 4, 5, 6],
    expectedLogicalPermutation: [0],
  });
  assert.equal(result.status, 'certified');
  assert.deepEqual(result.logicalXToTargetZ, ['1']);
  assert.deepEqual(result.logicalZToTargetX, ['1']);
  assert.equal(result.matchesExpected, true);
});

test('verifies a code-to-dual-code Hadamard map but not an unsupported same-code claim', () => {
  const source: CssLogicalBasis = {
    physicalQubits: 3,
    xChecks: [],
    zChecks: ['110', '011'],
    logicalX: ['111'],
    logicalZ: ['100'],
  };
  const target: CssLogicalBasis = {
    physicalQubits: 3,
    xChecks: source.zChecks,
    zChecks: source.xChecks,
    logicalX: source.logicalZ,
    logicalZ: source.logicalX,
  };
  const accepted = certifyCssHadamardPermutation({
    source,
    target,
    sitePermutation: [0, 1, 2],
    expectedLogicalPermutation: [0],
  });
  assert.equal(accepted.status, 'certified');
  const rejected = certifyCssHadamardPermutation({
    source,
    target: source,
    sitePermutation: [0, 1, 2],
  });
  assert.equal(rejected.status, 'code-mismatch');
  assert.equal(rejected.logicalXToTargetZ, null);
});

test('distinguishes logical permutation from physical stabilizer preservation', () => {
  const code: CssLogicalBasis = {
    physicalQubits: 4,
    xChecks: ['1111'],
    zChecks: ['1111'],
    logicalX: ['1100', '1010'],
    logicalZ: ['1010', '1100'],
  };
  const swapped = certifyCssHadamardPermutation({
    source: code,
    target: code,
    sitePermutation: [0, 1, 2, 3],
    expectedLogicalPermutation: [0, 1],
  });
  assert.equal(swapped.status, 'logical-target-mismatch');
  assert.deepEqual(swapped.logicalXToTargetZ, ['01', '10']);
  assert.deepEqual(swapped.logicalZToTargetX, ['01', '10']);
  const corrected = certifyCssHadamardPermutation({
    source: code,
    target: code,
    sitePermutation: [0, 2, 1, 3],
    expectedLogicalPermutation: [0, 1],
  });
  assert.equal(corrected.status, 'certified');
  assert.deepEqual(corrected.logicalXToTargetZ, ['10', '01']);
  assert.throws(
    () =>
      certifyCssHadamardPermutation({
        source: code,
        target: { ...code, logicalZ: ['1100', '1010'] },
        sitePermutation: [0, 1, 2, 3],
      }),
    /paired/,
  );
  assert.throws(
    () =>
      certifyCssHadamardPermutation({ source: code, target: code, sitePermutation: [0, 1, 1, 3] }),
    /permutation/,
  );
});

test('checks stabilizer span equivalence, not generator order, and handles a zero-logical block', () => {
  const source: CssLogicalBasis = {
    physicalQubits: 2,
    xChecks: ['10', '01'],
    zChecks: [],
    logicalX: [],
    logicalZ: [],
  };
  const target: CssLogicalBasis = {
    physicalQubits: 2,
    xChecks: [],
    zChecks: ['11', '10'],
    logicalX: [],
    logicalZ: [],
  };
  const result = certifyCssHadamardPermutation({
    source,
    target,
    sitePermutation: [1, 0],
    expectedLogicalPermutation: [],
  });
  assert.equal(result.status, 'certified');
  assert.deepEqual(result.logicalXToTargetZ, []);
  assert.equal(result.matchesExpected, true);
});

test('independent encoded statevector comparison for a general non-permutation logical action', () => {
  const source: CssLogicalBasis = {
    physicalQubits: 3,
    xChecks: ['111'],
    zChecks: [],
    logicalX: ['100', '010'],
    logicalZ: ['101', '011'],
  };
  const target: CssLogicalBasis = {
    physicalQubits: 3,
    xChecks: [],
    zChecks: ['111'],
    logicalX: ['110', '011'],
    logicalZ: ['100', '001'],
  };
  const permutation = [2, 0, 1];
  const certificate = certifyCssHadamardPermutation({
    source,
    target,
    sitePermutation: permutation,
  });
  assert.equal(certificate.status, 'certified');
  const word = (bits: string) =>
    [...bits].reduce((mask, b, i) => mask + (b === '1' ? 2 ** i : 0), 0);
  const inner = (a: number, b: number) => {
    let p = 0;
    for (let v = a & b; v; v &= v - 1) p ^= 1;
    return p;
  };
  const encoded = (code: CssLogicalBasis, logical: number) => {
    let basis = 0;
    code.logicalX.forEach((row, i) => {
      if (logical & (1 << i)) basis ^= word(row);
    });
    const states = [basis];
    for (const row of code.xChecks) {
      states.push(...states.map((s) => s ^ word(row)));
    }
    return states;
  };
  const map = certificate.logicalXToTargetZ!.map(word);
  for (let a = 0; a < 4; a++) {
    const input = encoded(source, a);
    const physical = Array.from(
      { length: 8 },
      (_, out) =>
        input.reduce((sum, s) => {
          const permuted = permutation.reduce((m, j, i) => m + (s & (1 << i) ? 1 << j : 0), 0);
          return sum + (inner(permuted, out) ? -1 : 1);
        }, 0) / Math.sqrt(8 * input.length),
    );
    for (let b = 0; b < 4; b++) {
      const output = encoded(target, b);
      const overlap = output.reduce((sum, s) => sum + physical[s]!, 0) / Math.sqrt(output.length);
      const phase = map.reduce((p, row, i) => p ^ (a & (1 << i) ? inner(row, b) : 0), 0);
      assert.ok(Math.abs(overlap - (phase ? -0.5 : 0.5)) < 1e-12);
    }
  }
});

test('rejects invalid complete logical quotients and mismatched stabilizer spaces', () => {
  assert.throws(
    () =>
      certifyCssHadamardPermutation({
        source: { ...steane, logicalX: [] },
        target: steane,
        sitePermutation: [0, 1, 2, 3, 4, 5, 6],
      }),
    /quotient/,
  );
  assert.throws(
    () =>
      certifyCssHadamardPermutation({
        source: { ...steane, xChecks: [...check, check[0]!] },
        target: steane,
        sitePermutation: [0, 1, 2, 3, 4, 5, 6],
      }),
    /independent/,
  );
  const out = certifyCssHadamardPermutation({
    source: steane,
    target: steane,
    sitePermutation: [1, 0, 2, 3, 4, 5, 6],
  });
  assert.equal(out.status, 'code-mismatch');
});
