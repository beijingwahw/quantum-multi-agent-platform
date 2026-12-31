import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import type {
  CanonicalGeneratorCovarianceRequest,
  certifyCanonicalGeneratorCovariance,
} from './canonical-generator-covariance.js';

type Evidence = ReturnType<typeof certifyCanonicalGeneratorCovariance>;
type Grid = GaussianRational[][];
export interface CanonicalGeneratorCovarianceReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}

/** Verify the canonical gauge via vanishing residual contraction, then verify
 * covariance using componentwise conjugation superoperator products.
 * Does not invoke the canonical-generator producer. */
export function verifyCanonicalGeneratorCovariance(
  r: CanonicalGeneratorCovarianceRequest,
  evidence: Evidence,
): CanonicalGeneratorCovarianceReplayReport {
  try {
    const d = r.dimension,
      n = d * d;
    if (
      !Number.isSafeInteger(d) ||
      d < 2 ||
      d > 4 ||
      r.generatorImages.length !== n ||
      r.unitaryGenerators.length < 1 ||
      r.unitaryGenerators.length > 16 ||
      evidence.canonicalDissipatorImages.length !== n
    )
      throw new RangeError('Invalid finite generator replay dimensions');
    const a = boundedComplexRational(r.maxRationalBits);
    const matrix = (input: ReadonlyArray<readonly GaussianRationalInput[]>): Grid => {
      if (input.length !== d || input.some((row) => row.length !== d))
        throw new RangeError('Invalid finite generator replay matrix');
      return input.map((row) => row.map(a.pc));
    };
    const eq = (x: GaussianRational, y: GaussianRational) =>
      a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
    const sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n));
    const sum = (count: number, fn: (i: number) => GaussianRational) => {
      let s = a.zero;
      for (let i = 0; i < count; i++) s = a.cadd(s, fn(i));
      return s;
    };
    const h = matrix(evidence.canonicalHamiltonian),
      l = r.generatorImages.map(matrix),
      dissipator = evidence.canonicalDissipatorImages.map(matrix);
    if (
      !eq(
        sum(d, (i) => h[i]![i]!),
        a.zero,
      )
    )
      throw new Error('Canonical Hamiltonian not traceless');
    const minusI = { re: a.f(0n), im: a.f(-1n) };
    const coherent: Grid[] = [];
    for (let p = 0; p < d; p++)
      for (let q = 0; q < d; q++) {
        const v = l[p * d + q]!;
        if (
          !eq(
            sum(d, (i) => v[i]![i]!),
            a.zero,
          )
        )
          throw new Error('Generator not trace annihilating');
        const row: Grid = [];
        for (let i = 0; i < d; i++) {
          row.push([]);
          for (let j = 0; j < d; j++) {
            if (!eq(h[i]![j]!, a.conj(h[j]![i]!)) || !eq(v[i]![j]!, a.conj(l[q * d + p]![j]![i]!)))
              throw new Error('Generator or Hamiltonian not Hermiticity preserving');
            const c = a.cmul(
              minusI,
              sub(j === q ? h[i]![p]! : a.zero, i === p ? h[q]![j]! : a.zero),
            );
            row[i]!.push(c);
            if (!eq(a.cadd(c, dissipator[p * d + q]![i]![j]!), v[i]![j]!))
              throw new Error('Coherent plus dissipative component mismatch');
          }
        }
        coherent.push(row);
      }
    // For D in the canonical traceless gauge, sum_{jk}[E_jk,D(E_kj)] = 0.
    // Its component form is the difference of these two independent contractions.
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) {
        const left = sum(d, (k) => dissipator[k * d + i]![k]![j]!);
        const right = sum(d, (k) => dissipator[j * d + k]![i]![k]!);
        if (!eq(left, right)) throw new Error('Residual dissipator violates canonical gauge');
      }
    const ids = new Set<string>();
    if (evidence.checks.length !== r.unitaryGenerators.length)
      throw new Error('Covariance check population mismatch');
    let all = true;
    for (let g = 0; g < r.unitaryGenerators.length; g++) {
      const { id, matrix: input } = r.unitaryGenerators[g]!;
      if (!id || ids.has(id)) throw new Error('Invalid symmetry identity');
      ids.add(id);
      const u = matrix(input);
      for (let i = 0; i < d; i++)
        for (let j = 0; j < d; j++)
          if (
            !eq(
              sum(d, (k) => a.cmul(a.conj(u[k]![i]!), u[k]![j]!)),
              i === j ? a.one : a.zero,
            )
          )
            throw new Error('Symmetry not exactly unitary');
      // S_{ij,pq}=U_ip conjugate(U_jq). Compare L S and S L directly.
      const s = (ij: number, pq: number) =>
        a.cmul(u[Math.floor(ij / d)]![Math.floor(pq / d)]!, a.conj(u[ij % d]![pq % d]!));
      const first = (maps: Grid[]) => {
        const at = (ij: number, pq: number) => maps[pq]![Math.floor(ij / d)]![ij % d]!;
        for (let p = 0; p < n; p++)
          for (let i = 0; i < n; i++)
            if (
              !eq(
                sum(n, (k) => a.cmul(at(i, k), s(k, p))),
                sum(n, (k) => a.cmul(s(i, k), at(k, p))),
              )
            )
              return p;
        return null;
      };
      const full = first(l),
        c = first(coherent),
        dis = first(dissipator),
        check = evidence.checks[g]!;
      if (
        check.id !== id ||
        check.firstFullMismatch !== full ||
        check.firstHamiltonianMismatch !== c ||
        check.firstDissipatorMismatch !== dis ||
        check.fullCovariant !== (full === null) ||
        check.hamiltonianCovariant !== (c === null) ||
        check.dissipatorCovariant !== (dis === null) ||
        (full === null) !== (c === null && dis === null)
      )
        throw new Error('Covariance witness mismatch');
      all &&= full === null;
    }
    if (
      evidence.covariantUnderDeclaredGenerators !== all ||
      !Object.is(
        evidence.scope,
        'exact-single-time-local-generator-covariance-not-cp-divisibility-or-microscopic-model',
      )
    )
      throw new Error('Canonical covariance conclusion or scope mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
