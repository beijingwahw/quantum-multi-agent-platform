import { createHash } from 'node:crypto';
import { certifyExactPadeResummation } from './exact-pade-resummation.js';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';

export interface EffectiveHamiltonianRational {
  readonly numerator: string | number;
  readonly denominator: string | number;
}
export interface QuasidegenerateEffectiveHamiltonianOptions {
  readonly bareEnergies: readonly EffectiveHamiltonianRational[];
  readonly perturbation: ReadonlyArray<readonly EffectiveHamiltonianRational[]>;
  readonly targetBasis: readonly number[];
  readonly order: number;
  readonly couplingScale: EffectiveHamiltonianRational;
  /** Optional ideal constant-H evolution time in inverse energy units. */
  readonly evolutionTime?: EffectiveHamiltonianRational;
  /** Optional same-model rational candidate; Taylor remains the unmodified reference. */
  readonly padeDenominatorDegree?: number;
  readonly maxWork?: number;
  readonly maxIntegerBits?: number;
}
type Matrix = R[][];
/** Finite real-symmetric Van Vleck reference (arXiv:2612.41250v1, App. A,
 * Eqs. 20–21). This computes formal coefficients, then independently checks
 * the block and orthogonality equations and a residual at the requested scale.
 * A finite truncation is not a proof of convergence or eigenvector identity. */
