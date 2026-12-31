import {
  compareBudgetedQuotaQaoaAblation,
  type BudgetedQuotaQaoaAblationRequest,
} from './budgeted-quota-qaoa-ablation.js';

export interface PairedQuotaQaoaAblationRequest extends BudgetedQuotaQaoaAblationRequest {
  readonly pairedSeeds: readonly number[];
  readonly maxEnsembleEvaluations: number;
  readonly maxEnsembleShots: number;
  readonly maxEnsembleSimulatorWork: number;
  /** Optional explicit sampling assumption; no independence inferred from unique seeds. */
  readonly independentSeedSamplingDeclared?: boolean;
}

/** Exact two-sided conditional sign test on nonzero paired run differences.
 * Not a per-shot independence test and not a test of the mean difference. */
function signTest(positive: number, negative: number) {
  const n = positive + negative;
  if (n === 0) return { numerator: '1', denominator: '1' };
  const cutoff = Math.min(positive, negative),
    denominator = 1n << BigInt(n);
  let choose = 1n,
    total = 1n;
  for (let k = 1; k <= cutoff; k++) {
    choose = (choose * BigInt(n - k + 1)) / BigInt(k);
    total += choose;
  }
  const twice = 2n * total;
  return {
    numerator: (twice > denominator ? denominator : twice).toString(),
    denominator: denominator.toString(),
  };
}

/** Matched repeated simulator experiments with explicit total resource
 * reservation. Report all paired run differences and no selection of
 * favorable seeds. Statistical inference is conditional on a declaration. */
export async function comparePairedQuotaQaoaAblation(input: PairedQuotaQaoaAblationRequest) {
  const { optimizer, ...manifest } = input,
    r = structuredClone(manifest);
  const { signal, ...raw } = optimizer,
    cfg = structuredClone(raw);
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !safe(r.pairedSeeds.length, 2, 32) ||
    new Set(r.pairedSeeds).size !== r.pairedSeeds.length ||
    !Array.from(r.pairedSeeds).every((s) => safe(s, 0, 0xffffffff)) ||
    !safe(r.maxEnsembleEvaluations, 1, 1000000) ||
    !safe(r.maxEnsembleShots, 1, 1000000000) ||
    !safe(r.maxEnsembleSimulatorWork, 1, 2000000000) ||
    !safe(r.layers, 1, 16) ||
    !safe(cfg.maxEvaluations, 2, 100000) ||
    !safe(cfg.maxShots, 1, 100000000) ||
    !safe(cfg.shotsPerEvaluation, 1, 100000) ||
    !safe(cfg.validationPairs, 1, 1000) ||
    !safe(r.maxTotalSimulatorWork, 1, 100000000) ||
    !safe(r.baselineMaxSimulatorWork, 1, 20000000)
  )
    throw new RangeError('Invalid bounded paired quota ablation request');
  const n = r.problem.taskIds.length * r.problem.agentIds.length,
    dim = 2 ** n,
    pairs = r.pairedSeeds.length;
  const maxCalls = Math.min(cfg.maxEvaluations, Math.floor(cfg.maxShots / cfg.shotsPerEvaluation));
  const reservedEvaluations = 2 * pairs * maxCalls,
    reservedShots = reservedEvaluations * cfg.shotsPerEvaluation;
  const baselineReplayUpper =
    dim * r.layers * (n + 1) +
    dim * cfg.shotsPerEvaluation * cfg.validationPairs +
    dim * (n + r.problem.couplings.size + 1);
  const reservedWork =
    pairs * (r.maxTotalSimulatorWork + r.baselineMaxSimulatorWork + baselineReplayUpper);
  const scope =
    'paired-finite-simulator-runs-conditional-run-level-sign-test-not-shot-independence-or-advantage' as const;
  if (
    n < 1 ||
    n > 14 ||
    reservedEvaluations > r.maxEnsembleEvaluations ||
    reservedShots > r.maxEnsembleShots ||
    reservedWork > r.maxEnsembleSimulatorWork
  )
    return { status: 'ensemble-budget-exhausted' as const, scope, evidence: null };
  const results = [];
  let plus = 0,
    minus = 0,
    tie = 0,
    total = 0,
    baseline = 0,
    expanded = 0,
    charged = 0,
    evaluations = 0;
  for (const seed of r.pairedSeeds) {
    if (signal?.aborted) return { status: 'aborted' as const, scope, evidence: null };
    const pair = await compareBudgetedQuotaQaoaAblation({
      ...r,
      optimizer: { ...cfg, seed, ...(signal === undefined ? {} : { signal }) },
    });
    if (pair.evidence === null)
      return { status: 'pair-withheld' as const, scope, reason: pair.status, evidence: null };
    const e = pair.evidence;
    const difference = e.observedExactQuotaOptimumShotDifference;
    if (difference > 0) plus++;
    else if (difference < 0) minus++;
    else tie++;
    total += e.matchedHeldOutShots;
    baseline += e.baseline.exactOptimalShots;
    expanded += e.expanded.exactOptimalShots;
    charged += 2 * e.matchedChargedShots;
    evaluations += 2 * e.matchedEvaluations;
    results.push({
      seed,
      heldOutShots: e.matchedHeldOutShots,
      baselineHits: e.baseline.exactOptimalShots,
      expandedHits: e.expanded.exactOptimalShots,
      difference,
      baselineExecutionId: e.baseline.executionId,
      expandedExecutionId: e.expanded.executionId,
    });
  }
  if (charged > reservedShots || evaluations > reservedEvaluations)
    throw new Error('Paired quota ensemble exceeds reserved resources');
  return {
    status: 'complete' as const,
    scope,
    evidence: {
      pairs,
      results,
      heldOutShotsPerArm: total,
      baselineExactQuotaHits: baseline,
      expandedExactQuotaHits: expanded,
      observedHitDifference: expanded - baseline,
      positivePairs: plus,
      negativePairs: minus,
      tiedPairs: tie,
      chargedShots: charged,
      actualEvaluations: evaluations,
      reservedWork,
      conditionalTwoSidedSignP:
        r.independentSeedSamplingDeclared === true ? signTest(plus, minus) : null,
      independentSeedSamplingDeclared: r.independentSeedSamplingDeclared === true,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
