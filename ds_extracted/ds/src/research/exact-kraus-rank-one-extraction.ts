import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';

/** Exact rank-one subtraction in a declared positive semidefinite process
 * matrix, based on arXiv:2612.26230v1 Appendix C. If v lies in range(A),
 * max c in A-c vv† >= 0 is 1/(v†x), Ax=v; otherwise c=0.
 * Sequential extraction is order-dependent and is not global SDP optimization,
 * nor by itself a trace-preserving physical process-tomography certificate. */
export interface ExactKrausExtractionRequest {
  readonly contextId: string;
  readonly basis: readonly string[];
  readonly chi: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly vector: readonly GaussianRationalInput[];
  }>;
  readonly maxRationalBits: number;
}
const arr = (x: unknown): boolean => Array.isArray(x);
const label = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 1024;
type RationalArithmetic = ReturnType<typeof boundedComplexRational>;
type C = GaussianRational;
const complexZero = (x: C) => x.re.n === 0n && x.im.n === 0n;
const complexEqual = (x: C, y: C) =>
  x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d;
const complexSubtract = (a: RationalArithmetic, x: C, y: C) =>
  a.cadd(x, { re: a.neg(y.re), im: a.neg(y.im) });
function complexDivide(a: RationalArithmetic, x: C, y: C) {
  const norm = a.norm(y);
  if (norm.n === 0n) throw new RangeError('Singular complex pivot');
  const t = a.cmul(x, a.conj(y)),
    scale = a.f(norm.d, norm.n);
  return { re: a.mul(t.re, scale), im: a.mul(t.im, scale) };
}
function checkPsd(a: RationalArithmetic, matrix: C[][]) {
  const n = matrix.length,
    m = matrix.map((row) => row.slice());
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (!complexEqual(m[i]![j]!, a.conj(m[j]![i]!)))
        throw new RangeError('Process matrix must be Hermitian');
  let rank = 0;
  for (let k = 0; k < n; k++) {
    if (m[k]![k]!.re.n < 0n) return { positive: false, rank };
    if (m[k]![k]!.re.n === 0n) {
      if (m[k]!.slice(k + 1).some((x) => !complexZero(x))) return { positive: false, rank };
      continue;
    }
    rank++;
    const pivot = m[k]![k]!;
    for (let i = k + 1; i < n; i++)
      for (let j = k + 1; j < n; j++)
        m[i]![j] = complexSubtract(
          a,
          m[i]![j]!,
          complexDivide(a, a.cmul(m[i]![k]!, m[k]![j]!), pivot),
        );
  }
  return { positive: true, rank };
}

