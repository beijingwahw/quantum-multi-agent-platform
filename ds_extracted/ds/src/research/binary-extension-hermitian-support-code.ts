import { createHash } from 'node:crypto';
import {
  createBinaryExtensionField,
  type BinaryExtensionFieldRequest,
} from './binary-extension-field.js';
export interface BinaryExtensionHermitianSupportCodeRequest {
  readonly field: BinaryExtensionFieldRequest;
  readonly generator: ReadonlyArray<readonly number[]>;
  readonly maxSupportTests: number;
}
/** Exact classical and stabilizer distance certificate over GF(2^(2m)).
 * Enumerate supports in ascending weight; solve complement constraints on
 * generator coefficients. For a dual-containing code, a support permits
 * a logical operator iff its coefficient kernel has a vector outside the
 * Hermitian dual. This avoids enumerating all q^k codewords. */
export function certifyBinaryExtensionHermitianSupportCode(
  input: BinaryExtensionHermitianSupportCodeRequest,
) {
  const r = structuredClone(input),
    F = createBinaryExtensionField(r.field),
    q = F.size,
    k = r.generator.length,
    n = r.generator[0]?.length ?? 0,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    r.field.degree % 2 !== 0 ||
    !safe(n, 1, 96) ||
    !safe(k, 1, n) ||
    r.generator.some((v) => v.length !== n || v.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxSupportTests, 1, 1_000_000)
  )
    throw new RangeError('Invalid binary extension Hermitian support code request');
  function nullspace(matrix: ReadonlyArray<readonly number[]>, columns: number) {
    const A = matrix.map((row) => [...row]),
      pivots: number[] = [];
    let i = 0;
    for (let j = 0; j < columns && i < A.length; j++) {
      let u = i;
      while (u < A.length && A[u]![j] === 0) u++;
      if (u === A.length) continue;
      [A[i], A[u]] = [A[u]!, A[i]!];
      const row = A[i]!,
        inv = F.inverse(row[j]!);
      for (let t = j; t < columns; t++) row[t] = F.multiply(row[t]!, inv);
      for (let s = 0; s < A.length; s++) {
        if (s === i) continue;
        const dst = A[s]!,
          x = dst[j]!;
        if (x === 0) continue;
        for (let t = j; t < columns; t++) dst[t] = F.add(dst[t]!, F.multiply(x, row[t]!));
      }
      pivots.push(j);
      i++;
    }
    const used = new Set(pivots),
      basis = Array.from({ length: columns }, (_, j) => j)
        .filter((j) => !used.has(j))
        .map((j) => {
          const v = Array<number>(columns).fill(0);
          v[j] = 1;
          for (const [u, col] of pivots.entries()) v[col] = A[u]![j]!;
          return v;
        });
    return { rank: i, basis };
  }
  if (nullspace(r.generator, n).rank !== k) throw new RangeError('Generator is not full row rank');
  const H = r.generator.map((row) => row.map(F.conjugate)),
    dual = nullspace(H, n).basis,
    contained = dual.every((x) => dual.every((y) => F.hermitianInnerProduct(x, y) === 0)),
    dimension = contained ? 2 * k - n : null,
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length,
    word = (coeff: readonly number[]) =>
      Array.from({ length: n }, (_, j) =>
        coeff.reduce((s, a, i) => F.add(s, F.multiply(a, r.generator[i]![j]!)), 0),
      ),
    inDual = (v: readonly number[]) =>
      r.generator.every((g) => F.hermitianInnerProduct(v, g) === 0),
    all = Array.from({ length: n }, (_, i) => i),
    scope = 'exact-finite-binary-extension-Hermitian-code-distance-by-support-kernels' as const;
  if (contained && dimension! < 0) throw new Error('Dual containment dimension invariant');
  type Witness = { support: number[]; coefficientVector: number[]; word: number[] };
  const state: {
      tests: number;
      exhausted: boolean;
      classical: Witness | null;
      logical: Witness | null;
    } = { tests: 0, exhausted: false, classical: null, logical: null },
    counts: number[] = [];
  const needLogical = contained && dimension! > 0;
  function done() {
    return state.classical !== null && (!needLogical || state.logical !== null);
  }
  for (let w = 1; w <= n; w++) {
    const before = state.tests;
    function visit(start: number, selected: number[]) {
      if (selected.length === w) {
        if (state.tests === r.maxSupportTests) {
          state.exhausted = true;
          return;
        }
        state.tests++;
        const selectedSet = new Set(selected),
          constraints = all
            .filter((j) => !selectedSet.has(j))
            .map((j) => r.generator.map((row) => row[j]!)),
          kernel = nullspace(constraints, k).basis;
        for (const coefficient of kernel) {
          const v = word(coefficient),
            actual = weight(v);
          if (actual === 0 || actual > w) throw new Error('Complement kernel witness invariant');
          if (state.classical === null) {
            if (actual !== w) throw new Error('Earlier classical support unexpectedly missed');
            state.classical = { support: [...selected], coefficientVector: coefficient, word: v };
          }
          if (needLogical && state.logical === null && !inDual(v)) {
            if (actual !== w) throw new Error('Earlier logical support unexpectedly missed');
            state.logical = { support: [...selected], coefficientVector: coefficient, word: v };
          }
          if (done()) return;
        }
        return;
      }
      for (let j = start; j <= n - (w - selected.length); j++) {
        selected.push(j);
        visit(j + 1, selected);
        selected.pop();
        if (done() || Boolean(state.exhausted)) return;
      }
    }
    visit(0, []);
    counts.push(state.tests - before);
    if (state.exhausted)
      return {
        status: 'Hermitian-support-distance-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    if (done()) break;
  }
  if (!state.classical || (needLogical && !state.logical))
    throw new Error('Complete support search failed to find required witness');
  const cd = weight(state.classical.word),
    qd = state.logical === null ? null : weight(state.logical.word);
  return {
    status: 'certified-binary-extension-Hermitian-support-distances' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, dual, contained, state.classical, state.logical, counts]))
        .digest('hex'),
      fieldOrder: q,
      quantumAlphabet: 2 ** (r.field.degree / 2),
      length: n,
      classicalDimension: k,
      hermitianDualBasis: dual,
      hermitianDualContaining: contained,
      quantumDimension: dimension,
      exactClassicalDistance: cd,
      exactQuantumDistance: qd,
      classicalWitness: state.classical,
      logicalWitness: state.logical,
      pureToQuantumDistance: qd !== null && qd === cd,
      supportTests: state.tests,
      supportTestsByWeight: counts,
      hardwareFaultRateEstablished: false as const,
    },
  };
}
