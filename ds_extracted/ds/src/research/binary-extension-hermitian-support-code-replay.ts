import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import type {
  certifyBinaryExtensionHermitianSupportCode,
  BinaryExtensionHermitianSupportCodeRequest,
} from './binary-extension-hermitian-support-code.js';
export type BinaryExtensionHermitianSupportCodeReport = ReturnType<
  typeof certifyBinaryExtensionHermitianSupportCode
>;
/** Independent support test via shortened-code dimensions. For support S,
 * dim(C shortened to S)=|S|-rank(conjugate(C^perp_H)|S);
 * dim(C^perp_H shortened to S)=|S|-rank(conjugate(C)|S).
 * Under dual containment, strict dimension difference proves a logical
 * witness exists without computing generator coefficient kernels. */
export function verifyBinaryExtensionHermitianSupportCode(
  input: BinaryExtensionHermitianSupportCodeRequest,
  claimed: BinaryExtensionHermitianSupportCodeReport,
  maxReplaySupportTests: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
    !safe(r.maxSupportTests, 1, 1_000_000) ||
    !safe(maxReplaySupportTests, 1, 1_000_000)
  )
    throw new RangeError('Invalid Hermitian support replay bounds');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  function rank(rows: ReadonlyArray<readonly number[]>, cols: readonly number[]) {
    const A = rows.map((row) => cols.map((j) => row[j]!));
    let i = 0;
    for (let j = 0; j < cols.length && i < A.length; j++) {
      let u = i;
      while (u < A.length && A[u]![j] === 0) u++;
      if (u === A.length) continue;
      [A[i], A[u]] = [A[u]!, A[i]!];
      const pivot = A[i]!,
        inv = F.inverse(pivot[j]!);
      // Clear below only with cross-multiplied pivot factor; no RREF/nullspace.
      for (let s = i + 1; s < A.length; s++) {
        const row = A[s]!,
          scale = F.multiply(row[j]!, inv);
        if (scale === 0) continue;
        for (let t = j; t < cols.length; t++) row[t] = F.add(row[t]!, F.multiply(scale, pivot[t]!));
      }
      i++;
    }
    return i;
  }
  const all = Array.from({ length: n }, (_, i) => i),
    dual = c.hermitianDualBasis;
  if (rank(r.generator, all) !== k) throw new RangeError('Generator row rank deficient');
  if (
    dual.length !== n - k ||
    dual.some((v) => v.length !== n || v.some((x) => !safe(x, 0, q - 1))) ||
    rank(dual, all) !== n - k ||
    dual.some((v) => r.generator.some((g) => F.hermitianInnerProduct(v, g) !== 0))
  )
    return mismatch('Hermitian dual basis not complete');
  const contained = rank([...r.generator, ...dual], all) === k,
    dimension = contained ? 2 * k - n : null,
    Pc = dual.map((v) => v.map(F.conjugate)),
    Pd = r.generator.map((v) => v.map(F.conjugate)),
    needLogical = contained && dimension! > 0,
    state: {
      tests: number;
      exhausted: boolean;
      classical: number[] | null;
      logical: number[] | null;
    } = { tests: 0, exhausted: false, classical: null, logical: null },
    counts: number[] = [];
  function done() {
    return state.classical !== null && (!needLogical || state.logical !== null);
  }
  for (let w = 1; w <= n; w++) {
    const before = state.tests;
    function walk(start: number, selected: number[]) {
      if (selected.length === w) {
        if (state.tests >= Math.min(r.maxSupportTests, maxReplaySupportTests)) {
          state.exhausted = true;
          return;
        }
        state.tests++;
        const dc = w - rank(Pc, selected);
        if (dc > 0 && state.classical === null) state.classical = [...selected];
        if (needLogical) {
          const dd = w - rank(Pd, selected);
          if (dd > dc) throw new Error('Shortened dual containment invariant');
          if (dc > dd && state.logical === null) state.logical = [...selected];
        }
        return;
      }
      for (let j = start; j <= n - (w - selected.length); j++) {
        selected.push(j);
        walk(j + 1, selected);
        selected.pop();
        if (done() || Boolean(state.exhausted)) return;
      }
    }
    walk(0, []);
    counts.push(state.tests - before);
    if (state.exhausted)
      return {
        status: 'Hermitian-shortened-dimension-replay-budget-exhausted' as const,
        certificate: null,
      };
    if (done()) break;
  }
  if (!state.classical || (needLogical && !state.logical))
    throw new Error('Complete shortened support proof invariant');
  const distance = state.classical.length,
    logicalDistance = state.logical?.length ?? null;
  type Witness = typeof c.classicalWitness;
  function witnessMatches(w: Witness, support: number[], logical: boolean) {
    if (
      JSON.stringify(w.support) !== JSON.stringify(support) ||
      w.coefficientVector.length !== k ||
      w.coefficientVector.some((x) => !safe(x, 0, q - 1)) ||
      w.word.length !== n ||
      w.word.some((x) => !safe(x, 0, q - 1))
    )
      return false;
    const word = Array.from({ length: n }, (_, j) =>
        w.coefficientVector.reduce((s, a, i) => F.add(s, F.multiply(a, r.generator[i]![j]!)), 0),
      ),
      positions = word.map((x, j) => (x === 0 ? -1 : j)).filter((x) => x >= 0);
    return (
      JSON.stringify(w.word) === JSON.stringify(word) &&
      JSON.stringify(support) === JSON.stringify(positions) &&
      (!logical || r.generator.some((g) => F.hermitianInnerProduct(word, g) !== 0))
    );
  }
  if (
    !witnessMatches(c.classicalWitness, state.classical, false) ||
    (state.logical === null
      ? c.logicalWitness !== null
      : c.logicalWitness === null || !witnessMatches(c.logicalWitness, state.logical, true))
  )
    return mismatch('classical or logical support witness differs');
  const digest = createHash('sha256')
    .update(JSON.stringify([r, dual, contained, c.classicalWitness, c.logicalWitness, counts]))
    .digest('hex');
  if (
    JSON.stringify([
      c.modelDigest,
      c.fieldOrder,
      c.quantumAlphabet,
      c.length,
      c.classicalDimension,
      c.hermitianDualContaining,
      c.quantumDimension,
      c.exactClassicalDistance,
      c.exactQuantumDistance,
      c.pureToQuantumDistance,
      c.supportTests,
      c.supportTestsByWeight,
      c.hardwareFaultRateEstablished,
    ]) !==
    JSON.stringify([
      digest,
      q,
      2 ** (r.field.degree / 2),
      n,
      k,
      contained,
      dimension,
      distance,
      logicalDistance,
      logicalDistance !== null && logicalDistance === distance,
      state.tests,
      counts,
      false,
    ])
  )
    return mismatch('shortened-code exact distance or support coverage differs');
  return {
    status: 'verified-binary-extension-Hermitian-support-distances' as const,
    certificate: {
      modelDigest: digest,
      exactClassicalDistance: distance,
      exactQuantumDistance: logicalDistance,
      quantumDimension: dimension,
      hermitianDualContaining: contained,
      supportTests: state.tests,
      pureToQuantumDistance: logicalDistance !== null && logicalDistance === distance,
    },
  };
}