export function extractExactKrausRankOne(r: ExactKrausExtractionRequest) {
  if (
    !label(r.contextId) ||
    !arr(r.basis) ||
    r.basis.length < 1 ||
    r.basis.length > 16 ||
    !Array.from(r.basis).every(label) ||
    new Set(r.basis).size !== r.basis.length ||
    !arr(r.chi) ||
    r.chi.length !== r.basis.length ||
    !arr(r.candidates) ||
    r.candidates.length < 1 ||
    r.candidates.length > 16
  )
    throw new RangeError('Invalid bounded process matrix extraction');
  const a = boundedComplexRational(r.maxRationalBits),
    n = r.basis.length;
  const z = complexZero,
    eq = complexEqual;
  const real = (x: SignedRational): C => ({ re: x, im: a.f(0n) });
  const sub = (x: C, y: C) => complexSubtract(a, x, y);
  const div = (x: C, y: C) => complexDivide(a, x, y);
  const mat = Array.from(r.chi, (row) => {
    if (!arr(row) || row.length !== n) throw new RangeError('Chi matrix must be square');
    return Array.from(row, a.pc);
  });
  function solve(matrix: C[][], v: C[]) {
    // Keep exact row transformations to witness any range inconsistency.
    const augmented = matrix.map((row, i) => [
      ...row,
      v[i]!,
      ...Array.from({ length: n }, (_, j) => (i === j ? a.one : a.zero)),
    ]);
    const pivots: number[] = [];
    let rank = 0;
    for (let col = 0; col < n; col++) {
      const pivot = augmented.findIndex((row, i) => i >= rank && !z(row[col]!));
      if (pivot < 0) continue;
      [augmented[rank], augmented[pivot]] = [augmented[pivot]!, augmented[rank]!];
      const denominator = augmented[rank]![col]!;
      augmented[rank] = augmented[rank]!.map((x) => div(x, denominator));
      for (let i = 0; i < n; i++)
        if (i !== rank && !z(augmented[i]![col]!)) {
          const multiple = augmented[i]![col]!;
          augmented[i] = augmented[i]!.map((x, j) =>
            sub(x, a.cmul(multiple, augmented[rank]![j]!)),
          );
        }
      pivots.push(col);
      rank++;
    }
    for (const row of augmented.slice(rank)) {
      if (!z(row[n]!)) {
        const witness = row.slice(n + 1).map(a.conj);
        const residual = matrix.map((row) =>
          row.reduce((s, x, j) => a.cadd(s, a.cmul(x, witness[j]!)), a.zero),
        );
        if (residual.some((x) => !z(x)) || z(a.dot(witness, v)))
          throw new Error('Invalid range inconsistency witness');
        return { x: null, witness };
      }
    }
    const x = Array.from({ length: n }, () => a.zero);
    for (const [i, col] of pivots.entries()) x[col] = augmented[i]![n]!;
    for (let i = 0; i < n; i++) {
      const dot = matrix[i]!.reduce((s, q, j) => a.cadd(s, a.cmul(q, x[j]!)), a.zero);
      if (!eq(dot, v[i]!)) throw new Error('Exact range solve replay failed');
    }
    return { x, witness: null };
  }
  const initial = checkPsd(a, mat);
  if (!initial.positive) throw new RangeError('Chi matrix is not positive semidefinite');
  const ids = new Set<string>();
  let residual = mat;
  const directions = Array.from(r.candidates, (candidate) => {
    const raw: unknown = candidate;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !label(candidate.id) ||
      ids.has(candidate.id) ||
      !arr(candidate.vector) ||
      candidate.vector.length !== n
    )
      throw new RangeError('Invalid or duplicate rank-one direction');
    ids.add(candidate.id);
    const v = Array.from(candidate.vector, a.pc);
    if (v.every(z)) throw new RangeError('Rank-one direction must be nonzero');
    return { id: candidate.id, v };
  });
  const extracted = directions.map(({ id, v }) => {
    const solution = solve(residual, v);
    let coefficient = a.f(0n),
      nullWitness: C[];
    if (solution.x === null) {
      nullWitness = solution.witness!;
    } else {
      const x = solution.x,
        quadratic = a.dot(v, x);
      if (quadratic.im.n !== 0n || quadratic.re.n <= 0n)
        throw new Error('Invalid PSD inverse quadratic form');
      coefficient = a.f(quadratic.re.d, quadratic.re.n);
      residual = residual.map((row, i) =>
        row.map((entry, j) => sub(entry, a.cmul(real(coefficient), a.cmul(v[i]!, a.conj(v[j]!))))),
      );
      nullWitness = x;
    }
    const proof = checkPsd(a, residual);
    const residualNull = residual.map((row) =>
      row.reduce((sum, q, j) => a.cadd(sum, a.cmul(q, nullWitness[j]!)), a.zero),
    );
    if (!proof.positive || residualNull.some((q) => !z(q)) || z(a.dot(v, nullWitness)))
      throw new Error('Rank-one maximality witness failed');
    return {
      id,
      coefficient: serializeSignedRational(coefficient),
      residualRank: proof.rank,
      maximalityNullWitness: nullWitness.map(a.serialize),
      inRange: solution.x !== null,
    };
  });
  const residualTrace = residual.reduce((sum, row, i) => a.add(sum, row[i]!.re), a.f(0n));
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.contextId,
          r.basis,
          mat.map((row) => row.map(a.serialize)),
          directions.map((d) => [d.id, d.v.map(a.serialize)]),
        ]),
      )
      .digest('hex'),
    initialRank: initial.rank,
    extracted,
    residual: residual.map((row) => row.map(a.serialize)),
    residualTrace: serializeSignedRational(residualTrace),
    residualPositiveSemidefinite: true as const,
    globalSdpOptimalityClaimed: false as const,
    tracePreservationClaimed: false as const,
  };
}

export interface SimultaneousKrausCertificateRequest extends ExactKrausExtractionRequest {
  readonly primalCoefficients: readonly GaussianRationalInput[];
  /** Nonnegative objective weights, expressed as real rationals. */
  readonly objectiveWeights: readonly GaussianRationalInput[];
  readonly dual: ReadonlyArray<readonly GaussianRationalInput[]>;
}
/** Exact primal/dual certificate for max sum_i w_i c_i subject to
 * A-sum_i c_i v_i v_i† >= 0 and c_i >= 0. A dual PSD Y with
 * v_i†Yv_i >= w_i gives upper bound Tr(AY). This proves global SDP
 * optimality only on an exact zero gap, not on a numerical tolerance. */
