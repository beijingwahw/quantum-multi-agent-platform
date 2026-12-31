import { createHash } from 'node:crypto';
import { verifyDynamicLoopDeadlineMixedRobustAdaptive } from '../../research/dynamic-loop-deadline-mixed-robust-adaptive-replay.js';
import type {
  DynamicLoopMixedRobustDeadlineArtifactRequest,
  compileDynamicLoopMixedRobustDeadlineArtifact,
} from './dynamic-loop-mixed-robust-deadline-artifact.js';
export type DynamicLoopMixedRobustDeadlineArtifactReport = ReturnType<
  typeof compileDynamicLoopMixedRobustDeadlineArtifact
>;
/** Audit integer interval ratios and primitive ticket partition, then independently
 * check each action against the certified common payoff population's selected columns. */
export function verifyDynamicLoopMixedRobustDeadlineArtifact(
  input: DynamicLoopMixedRobustDeadlineArtifactRequest,
  claimed: DynamicLoopMixedRobustDeadlineArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumTicketBits) ||
    r.maximumTicketBits < 1 ||
    r.maximumTicketBits > 4096 ||
    !Number.isSafeInteger(r.maximumActionRows) ||
    r.maximumActionRows < 1 ||
    r.maximumActionRows > 1000000
  )
    throw new RangeError('Invalid mixed lookup artifact replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    m = r.mixed.deterministic.adaptive.model,
    replay = verifyDynamicLoopDeadlineMixedRobustAdaptive(r.mixed, c.mixedProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    q = c.mixedProof.certificate;
  if (
    !replay.certificate ||
    Object.is(q, null) ||
    JSON.stringify(replay) !== JSON.stringify(c.independentMixedReplay)
  )
    return mismatch('mixed primal dual witness differs');
  const d = q.deterministicProof.certificate,
    positive = q.privateLookupMixture.filter((x) => BigInt(x.weight.numerator) > 0n),
    parse = (x: string) =>
      typeof x === 'string' &&
      x.length <= Math.ceil(r.maximumTicketBits / 3) + 1 &&
      /^(0|[1-9][0-9]*)$/.test(x)
        ? BigInt(x)
        : null;
  const population = parse(c.ticketPopulation);
  if (
    population === null ||
    population <= 0n ||
    population.toString(2).length > r.maximumTicketBits ||
    positive.length !== c.policies.length ||
    positive.length * d.decisionCells.length > r.maximumActionRows
  )
    return mismatch('ticket or action population cap differs');
  let cursor = 0n,
    widthGcd = 0n;
  for (const [i, x] of positive.entries()) {
    const row = c.policies[i]!,
      start = parse(row.ticketStartInclusive),
      end = parse(row.ticketEndExclusive);
    if (
      start !== cursor ||
      end === null ||
      end <= cursor ||
      end > population ||
      row.policyIndex !== x.policyIndex ||
      row.actions.length !== d.decisionCells.length
    )
      return mismatch('ticket gap, overlap or policy population differs');
    const width = end - cursor;
    if (width * BigInt(x.weight.denominator) !== population * BigInt(x.weight.numerator))
      return mismatch('ticket interval probability differs');
    let a = widthGcd,
      b = width;
    while (b !== 0n) [a, b] = [b, a % b];
    widthGcd = a;
    cursor = end;
    for (const [j, cell] of d.decisionCells.entries()) {
      const rep = m.representatives[cell.representative]!,
        o = rep.outcomes[cell.outcomeIndex]!,
        selection = d.rows[x.policyIndex]!.selection[j]!,
        alt = o.alternatives[selection]!,
        cost = rep.bodySwaps + alt.repair.length,
        budget = cell.remainingSwaps - cost,
        h = cell.remainingIterations - 1;
      let action: string,
        next: {
          representativeId: string;
          remainingIterations: number;
          remainingSwaps: number;
        } | null = null;
      if (budget < 0) action = 'withhold-insufficient-SWAP-budget';
      else if (alt.nextRepresentativeId === null) action = 'complete';
      else if (h === 0) action = 'withhold-iteration-deadline';
      else {
        action = 'continue';
        next = {
          representativeId: alt.nextRepresentativeId,
          remainingIterations: h,
          remainingSwaps: budget,
        };
      }
      if (
        JSON.stringify(row.actions[j]) !==
        JSON.stringify({
          representativeId: rep.id,
          remainingIterations: cell.remainingIterations,
          remainingSwaps: cell.remainingSwaps,
          outcomeId: o.id,
          alternativeId: alt.id,
          declaredRepair: alt.repair,
          declaredTotalIterationSwaps: cost,
          action,
          next,
        })
      )
        return mismatch('compiled finite policy action differs');
    }
  }
  if (cursor !== population || widthGcd !== 1n)
    return mismatch('ticket partition is incomplete or not primitive');
  const digest = createHash('sha256')
    .update(JSON.stringify([r, c.ticketPopulation, c.policies, replay.certificate]))
    .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.maximumWorstScenarioSuccess,
      c.unbiasedPrivateTicketRequired,
      c.scenarioIndependentTicketRequired,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-mixed-robust-deadline-artifact',
      'verified-private-ticket-finite-mixed-dynamic-loop-deadline-table',
      digest,
      replay.certificate.maximumWorstScenarioSuccess,
      true,
      true,
      false,
    ])
  )
    return mismatch('artifact digest, scope or guarantee differs');
  return {
    status: 'verified-mixed-robust-deadline-artifact' as const,
    certificate: {
      artifactDigest: digest,
      ticketPopulation: c.ticketPopulation,
      actionRows: positive.length * d.decisionCells.length,
      maximumWorstScenarioSuccess: replay.certificate.maximumWorstScenarioSuccess,
      hardwareExecuted: false as const,
    },
  };
}