export function certifyQuasidegenerateEffectiveHamiltonian(
  o: QuasidegenerateEffectiveHamiltonianOptions,
) {
  const n = o.bareEnergies.length,
    d = o.targetBasis.length,
    k = o.order,
    padeDegree = o.padeDenominatorDegree,
    maxWork = o.maxWork ?? 5_000_000;
  if (
    n < 2 ||
    n > 64 ||
    d < 1 ||
    d > 16 ||
    d > n ||
    !Number.isSafeInteger(k) ||
    k < 1 ||
    k > 8 ||
    (padeDegree !== undefined &&
      (!Number.isSafeInteger(padeDegree) || padeDegree < 1 || padeDegree > Math.floor(k / 2))) ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000 ||
    o.perturbation.length !== n ||
    o.perturbation.some((row) => row.length !== n)
  )
    throw new RangeError('Invalid bounded quasi-degenerate Hamiltonian context');
  // Recurrence, independent formal checks, polynomial evaluation and residual.
  const workUpper =
    6 * (k + 1) * n * n * d +
    8 * (k + 1) * (k + 1) * n * d * d +
    8 * (k + 1) * d * d +
    4 * n * d +
    (padeDegree === undefined
      ? 0
      : 16 * (n * d + d * d) * (padeDegree + 1) ** 4 + 6 * n * n * d + 8 * n * d * d);
  if (workUpper > maxWork) throw new RangeError('Quasi-degenerate Hamiltonian work bound exceeded');
  const A = boundedComplexRational(o.maxIntegerBits ?? 4096),
    { f, add, sub, mul, scale } = A;
  const z = f(0n),
    one = f(1n),
    parse = (x: EffectiveHamiltonianRational) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const abs = (x: R) => (x.n < 0n ? f(-x.n, x.d) : x);
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d;
  const div = (a: R, b: R) => {
    if (!b.n) throw new RangeError('Zero target/external bare energy separation');
    return b.n < 0n ? f(-a.n * b.d, a.d * -b.n) : f(a.n * b.d, a.d * b.n);
  };
  const matrix = (r: number, c: number, fn: (i: number, j: number) => R = () => z): Matrix =>
    Array.from({ length: r }, (_, i) => Array.from({ length: c }, (_, j) => fn(i, j)));
  const multiply = (a: Matrix, b: Matrix): Matrix =>
    matrix(a.length, b[0]!.length, (i, j) =>
      a[i]!.reduce((s, x, p) => add(s, mul(x, b[p]![j]!)), z),
    );
  const transpose = (a: Matrix) => matrix(a[0]!.length, a.length, (i, j) => a[j]![i]!);
  const plus = (a: Matrix, b: Matrix) =>
    matrix(a.length, a[0]!.length, (i, j) => add(a[i]![j]!, b[i]![j]!));
  const minus = (a: Matrix, b: Matrix) =>
    matrix(a.length, a[0]!.length, (i, j) => sub(a[i]![j]!, b[i]![j]!));
  const scaled = (a: Matrix, s: R) => a.map((row) => row.map((x) => mul(x, s)));
  const allZero = (a: Matrix) => a.every((row) => row.every((x) => x.n === 0n));
  const same = (a: Matrix, b: Matrix) => allZero(minus(a, b));
  const serialize = (a: Matrix) => a.map((row) => row.map(ser));
  const E = o.bareEnergies.map(parse),
    V = o.perturbation.map((row) => row.map(parse)),
    lambda = parse(o.couplingScale);
  if (!same(V, transpose(V))) throw new RangeError('Perturbation must be real symmetric');
  const D = [...o.targetBasis],
    targetPosition = new Map<number, number>();
  D.forEach((x, j) => {
    if (!Number.isSafeInteger(x) || x < 0 || x >= n || targetPosition.has(x))
      throw new RangeError('Invalid target basis census');
    targetPosition.set(x, j);
  });
  let minSeparation: R | null = null;
  for (const l of D)
    for (let m = 0; m < n; m++)
      if (!targetPosition.has(m)) {
        const gap = abs(sub(E[l]!, E[m]!));
        if (!gap.n) throw new RangeError('Zero target/external bare energy separation');
        if (minSeparation === null || cmp(gap, minSeparation) < 0n) minSeparation = gap;
      }
  const W: Matrix[] = [matrix(n, d, (i, j) => (i === D[j] ? one : z))],
    K: Matrix[] = [matrix(d, d, (i, j) => (i === j ? E[D[i]!]! : z))];
  for (let j = 1; j <= k; j++) {
    let M = multiply(V, W[j - 1]!);
    let normalized = matrix(d, d);
    for (let p = 1; p < j; p++) {
      M = minus(M, multiply(W[j - p]!, K[p]!));
      normalized = plus(normalized, multiply(transpose(W[j - p]!), W[p]!));
    }
    const w = matrix(n, d, (m, l) => {
      const pos = targetPosition.get(m);
      return pos === undefined
        ? div(M[m]![l]!, sub(E[D[l]!]!, E[m]!))
        : scale(normalized[pos]![l]!, -1n, 2n);
    });
    const h = matrix(d, d, (m, l) =>
      add(M[D[m]!]![l]!, mul(sub(E[D[m]!]!, E[D[l]!]!), w[D[m]!]![l]!)),
    );
    if (!same(h, transpose(h))) throw new Error('Non-Hermitian formal effective Hamiltonian');
    W.push(w);
    K.push(h);
  }
  const h0 = matrix(n, n, (i, j) => (i === j ? E[i]! : z)),
    identity = matrix(d, d, (i, j) => (i === j ? one : z));
  // Independently replay the polynomial identities, not merely the recurrence.
  for (let j = 0; j <= k; j++) {
    let orth = matrix(d, d),
      right = matrix(n, d);
    for (let p = 0; p <= j; p++) {
      orth = plus(orth, multiply(transpose(W[p]!), W[j - p]!));
      right = plus(right, multiply(W[p]!, K[j - p]!));
    }
    const left = j === 0 ? multiply(h0, W[0]!) : plus(multiply(h0, W[j]!), multiply(V, W[j - 1]!));
    if (!same(orth, j === 0 ? identity : matrix(d, d)) || !same(left, right))
      throw new Error('Exact formal block or orthogonality identity failed');
  }
  const evaluate = (coeff: Matrix[]) => {
    let value = coeff[k]!;
    for (let j = k - 1; j >= 0; j--) value = plus(scaled(value, lambda), coeff[j]!);
    return value;
  };
  const w = evaluate(W),
    h = evaluate(K),
    full = plus(h0, scaled(V, lambda));
  const time = o.evolutionTime === undefined ? null : parse(o.evolutionTime);
  if (time !== null && time.n < 0n) throw new RangeError('Negative ideal evolution time');
  const frobeniusSquared = (a: Matrix) =>
    a.reduce((sum, row) => row.reduce((s, x) => add(s, mul(x, x)), sum), z);
  function diagnose(w: Matrix, h: Matrix) {
    if (!same(h, transpose(h))) throw new Error('Non-Hermitian effective candidate');
    const gram = minus(multiply(transpose(w), w), identity);
    const residual = minus(multiply(full, w), multiply(w, h));
    const gramBound = gram.reduce((max, row) => {
      const s = row.reduce((sum, x) => add(sum, abs(x)), z);
      return cmp(s, max) > 0n ? s : max;
    }, z);
    const residualSquared = frobeniusSquared(residual),
      sigmaSquaredLower = sub(one, gramBound);
    // Each reduced eigenvalue is near some full eigenvalue when W has a
    // strictly positive smallest singular-value bound; no bijection follows.
    const eigenDistanceSquared =
      sigmaSquaredLower.n > 0n ? div(residualSquared, sigmaSquaredLower) : null;
    // Duhamel for intertwiners; translating to P at both endpoints accounts
    // for the dressed/bare mismatch. The direct P bound is tighter near t=0.
    const transport =
      time === null
        ? null
        : (() => {
            const P = W[0]!,
              basisDistanceSquared = frobeniusSquared(minus(w, P));
            const bareResidualSquared = frobeniusSquared(minus(multiply(full, P), multiply(P, h)));
            const t2 = mul(time, time),
              direct = mul(t2, bareResidualSquared);
            const dressed = add(
              scale(basisDistanceSquared, 8n),
              scale(mul(t2, residualSquared), 2n),
            );
            const bound = [direct, dressed, f(4n)].reduce((a, b) => (cmp(a, b) <= 0n ? a : b));
            return {
              time: ser(time),
              dressedToBareFrobeniusNormSquared: ser(basisDistanceSquared),
              directBareIntertwinerResidualSquared: ser(bareResidualSquared),
              directBareOperatorErrorSquaredUpper: ser(direct),
              dressedIntertwinerTranslatedOperatorErrorSquaredUpper: ser(dressed),
              bareEvolutionOperatorErrorSquaredUpper: ser(bound),
              idealBareInitialStatesOnly: true as const,
            };
          })();
    return {
      eigenDistanceSquared,
      output: {
        gramDefectOperatorNormUpper: ser(gramBound),
        blockResidualFrobeniusNormSquared: ser(residualSquared),
        eigenvalueDistanceSquaredUpper:
          eigenDistanceSquared === null ? null : ser(eigenDistanceSquared),
        ...(transport === null ? {} : { transport }),
      },
    };
  }
  const reference = diagnose(w, h);
  const resummation =
    padeDegree === undefined
      ? null
      : (() => {
          const poles: Array<{
              matrix: 'dressed-basis' | 'effective-Hamiltonian';
              row: number;
              column: number;
            }> = [],
            degreeHistogram = Array<number>(padeDegree + 1).fill(0);
          const approximate = (coeff: Matrix[], kind: 'dressed-basis' | 'effective-Hamiltonian') =>
            matrix(coeff[0]!.length, coeff[0]![0]!.length, (i, j) => {
              const entry = certifyExactPadeResummation({
                coefficients: coeff.map((c) => ser(c[i]![j]!)),
                denominatorDegree: padeDegree,
                evaluationPoint: ser(lambda),
                ...(o.maxIntegerBits === undefined ? {} : { maxIntegerBits: o.maxIntegerBits }),
              });
              degreeHistogram[entry.selectedDenominatorDegree]!++;
              if (entry.value === null) {
                poles.push({ matrix: kind, row: i, column: j });
                return z;
              }
              return parse(entry.value);
            });
          const meta = {
            requestedDenominatorDegree: padeDegree,
            selectedDegreeHistogram: degreeHistogram,
            poles,
            referenceTaylorRetained: true as const,
            seriesConvergenceCertified: false as const,
          };
          try {
            const rp = approximate(W, 'dressed-basis'),
              kp = approximate(K, 'effective-Hamiltonian');
            if (poles.length)
              return {
                ...meta,
                candidateAvailable: false as const,
                rejectionReason: 'pole-at-evaluation-point' as const,
              };
            const candidate = diagnose(rp, kp),
              distance = candidate.eigenDistanceSquared,
              base = reference.eigenDistanceSquared;
            return {
              ...meta,
              candidateAvailable: true as const,
              dressedBasis: serialize(rp),
              effectiveHamiltonian: serialize(kp),
              ...candidate.output,
              tighterEigenvalueProximityBound:
                distance !== null && (base === null || cmp(distance, base) < 0n),
            };
          } catch (error) {
            // A more complicated rational candidate can exhaust the bound
            // even when the verified Taylor path was representable. Retain
            // that valid reference and record explicit candidate refusal.
            if (error instanceof RangeError && error.message.includes('integer budget exceeded'))
              return {
                ...meta,
                candidateAvailable: false as const,
                rejectionReason: 'rational-budget' as const,
              };
            throw error;
          }
        })();

  const modelDigest = createHash('sha256')
    .update(JSON.stringify({ bare: E.map(ser), perturbation: serialize(V), targetBasis: D }))
    .digest('hex');
  return {
    modelDigest,
    targetBasis: D,
    order: k,
    couplingScale: ser(lambda),
    workUpper,
    minimumTargetExternalBareSeparation: minSeparation === null ? null : ser(minSeparation),
    dressedBasisCoefficients: W.map(serialize),
    effectiveHamiltonianCoefficients: K.map(serialize),
    dressedBasis: serialize(w),
    effectiveHamiltonian: serialize(h),
    formalBlockAndOrthogonalityVerifiedThroughOrder: k,
    ...reference.output,
    ...(resummation === null ? {} : { resummation }),
    eigenvalueProximityOnly: true as const,
    oneToOneEigenvalueMatchingCertified: false as const,
    perturbationSeriesConvergenceCertified: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
