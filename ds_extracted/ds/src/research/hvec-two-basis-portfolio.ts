import { createHash } from 'node:crypto';
import { compareHvecSameRawBudget, type HvecSameBudgetRequest } from './hvec-same-budget.js';
import type { HvecPauliSite } from './hvec-repetition-model.js';

export interface HvecTwoBasisPortfolioRequest {
  readonly noiseContextId: string;
  readonly homogeneousSite: Omit<HvecPauliSite, 'id'>;
  readonly candidateDistances: readonly number[];
  readonly totalRawExecutions: number;
  readonly xBasisExecutions: number;
  readonly maxPhysicalQubits: number;
  readonly maxControlledHadamardsPerRun: number;
  readonly confidenceFailure: HvecSameBudgetRequest['confidenceFailure'];
  readonly maxTotalAbsoluteObservableError: HvecSameBudgetRequest['maxTotalAbsoluteObservableError'];
  readonly maxDenominatorBits: number;
}
type Frac = { readonly numerator: string; readonly denominator: string };
const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
function cmp(a: Frac, b: Frac) {
  return BigInt(a.numerator) * BigInt(b.denominator) - BigInt(b.numerator) * BigInt(a.denominator);
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function split(r: HvecTwoBasisPortfolioRequest['confidenceFailure'], families: number) {
  if (
    !safe(r.numerator) ||
    !safe(r.denominator) ||
    r.numerator === 0 ||
    r.numerator >= r.denominator
  )
    throw new RangeError('Invalid portfolio confidence budget');
  const n = BigInt(r.numerator),
    d = BigInt(r.denominator) * BigInt(families),
    g = gcd(n, d);
  if (d / g > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Portfolio confidence denominator overflow');
  return { numerator: Number(n / g), denominator: Number(d / g) };
}
type Candidate = {
  readonly method: 'conventional-repetition' | 'hvec';
  readonly distance: number;
  readonly modelDigest: string;
  readonly totalQubits: number;
  readonly controlledHadamardsPerRun: number;
  readonly xErrorUpper: Frac | null;
  readonly zErrorUpper: Frac | null;
  readonly worstAxisErrorUpper: Frac | null;
  readonly resourceEligible: boolean;
  readonly eligible: boolean;
};
/** Fixed total shots across X and Z basis, exact finite portfolio enumeration,
 * and a shared candidate/axis confidence family. Conventional repetition
 * is optimized over every allowed odd distance, not held at a weak baseline.
 * The selection follows declared noise models before any observed outcomes. */
export function planHvecTwoBasisPortfolio(r: HvecTwoBasisPortfolioRequest) {
  const ds = [...r.candidateDistances].sort((a, b) => a - b);
  if (
    typeof r.noiseContextId !== 'string' ||
    !r.noiseContextId.trim() ||
    ds.length < 1 ||
    ds.length > 64 ||
    new Set(ds).size !== ds.length ||
    ds.some((d) => !safe(d) || d < 1 || d > 511 || d % 2 === 0) ||
    ds.reduce((a, d) => a + d * d, 0) > 1_000_000 ||
    !safe(r.totalRawExecutions) ||
    !safe(r.xBasisExecutions) ||
    r.xBasisExecutions < 1 ||
    r.xBasisExecutions >= r.totalRawExecutions
  )
    throw new RangeError('Invalid bounded H-VEC portfolio');
  const alpha = split(r.confidenceFailure, 2 * ds.length);
  const candidates: Candidate[] = [];
  for (const d of ds) {
    const model = {
      sites: Array.from({ length: d }, (_, i) => ({ ...r.homogeneousSite, id: 'q' + i })),
      phaseCorrection: true,
      maxDenominatorBits: r.maxDenominatorBits,
    };
    const common = {
      model,
      maxPhysicalQubits: r.maxPhysicalQubits,
      maxControlledHadamardsPerRun: r.maxControlledHadamardsPerRun,
      confidenceFailure: alpha,
      maxTotalAbsoluteObservableError: r.maxTotalAbsoluteObservableError,
    };
    const x = compareHvecSameRawBudget({
      ...common,
      logicalBasis: 'X',
      rawExecutions: r.xBasisExecutions,
    });
    const z = compareHvecSameRawBudget({
      ...common,
      logicalBasis: 'Z',
      rawExecutions: r.totalRawExecutions - r.xBasisExecutions,
    });
    for (const [method, a, b] of [
      ['conventional-repetition', x.baseline, z.baseline],
      ['hvec', x.hvec, z.hvec],
    ] as const) {
      const u = a.totalAbsoluteErrorUpper,
        v = b.totalAbsoluteErrorUpper;
      candidates.push({
        method,
        distance: d,
        modelDigest: x.modelDigest,
        totalQubits: a.dataQubits + a.controlQubits,
        controlledHadamardsPerRun: a.controlledHadamardsPerRun,
        xErrorUpper: u,
        zErrorUpper: v,
        worstAxisErrorUpper: u === null || v === null ? null : cmp(u, v) >= 0n ? u : v,
        resourceEligible: a.resourceEligible && b.resourceEligible,
        eligible: a.eligible && b.eligible,
      });
    }
  }
  function order(a: Candidate, b: Candidate) {
    const d = cmp(a.worstAxisErrorUpper!, b.worstAxisErrorUpper!);
    return d < 0n
      ? -1
      : d > 0n
        ? 1
        : a.totalQubits - b.totalQubits ||
          a.controlledHadamardsPerRun - b.controlledHadamardsPerRun ||
          a.distance - b.distance;
  }
  const eligible = candidates
    .filter((c) => c.eligible && c.worstAxisErrorUpper !== null)
    .sort(order);
  const finite = candidates
    .filter((c) => c.resourceEligible && c.worstAxisErrorUpper !== null)
    .sort(order);
  const frontier = finite.filter(
    (a) =>
      !finite.some(
        (b) =>
          b.totalQubits <= a.totalQubits &&
          b.controlledHadamardsPerRun <= a.controlledHadamardsPerRun &&
          cmp(b.worstAxisErrorUpper!, a.worstAxisErrorUpper!) <= 0n &&
          (b.totalQubits < a.totalQubits ||
            b.controlledHadamardsPerRun < a.controlledHadamardsPerRun ||
            cmp(b.worstAxisErrorUpper!, a.worstAxisErrorUpper!) < 0n),
      ),
  );
  return {
    portfolioDigest: createHash('sha256')
      .update(JSON.stringify({ ...r, candidateDistances: ds }))
      .digest('hex'),
    confidenceFamilyCount: 2 * ds.length,
    noiseContextId: r.noiseContextId,
    totalRawExecutions: r.totalRawExecutions,
    xBasisExecutions: r.xBasisExecutions,
    zBasisExecutions: r.totalRawExecutions - r.xBasisExecutions,
    perCandidateAxisConfidenceFailure: alpha,
    candidates,
    frontier,
    selected: eligible[0] ?? null,
    bestResourceFeasibleConventional:
      finite.find((x) => x.method === 'conventional-repetition') ?? null,
    bestResourceFeasibleHvec: finite.find((x) => x.method === 'hvec') ?? null,
    scope:
      'two-basis-declared-model-frozen-selection-equal-shot-resource-budgets-not-full-state-or-hardware-proof' as const,
  };
}
