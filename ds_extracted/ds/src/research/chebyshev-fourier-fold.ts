import { createHash } from 'node:crypto';
import {
  planShiftedFourierInterpolation,
  type FourierTurn,
} from './shifted-fourier-interpolation.js';
/** Sparse real or complex multivariate Chebyshev coefficients -> shifted
 * Fourier coefficients plus exact mirror-fold circuit, arXiv:2511.15674v2 Eq.15.
 * Does not assume loading the coefficient state is free. */
export interface ChebyshevFoldRequest {
  readonly contextId: string;
  readonly gridQubits: readonly number[];
  readonly degreeCap: readonly number[];
  readonly coefficients: ReadonlyArray<{
    readonly degrees: readonly number[];
    readonly realNumerator: number;
    readonly imagNumerator: number;
  }>;
  readonly coefficientDenominator: number;
  readonly maximumPhaseExponent: readonly number[];
  readonly maximumStateNormError: FourierTurn;
  readonly maximumExpandedTerms: number;
  readonly maxIntegerBits: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export function planChebyshevFourierFold(r: ChebyshevFoldRequest) {
  const d = r.gridQubits.length;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !isArray(r.gridQubits) ||
    !isArray(r.degreeCap) ||
    !isArray(r.maximumPhaseExponent) ||
    d < 1 ||
    d > 8 ||
    r.degreeCap.length !== d ||
    r.maximumPhaseExponent.length !== d ||
    !pos(r.coefficientDenominator) ||
    !pos(r.maximumExpandedTerms) ||
    r.maximumExpandedTerms > 65536 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536 ||
    !isArray(r.coefficients) ||
    r.coefficients.length < 1 ||
    r.coefficients.length > 4096
  )
    throw new RangeError('Invalid bounded Chebyshev fold model');
  const check = (v: bigint) => {
    if (abs(v).toString(2).length > r.maxIntegerBits)
      throw new RangeError('Chebyshev integer budget exceeded');
    return v;
  };
  let outputGridPoints = 1n;
  const axes = Array.from(r.gridQubits, (n, i) => {
    const degree = r.degreeCap[i]!,
      cut = r.maximumPhaseExponent[i]!;
    if (
      !pos(n) ||
      n > 63 ||
      !Number.isSafeInteger(degree) ||
      degree < 0 ||
      degree >= 2 ** Math.min(n, 30) ||
      !pos(cut) ||
      cut > n + 1
    )
      throw new RangeError('Degree cap outside unaliased Chebyshev grid');
    outputGridPoints = check(outputGridPoints * (1n << BigInt(n)));
    let mode = 0;
    while (2 ** mode < degree + 1) mode++;
    const J = 2 ** mode;
    return {
      gridQubits: n + 1,
      modeQubits: mode + 1,
      waveNumberShift: { numerator: -J, denominator: 1 },
      gridShift: { numerator: 1, denominator: 2 },
      maximumPhaseExponent: cut,
    };
  });
  const seen = new Set<string>(),
    coeff: Array<{ modes: number[]; realNumerator: string; imagNumerator: string }> = [];
  const scale = 1n << BigInt(d),
    den = check(BigInt(r.coefficientDenominator) * scale);
  let normNumerator = 0n;
  for (const c of r.coefficients) {
    const raw: unknown = c;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !isArray(c.degrees) ||
      c.degrees.length !== d ||
      !Array.from(c.degrees).every(
        (v, i) => Number.isSafeInteger(v) && v >= 0 && v <= r.degreeCap[i]!,
      ) ||
      !Number.isSafeInteger(c.realNumerator) ||
      !Number.isSafeInteger(c.imagNumerator)
    )
      throw new RangeError('Invalid sparse Chebyshev coefficient');
    const key = c.degrees.join(',');
    if (seen.has(key)) throw new RangeError('Duplicate Chebyshev coefficient');
    seen.add(key);
    if (c.realNumerator === 0 && c.imagNumerator === 0) continue;
    const nonzero = c.degrees.filter((k) => k !== 0).length,
      expansion = 2 ** nonzero;
    if (coeff.length + expansion > r.maximumExpandedTerms)
      throw new RangeError('Chebyshev expansion work budget exceeded');
    const factor = scale / BigInt(expansion),
      re = check(BigInt(c.realNumerator) * factor),
      im = check(BigInt(c.imagNumerator) * factor);
    normNumerator = check(normNumerator + BigInt(expansion) * (re * re + im * im));
    const modes = Array<number>(d).fill(0);
    const visit = (i: number) => {
      if (i === d) {
        coeff.push({
          modes: [...modes],
          realNumerator: re.toString(),
          imagNumerator: im.toString(),
        });
        return;
      }
      const k = c.degrees[i]!,
        shift = -axes[i]!.waveNumberShift.numerator;
      modes[i] = shift + k;
      visit(i + 1);
      if (k !== 0) {
        modes[i] = shift - k;
        visit(i + 1);
      }
    };
    visit(0);
  }
  if (normNumerator === 0n) throw new RangeError('Zero Chebyshev coefficient state');
  const plan = planShiftedFourierInterpolation({
    contextId: r.contextId,
    axes,
    maximumStateNormError: r.maximumStateNormError,
  });
  const folds = plan.axes.map((a) => ({
    redundantQubit: a.offset,
    controlledNots: Array.from({ length: a.gridQubits - 1 }, (_, j) => ({
      control: a.offset,
      target: a.offset + j + 1,
    })),
    finalHadamard: a.offset,
    dataQubits: a.outputBitsMostSignificantFirst.slice(1),
  }));
  const e = plan.stateNormErrorUpperBound,
    EN = BigInt(e.numerator),
    ED = BigInt(e.denominator);
  const leakage = EN * EN >= ED * ED ? frac(1n, 1n) : frac(EN * EN, ED * ED);
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          axes,
          coeff,
          denominator: den.toString(),
          planDigest: plan.contextDigest,
        }),
      )
      .digest('hex'),
    dimensions: d,
    totalDataQubits: qubitCount(r.gridQubits),
    coefficientLoadingRequired: true,
    expandedCoefficientCount: coeff.length,
    coefficientNumeratorDenominator: den.toString(),
    expandedCoefficients: coeff,
    coefficientNormSquared: frac(normNumerator, check(den * den)),
    unnormalizedTargetGridNormSquared: frac(
      check(normNumerator * outputGridPoints),
      check(den * den),
    ),
    fourierPlan: plan,
    folds,
    foldControlledNots: folds.reduce((s, a) => s + a.controlledNots.length, 0),
    ancillaZeroFailureUpperBound: leakage,
    scope: 'ideal-coefficient-loading-and-declared-gate-truncation' as const,
  };
}
const qubitCount = (ns: readonly number[]) => ns.reduce((sum, n) => sum + n, 0);
