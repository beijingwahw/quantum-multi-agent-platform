import { createHash } from 'node:crypto';
import {
  certifyDynamicLoopDeadlineMixedRobustAdaptive,
  type DynamicLoopDeadlineMixedRobustAdaptiveRequest,
} from '../../research/dynamic-loop-deadline-mixed-robust-adaptive.js';
import { verifyDynamicLoopDeadlineMixedRobustAdaptive } from '../../research/dynamic-loop-deadline-mixed-robust-adaptive-replay.js';
export interface DynamicLoopMixedRobustDeadlineArtifactRequest {
  readonly mixed: DynamicLoopDeadlineMixedRobustAdaptiveRequest;
  readonly maximumTicketBits: number;
  readonly maximumActionRows: number;
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Compile the positive-support private lookup mixture into exact integer
 * ticket intervals and a common all-alternatives finite action table.
 * A caller must supply an unbiased private ticket; no sampling or hardware execution here. */
export function compileDynamicLoopMixedRobustDeadlineArtifact(
  input: DynamicLoopMixedRobustDeadlineArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-private-ticket-finite-mixed-dynamic-loop-deadline-table' as const;
  if (
    !Number.isSafeInteger(r.maximumTicketBits) ||
    r.maximumTicketBits < 1 ||
    r.maximumTicketBits > 4096 ||
    !Number.isSafeInteger(r.maximumActionRows) ||
    r.maximumActionRows < 1 ||
    r.maximumActionRows > 1000000
  )
    throw new RangeError('Invalid finite mixed lookup artifact caps');
  const proof = certifyDynamicLoopDeadlineMixedRobustAdaptive(r.mixed),
    replay = verifyDynamicLoopDeadlineMixedRobustAdaptive(r.mixed, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'mixed-robust-core-proof-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    d = c.deterministicProof.certificate,
    m = r.mixed.deterministic.adaptive.model,
    positive = c.privateLookupMixture.filter((x) => BigInt(x.weight.numerator) > 0n);
  if (positive.length * d.decisionCells.length > r.maximumActionRows)
    return { status: 'mixed-robust-core-action-cap-withheld' as const, scope, certificate: null };
  let ticketCount = 1n;
  for (const x of positive) {
    const denominator = BigInt(x.weight.denominator);
    ticketCount = (ticketCount / gcd(ticketCount, denominator)) * denominator;
    if (ticketCount.toString(2).length > r.maximumTicketBits)
      return { status: 'mixed-robust-core-ticket-cap-withheld' as const, scope, certificate: null };
  }
  let cursor = 0n;
  const policies = positive.map((x) => {
    const start = cursor;
    cursor += BigInt(x.weight.numerator) * (ticketCount / BigInt(x.weight.denominator));
    const selected = d.rows[x.policyIndex]!.selection,
      actions = d.decisionCells.map((cell, j) => {
        const rep = m.representatives[cell.representative]!,
          outcome = rep.outcomes[cell.outcomeIndex]!,
          alternative = outcome.alternatives[selected[j]!]!,
          cost = rep.bodySwaps + alternative.repair.length,
          remaining = cell.remainingSwaps - cost,
          next =
            remaining >= 0 &&
            cell.remainingIterations > 1 &&
            alternative.nextRepresentativeId !== null
              ? {
                  representativeId: alternative.nextRepresentativeId,
                  remainingIterations: cell.remainingIterations - 1,
                  remainingSwaps: remaining,
                }
              : null,
          action =
            remaining < 0
              ? ('withhold-insufficient-SWAP-budget' as const)
              : alternative.nextRepresentativeId === null
                ? ('complete' as const)
                : next
                  ? ('continue' as const)
                  : ('withhold-iteration-deadline' as const);
        return {
          representativeId: rep.id,
          remainingIterations: cell.remainingIterations,
          remainingSwaps: cell.remainingSwaps,
          outcomeId: outcome.id,
          alternativeId: alternative.id,
          declaredRepair: alternative.repair,
          declaredTotalIterationSwaps: cost,
          action,
          next,
        };
      });
    return {
      policyIndex: x.policyIndex,
      ticketStartInclusive: start.toString(),
      ticketEndExclusive: cursor.toString(),
      actions,
    };
  });
  if (cursor !== ticketCount) throw new Error('Exact private ticket partition invariant');
  const ticketPopulation = ticketCount.toString(),
    digest = createHash('sha256')
      .update(JSON.stringify([r, ticketPopulation, policies, replay.certificate]))
      .digest('hex');
  return {
    status: 'compiled-verified-mixed-robust-deadline-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      mixedProof: proof,
      independentMixedReplay: replay,
      ticketPopulation,
      policies,
      maximumWorstScenarioSuccess: replay.certificate.maximumWorstScenarioSuccess,
      unbiasedPrivateTicketRequired: true as const,
      scenarioIndependentTicketRequired: true as const,
      hardwareExecuted: false as const,
    },
  };
}
