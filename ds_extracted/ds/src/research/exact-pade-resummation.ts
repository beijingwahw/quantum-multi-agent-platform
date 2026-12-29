import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational } from './quasidegenerate-effective-hamiltonian.js';

export interface ExactPadeRequest {
  readonly coefficients: readonly EffectiveHamiltonianRational[];
  readonly denominatorDegree: number;
  readonly evaluationPoint: EffectiveHamiltonianRational;
  readonly maxIntegerBits?: number;
}
/** Small exact Padé baseline motivated by the series-resummation discussion in
 * arXiv:2612.41250v1. A coefficient fit and a nonzero denominator at one point
 * are not convergence or accuracy certificates. Singular matching systems
 * reduce denominator degree explicitly; poles never become silent Taylor fallbacks. */
export function certifyExactPadeResummation(o: ExactPadeRequest) {
  const k = o.coefficients.length - 1,
    requested = o.denominatorDegree;
  if (
    k < 2 ||
    k > 16 ||
    !Number.isSafeInteger(requested) ||
    requested < 1 ||
    requested > Math.min(8, Math.floor(k / 2))
  )
    throw new RangeError('Invalid bounded Pade degrees');
  const A = boundedComplexRational(o.maxIntegerBits ?? 4096),
    { f, add, sub, mul, neg } = A,
    z = f(0n),
    one = f(1n);
  const parse = (x: EffectiveHamiltonianRational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const a = o.coefficients.map(parse),
    x = parse(o.evaluationPoint);
  const div = (a: R, b: R) => {
    if (!b.n) throw new RangeError('Exact Pade denominator is zero');
    return b.n < 0n ? f(-a.n * b.d, a.d * -b.n) : f(a.n * b.d, a.d * b.n);
  };
  const at = (j: number) => a[j] ?? z;
  const solve = (m: number): R[] | null => {
    const l = k - m;
    const augmented = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m + 1 }, (_, j) => (j === m ? neg(at(l + i + 1)) : at(l + i - j))),
    );
    for (let c = 0; c < m; c++) {
      const p = augmented.findIndex((row, i) => i >= c && row[c]!.n !== 0n);
      if (p < 0) return null;
      [augmented[c], augmented[p]] = [augmented[p]!, augmented[c]!];
      const v = augmented[c]![c]!;
      for (let j = c; j <= m; j++) augmented[c]![j] = div(augmented[c]![j]!, v);
      for (let r = 0; r < m; r++)
        if (r !== c) {
          const b = augmented[r]![c]!;
          for (let j = c; j <= m; j++)
            augmented[r]![j] = sub(augmented[r]![j]!, mul(b, augmented[c]![j]!));
        }
    }
    return [one, ...augmented.map((row) => row[m]!)];
  };
  let m = requested,
    q: R[] | null = null;
  const singularDegrees: number[] = [];
  for (; m > 0; m--) {
    q = solve(m);
    if (q !== null) break;
    singularDegrees.push(m);
  }
  q ??= [one];
  const l = k - m,
    p = Array.from({ length: l + 1 }, (_, i) =>
      q.reduce((s, v, j) => add(s, mul(v, at(i - j))), z),
    );
  for (let i = 0; i <= k; i++) {
    const residual = sub(
      q.reduce((s, v, j) => add(s, mul(v, at(i - j))), z),
      p[i] ?? z,
    );
    if (residual.n !== 0n) throw new Error('Exact Pade coefficient identity failed');
  }
  const evaluate = (c: R[]) => c.reduceRight((s, v) => add(mul(s, x), v), z);
  const den = evaluate(q),
    num = evaluate(p),
    taylor = evaluate(a),
    pole = den.n === 0n;
  return {
    requestedDenominatorDegree: requested,
    selectedDenominatorDegree: m,
    selectedNumeratorDegree: l,
    actualNumeratorDegree: p.findLastIndex((x) => x.n !== 0n),
    actualDenominatorDegree: q.findLastIndex((x) => x.n !== 0n),
    singularDegrees,
    numeratorCoefficients: p.map(ser),
    denominatorCoefficients: q.map(ser),
    matchedSeriesThroughOrder: k,
    evaluationPoint: ser(x),
    evaluatedNumerator: ser(num),
    evaluatedDenominator: ser(den),
    value: pole ? null : ser(div(num, den)),
    taylorValue: ser(taylor),
    poleAtEvaluationPoint: pole,
    seriesConvergenceCertified: false as const,
    approximationAccuracyCertified: false as const,
  };
}
