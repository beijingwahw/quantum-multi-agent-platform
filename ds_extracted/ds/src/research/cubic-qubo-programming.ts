import { createHash } from 'node:crypto';
import {
  quadratizeCubicBoolean,
  type CubicBooleanQuadratizationRequest,
} from './cubic-boolean-quadratization.js';
export interface CubicQuboProgrammingRequest {
  readonly reduction: CubicBooleanQuadratizationRequest;
  readonly reductionDigest: string;
  readonly scaleNumerator: number;
  readonly scaleDenominator: number;
  readonly maxAbsLinear: number;
  readonly maxAbsQuadratic: number;
}
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const abs = (n: bigint) => (n < 0n ? -n : n);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const key = (a: readonly number[]) => a.join(',');
function evenRound(n: bigint, d: bigint) {
  const sign = n < 0n ? -1n : 1n,
    a = abs(n),
    q = a / d,
    rem = a % d;
  return sign * (2n * rem > d || (2n * rem === d && (q & 1n) === 1n) ? q + 1n : q);
}
/** Quantize the exact cubic reduction into declared integer programming
 * units without clipping. Independently re-evaluate each auxiliary's
 * conditional energy difference after rounding, and symbolically aggregate
 * valid-subspace residuals after substituting every product bit. */
export function quantizeCubicQuboProgramming(input: CubicQuboProgrammingRequest) {
  const r = structuredClone(input);
  return programReduction(r, quadratizeCubicBoolean(r.reduction));
}
function programReduction(
  r: CubicQuboProgrammingRequest,
  a: ReturnType<typeof quadratizeCubicBoolean>,
) {
  if (
    r.reductionDigest !== a.contextDigest ||
    ![r.scaleNumerator, r.scaleDenominator, r.maxAbsLinear, r.maxAbsQuadratic].every(pos)
  )
    throw new RangeError('Invalid bound cubic QUBO programming request');
  const p = BigInt(r.scaleNumerator),
    q = BigInt(r.scaleDenominator),
    n = a.logicalVariables;
  const aux = new Map(a.auxiliaries.map((y) => [y.index, y.pair])),
    residual = new Map<string, bigint>(),
    programmed: Array<{ variables: readonly number[]; coefficient: bigint }> = [];
  let rangeAdmitted = true;
  const constant = a.quadraticTerms.find((t) => t.variables.length === 0)?.coefficient ?? '0';
  for (const t of a.quadraticTerms) {
    if (t.variables.length === 0) continue; // exact scalar offset is not programmed
    const original = BigInt(t.coefficient),
      value = evenRound(original * p, q);
    if (abs(value) > BigInt(t.variables.length === 1 ? r.maxAbsLinear : r.maxAbsQuadratic))
      rangeAdmitted = false;
    programmed.push({ variables: t.variables, coefficient: value });
    const support = [...new Set(t.variables.flatMap((i) => (i < n ? [i] : aux.get(i)!)))].sort(
        (x, y) => x - y,
      ),
      k = key(support),
      err = value * q - original * p;
    residual.set(k, (residual.get(k) ?? 0n) + err);
  }
  const margins = a.auxiliaries.map((y) => {
    let bias = 0n;
    const couplings = new Map<number, bigint>();
    for (const t of programmed)
      if (t.variables.includes(y.index)) {
        if (t.variables.length === 1) bias += t.coefficient;
        else {
          const j = t.variables.find((v) => v !== y.index);
          if (j === undefined || j >= n) throw new Error('Unexpected auxiliary coupling scope');
          couplings.set(j, (couplings.get(j) ?? 0n) + t.coefficient);
        }
      }
    const [i, j] = y.pair;
    let posOther = 0n,
      negOther = 0n;
    for (const [v, c] of couplings)
      if (v !== i && v !== j) {
        posOther += max(0n, c);
        negOther += min(0n, c);
      }
    const ci = couplings.get(i!) ?? 0n,
      cj = couplings.get(j!) ?? 0n,
      margins = [
        bias + negOther,
        bias + ci + negOther,
        bias + cj + negOther,
        -(bias + ci + cj + posOther),
      ],
      minimum = margins.reduce(min, margins[0]!);
    return {
      auxiliary: y.index,
      pair: y.pair,
      minimumCorrectAuxiliaryMargin: minimum.toString(),
      strictlyPreserved: minimum > 0n,
    };
  });
  let positive = 0n,
    negative = 0n;
  for (const v of residual.values()) {
    positive += max(0n, v);
    negative += min(0n, v);
  }
  const error = max(positive, -negative),
    strict = margins.every((m) => m.strictlyPreserved);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    originalObjectiveDigest: a.originalObjectiveDigest,
    reductionDigest: a.contextDigest,
    rangeAdmitted,
    strictAuxiliariesPreserved: strict,
    admitted: rangeAdmitted && strict,
    auxiliaryMargins: margins,
    programmedTerms: programmed.map((t) => ({
      variables: t.variables,
      coefficient: t.coefficient.toString(),
    })),
    exactUnprogrammedConstant: {
      numerator: (BigInt(constant) * p).toString(),
      denominator: q.toString(),
    },
    validSubspaceResidualBound: { numerator: error.toString(), denominator: q.toString() },
    originalEnergyUnitResidualBound: { numerator: error.toString(), denominator: p.toString() },
    residualTerms: [...residual]
      .filter(([_k, v]) => v !== 0n)
      .map(([k, v]) => ({
        variables: k.split(',').map(Number),
        numerator: v.toString(),
        denominator: q.toString(),
      })),
    scope: 'declared-integer-programming-valid-subspace-and-auxiliary-margin' as const,
    hardwareExecutionOrGlobalOptimumProved: false as const,
  };
}