export function certifySimultaneousKrausExtraction(r: SimultaneousKrausCertificateRequest) {
  const n = r.basis.length,
    k = r.candidates.length;
  if (
    !label(r.contextId) ||
    !arr(r.basis) ||
    n < 1 ||
    n > 16 ||
    !Array.from(r.basis).every(label) ||
    new Set(r.basis).size !== n ||
    !arr(r.candidates) ||
    k < 1 ||
    k > 16 ||
    !arr(r.chi) ||
    r.chi.length !== n ||
    !arr(r.dual) ||
    r.dual.length !== n ||
    !arr(r.primalCoefficients) ||
    r.primalCoefficients.length !== k ||
    !arr(r.objectiveWeights) ||
    r.objectiveWeights.length !== k
  )
    throw new RangeError('Invalid bounded primal/dual process extraction');
  const a = boundedComplexRational(r.maxRationalBits);
  const matrix = (m: ReadonlyArray<readonly GaussianRationalInput[]>) =>
    Array.from(m, (row) => {
      if (!arr(row) || row.length !== n) throw new RangeError('Matrix must be square');
      return Array.from(row, a.pc);
    });
  const chi = matrix(r.chi),
    dual = matrix(r.dual);
  if (!checkPsd(a, chi).positive || !checkPsd(a, dual).positive)
    throw new RangeError('Primal input and dual matrix must be positive semidefinite');
  const realNonnegative = (x: GaussianRationalInput) => {
    const v = a.pc(x);
    if (v.im.n !== 0n || v.re.n < 0n)
      throw new RangeError('Coefficients and weights must be real nonnegative');
    return v.re;
  };
  const coefficients = Array.from(r.primalCoefficients, realNonnegative),
    weights = Array.from(r.objectiveWeights, realNonnegative);
  const ids = new Set<string>();
  const directions = r.candidates.map((c) => {
    const raw: unknown = c;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !label(c.id) ||
      ids.has(c.id) ||
      !arr(c.vector) ||
      c.vector.length !== n
    )
      throw new RangeError('Invalid or duplicate candidate');
    ids.add(c.id);
    const v = Array.from(c.vector, a.pc);
    if (v.every(complexZero)) throw new RangeError('Zero candidate direction');
    return v;
  });
  const matvec = (m: C[][], v: C[]) =>
    m.map((row) => row.reduce((s, x, j) => a.cadd(s, a.cmul(x, v[j]!)), a.zero));
  const traceProduct = (m: C[][], q: C[][]) => {
    let total = a.zero;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) total = a.cadd(total, a.cmul(m[i]![j]!, q[j]![i]!));
    if (total.im.n !== 0n) throw new Error('Hermitian trace product is not real');
    return total.re;
  };
  let residual = chi.map((row) => row.slice());
  let primal = a.f(0n),
    slackContribution = a.f(0n);
  const dualSlacks = directions.map((v, i) => {
    const value = a.dot(v, matvec(dual, v));
    if (value.im.n !== 0n) throw new Error('Dual quadratic form is not real');
    const slack = a.sub(value.re, weights[i]!);
    if (slack.n < 0n) throw new RangeError('Dual candidate constraint violated');
    const c = coefficients[i]!;
    primal = a.add(primal, a.mul(c, weights[i]!));
    slackContribution = a.add(slackContribution, a.mul(c, slack));
    residual = residual.map((row, j) =>
      row.map((entry, l) =>
        complexSubtract(a, entry, a.cmul({ re: c, im: a.f(0n) }, a.cmul(v[j]!, a.conj(v[l]!)))),
      ),
    );
    return serializeSignedRational(slack);
  });
  if (!checkPsd(a, residual).positive)
    throw new RangeError('Primal residual is not positive semidefinite');
  const upper = traceProduct(chi, dual),
    residualContribution = traceProduct(residual, dual),
    gap = a.sub(upper, primal);
  const check = a.add(residualContribution, slackContribution);
  if (gap.n < 0n || residualContribution.n < 0n || gap.n !== check.n || gap.d !== check.d)
    throw new Error('Primal-dual gap decomposition failed');
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.contextId,
          r.basis,
          chi.map((row) => row.map(a.serialize)),
          r.candidates.map((c, i) => [c.id, directions[i]!.map(a.serialize)]),
          coefficients.map(serializeSignedRational),
          weights.map(serializeSignedRational),
          dual.map((row) => row.map(a.serialize)),
        ]),
      )
      .digest('hex'),
    primalObjective: serializeSignedRational(primal),
    dualUpperBound: serializeSignedRational(upper),
    gap: serializeSignedRational(gap),
    globalSdpOptimalityProven: gap.n === 0n,
    residualTraceContribution: serializeSignedRational(residualContribution),
    coefficientSlackContribution: serializeSignedRational(slackContribution),
    dualSlacks,
    residual: residual.map((row) => row.map(a.serialize)),
    tracePreservationClaimed: false as const,
  };
}
