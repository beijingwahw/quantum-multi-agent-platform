import { createHash } from 'node:crypto';
import { verifyFiniteThreeBodyChainThermalNullPair } from './finite-three-body-chain-thermal-null-pair-replay.js';
import type {
  FiniteThreeBodyChainThermalNullCohortRequest,
  compareFiniteThreeBodyChainThermalNullCohort,
} from './finite-three-body-chain-thermal-null-cohort.js';
export type FiniteThreeBodyChainThermalNullCohortReport = ReturnType<
  typeof compareFiniteThreeBodyChainThermalNullCohort
>;
/** Independent exact paired cohort census and Pascal-row sign test.
 * Conditional statistics do not establish independence or hardware. */
export function verifyFiniteThreeBodyChainThermalNullCohort(
  input: FiniteThreeBodyChainThermalNullCohortRequest,
  claimed: FiniteThreeBodyChainThermalNullCohortReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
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
      ) ||
      c.rows.length !== r.trials.length
    )
      return mismatch('Original paired cohort population, origin or budget differs');
    const reservedObservedWork = r.trials.reduce((s, x) => s + x.pair.maximumObservedWork, 0),
      reservedMatchingWork = r.trials.reduce((s, x) => s + x.pair.match.maximumAggregateWork, 0);
    if (
      reservedObservedWork > r.maximumAggregateObservedWork ||
      reservedMatchingWork > r.maximumAggregateMatchingWork
    )
      return mismatch('Original paired cohort declared aggregate work withheld');
    const rows = [],
      seen = new Set<string>(),
      best: bigint[] = [],
      sum: bigint[] = [];
    let unmatched = 0;
    for (const [i, t] of r.trials.entries()) {
      const row = c.rows[i]!,
        replay = verifyFiniteThreeBodyChainThermalNullPair(t.pair, row.proof);
      if (
        row.id !== t.id ||
        !replay.certificate ||
        Object.is(row.proof.certificate, null) ||
        Object.is(row.proof.certificate, undefined) ||
        !equal(replay, row.replay)
      )
        return mismatch('Original paired cohort row proof differs');
      const digest = row.proof.certificate.candidateEvidenceDigest;
      if (seen.has(digest)) return mismatch('Original paired cohort repeats sample evidence');
      seen.add(digest);
      const pair = replay.certificate.paired;
      if (pair) {
        best.push(BigInt(pair.candidateMinusNullBestResidual));
        sum.push(BigInt(pair.candidateMinusNullSumResidual));
      } else unmatched++;
      rows.push({ id: t.id, proof: row.proof, replay });
    }
    const ratio = (n: bigint, d: bigint) => {
        let a = n < 0n ? -n : n,
          b = d;
        while (b) {
          const rem = a % b;
          a = b;
          b = rem;
        }
        return { numerator: String(n / a), denominator: String(d / a) };
      },
      summarize = (v: bigint[]) => {
        let candidateLowerResidualCount = 0,
          candidateHigherResidualCount = 0,
          tiedCount = 0,
          total = 0n;
        for (const x of v) {
          total += x;
          if (x < 0n) candidateLowerResidualCount++;
          else if (x > 0n) candidateHigherResidualCount++;
          else tiedCount++;
        }
        const n = candidateLowerResidualCount + candidateHigherResidualCount,
          k = Math.min(candidateLowerResidualCount, candidateHigherResidualCount);
        let pascal = [1n];
        for (let i = 0; i < n; i++)
          pascal = Array.from(
            { length: pascal.length + 1 },
            (_, j) => (pascal[j - 1] ?? 0n) + (pascal[j] ?? 0n),
          );
        const denominator = pascal.reduce((s, x) => s + x, 0n),
          tail = 2n * pascal.slice(0, k + 1).reduce((s, x) => s + x, 0n),
          sorted = v.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
          mid = Math.floor(v.length / 2),
          median =
            v.length % 2 === 1
              ? ratio(sorted[mid]!, 1n)
              : ratio(sorted[mid - 1]! + sorted[mid]!, 2n);
        return {
          candidateLowerResidualCount,
          candidateHigherResidualCount,
          tiedCount,
          medianCandidateMinusNullResidual: median,
          sumCandidateMinusNullResidual: String(total),
          conditionalExactTwoSidedSignTestP: ratio(
            tail > denominator ? denominator : tail,
            denominator,
          ),
        };
      };
    const expected = {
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
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-three-body-chain-thermal-null-cohort') ||
      !Object.is(
        p.scope,
        'finite-declared-matched-budget-three-body-chain-thermal-null-paired-cohort',
      ) ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original paired cohort exact conditional statistics or scope differs');
    return {
      status: 'verified-declared-three-body-chain-thermal-null-cohort' as const,
      certificate: {
        artifactDigest: digest,
        matchedTrials: best.length,
        unmatchedTrials: unmatched,
        bestResidualStatistics: expected.bestResidualStatistics,
        sumResidualStatistics: expected.sumResidualStatistics,
        signTestIndependenceOrExchangeabilityEstablished: false as const,
        quantumAdvantageEstablished: false as const,
        targetEvidenceAuthenticityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
