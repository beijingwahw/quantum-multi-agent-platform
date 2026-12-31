import { createHash } from 'node:crypto';
import {
  compareFiniteThreeBodyChainThermalNullPair,
  type FiniteThreeBodyChainThermalNullPairRequest,
} from './finite-three-body-chain-thermal-null-pair.js';
import { verifyFiniteThreeBodyChainThermalNullPair } from './finite-three-body-chain-thermal-null-pair-replay.js';
export interface FiniteThreeBodyChainThermalNullCohortRequest {
  readonly trials: ReadonlyArray<{
    readonly id: string;
    readonly pair: FiniteThreeBodyChainThermalNullPairRequest;
  }>;
  readonly maximumAggregateObservedWork: number;
  readonly maximumAggregateMatchingWork: number;
}
const gcd = (a: bigint, b: bigint) => {
    a = a < 0n ? -a : a;
    while (b) [a, b] = [b, a % b];
    return a;
  },
  ratio = (n: bigint, d: bigint) => {
    const g = gcd(n, d);
    return { numerator: String(n / g), denominator: String(d / g) };
  };
/** Exact finite paired sign statistics; statistical validity requires
 * independent exchangeable paired signs under null, not established
 * by distinct declared IDs/seeds or these model calculations. */
function summarize(values: bigint[]) {
  const favorable = values.filter((x) => x < 0n).length,
    unfavorable = values.filter((x) => x > 0n).length,
    ties = values.length - favorable - unfavorable,
    n = favorable + unfavorable,
    k = Math.min(favorable, unfavorable);
  let binomial = 1n,
    tail = 1n;
  for (let j = 1; j <= k; j++) {
    binomial = (binomial * BigInt(n - j + 1)) / BigInt(j);
    tail += binomial;
  }
  const denom = 1n << BigInt(n),
    num = 2n * tail > denom ? denom : 2n * tail,
    sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    mid = sorted.length >> 1,
    median =
      sorted.length % 2 ? ratio(sorted[mid]!, 1n) : ratio(sorted[mid - 1]! + sorted[mid]!, 2n);
  return {
    candidateLowerResidualCount: favorable,
    candidateHigherResidualCount: unfavorable,
    tiedCount: ties,
    medianCandidateMinusNullResidual: median,
    sumCandidateMinusNullResidual: String(values.reduce((a, b) => a + b, 0n)),
    conditionalExactTwoSidedSignTestP: ratio(num, denom),
  };
}
export function compareFiniteThreeBodyChainThermalNullCohort(
  input: FiniteThreeBodyChainThermalNullCohortRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-matched-budget-three-body-chain-thermal-null-paired-cohort' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.trials.length, 1, 64) ||
    !safe(r.maximumAggregateObservedWork, 1, 100000000) ||
    !safe(r.maximumAggregateMatchingWork, 1, 100000000) ||
    new Set(r.trials.map((x) => x.id)).size !== r.trials.length ||
    r.trials.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    new Set(r.trials.map((x) => x.pair.classicalNullSeed)).size !== r.trials.length ||
    r.trials.some(
      (x) =>
        x.pair.candidateOrigin !== r.trials[0]!.pair.candidateOrigin ||
        x.pair.candidateSamples.length !== r.trials[0]!.pair.candidateSamples.length ||
        !safe(x.pair.maximumObservedWork, 1, 100000000) ||
        !safe(x.pair.match.maximumAggregateWork, 1, 100000000),
    )
  )
    throw new RangeError(
      'Original paired cohort must have unique IDs/seeds and common candidate origin/sample budget',
    );
  const reservedObservedWork = r.trials.reduce((s, x) => s + x.pair.maximumObservedWork, 0),
    reservedMatchingWork = r.trials.reduce((s, x) => s + x.pair.match.maximumAggregateWork, 0);
  if (
    reservedObservedWork > r.maximumAggregateObservedWork ||
    reservedMatchingWork > r.maximumAggregateMatchingWork
  )
    return {
      status: 'three-body-chain-thermal-null-cohort-work-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = [],
    seen = new Set<string>(),
    best: bigint[] = [],
    sum: bigint[] = [];
  let unmatched = 0;
  for (const trial of r.trials) {
    const proof = compareFiniteThreeBodyChainThermalNullPair(trial.pair),
      replay = verifyFiniteThreeBodyChainThermalNullPair(trial.pair, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'three-body-chain-thermal-null-cohort-original-pair-withheld' as const,
        scope,
        certificate: null,
      };
    if (seen.has(proof.certificate.candidateEvidenceDigest))
      throw new RangeError('Repeated exact original candidate sample evidence in paired cohort');
    seen.add(proof.certificate.candidateEvidenceDigest);
    const pair = replay.certificate.paired;
    if (pair) {
      best.push(BigInt(pair.candidateMinusNullBestResidual));
      sum.push(BigInt(pair.candidateMinusNullSumResidual));
    } else unmatched++;
    rows.push({ id: trial.id, proof, replay });
  }
  const certificate = {
    rows,
    reservedObservedWork,
    reservedMatchingWork,
    commonSampleCount: r.trials[0]!.pair.candidateSamples.length,
    matchedTrials: best.length,
    unmatchedTrials: unmatched,
    bestResidualStatistics: unmatched === 0 ? summarize(best) : null,
    sumResidualStatistics: unmatched === 0 ? summarize(sum) : null,
    allOriginalTrialsMatched: unmatched === 0,
    signTestIndependenceOrExchangeabilityEstablished: false as const,
    quantumAdvantageEstablished: false as const,
    targetEvidenceAuthenticityEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-three-body-chain-thermal-null-cohort' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