export interface CubicQuboScaleGridRequest extends Omit<
  CubicQuboProgrammingRequest,
  'scaleNumerator'
> {
  readonly minimumNumerator: number;
  readonly maximumNumerator: number;
  readonly maxProgramCandidates: number;
  readonly maxProgrammingWork: number;
}
/** Exact nearest-even range pruning, then complete admitted scale-grid
 * census. Auxiliary margins after rounding need not vary monotonically,
 * so every remaining numerator is independently evaluated. Select minimum
 * original-energy residual envelope; ties prefer the larger scale. */
export function optimizeCubicQuboProgrammingScale(input: CubicQuboScaleGridRequest) {
  const r = structuredClone(input),
    a = quadratizeCubicBoolean(r.reduction);
  if (
    r.reductionDigest !== a.contextDigest ||
    ![
      r.minimumNumerator,
      r.maximumNumerator,
      r.scaleDenominator,
      r.maxAbsLinear,
      r.maxAbsQuadratic,
      r.maxProgramCandidates,
      r.maxProgrammingWork,
    ].every(pos) ||
    r.minimumNumerator > r.maximumNumerator ||
    r.maxProgramCandidates > 20000 ||
    r.maxProgrammingWork > 20000000
  )
    throw new RangeError('Invalid bounded cubic programming scale grid');
  let rangeUpper = BigInt(r.maximumNumerator);
  const q = BigInt(r.scaleDenominator);
  for (const t of a.quadraticTerms) {
    if (t.variables.length === 0) continue;
    const coefficient = abs(BigInt(t.coefficient)),
      cap = BigInt(t.variables.length === 1 ? r.maxAbsLinear : r.maxAbsQuadratic);
    if (coefficient === 0n) continue;
    const threshold = (2n * cap + 1n) * q,
      denominator = 2n * coefficient;
    let upper = threshold / denominator;
    if (threshold % denominator === 0n && (cap & 1n) !== 0n) upper--;
    rangeUpper = min(rangeUpper, upper);
  }
  const count = max(0n, rangeUpper - BigInt(r.minimumNumerator) + 1n),
    work = count * BigInt((a.quadraticTerms.length + 1) * (a.auxiliaries.length + 1));
  if (count > BigInt(r.maxProgramCandidates) || work > BigInt(r.maxProgrammingWork))
    throw new RangeError('Cubic programming scale census budget exhausted');
  let best: ReturnType<typeof programReduction> | null = null,
    bestNumerator: number | null = null,
    admitted = 0;
  for (let i = BigInt(r.minimumNumerator); i <= rangeUpper; i++) {
    const result = programReduction({ ...r, scaleNumerator: Number(i) }, a);
    if (!result.rangeAdmitted) throw new Error('Exact scale range bound failed replay');
    if (!result.admitted) continue;
    admitted++;
    const x = result.originalEnergyUnitResidualBound,
      y = best?.originalEnergyUnitResidualBound;
    if (
      y === undefined ||
      BigInt(x.numerator) * BigInt(y.denominator) <= BigInt(y.numerator) * BigInt(x.denominator)
    ) {
      best = result;
      bestNumerator = Number(i);
    }
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    reductionDigest: a.contextDigest,
    status:
      best === null
        ? ('no-strictly-admitted-scale' as const)
        : ('minimum-residual-bound-on-declared-grid' as const),
    rangeMaximumNumerator: rangeUpper.toString(),
    rangePruned: (BigInt(r.maximumNumerator) - BigInt(r.minimumNumerator) + 1n - count).toString(),
    evaluated: Number(count),
    admitted,
    programmingWork: work.toString(),
    selectedNumerator: bestNumerator,
    selected: best,
    scope: 'finite-exact-nearest-even-programming-scale-grid' as const,
    hardwareAdvantageOrGlobalOptimumProved: false as const,
  };
}
