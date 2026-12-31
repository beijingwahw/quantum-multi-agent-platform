import { createHash } from 'node:crypto';
import { verifyTemporalMemoryRank } from '../../research/temporal-memory-rank-replay.js';
import { verifyTemporalMemoryUnequalShotPlan } from '../../research/temporal-memory-unequal-shot-plan-replay.js';
import type {
  TemporalMemoryRankPlanningArtifactRequest,
  compileTemporalMemoryRankPlanningArtifact,
} from './temporal-memory-rank-planning-artifact.js';
export type TemporalMemoryRankPlanningArtifactReport = ReturnType<
  typeof compileTemporalMemoryRankPlanningArtifact
>;
/** Independently verify table evidence, derive the weakest requested
 * link's singular target and replay the prospective conditional weighted
 * shot plan. The current table and future plan are kept separate. */
export function verifyTemporalMemoryRankPlanningArtifact(
  input: TemporalMemoryRankPlanningArtifactRequest,
  claimed: TemporalMemoryRankPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    r.targetLinks.length < 1 ||
    r.targetLinks.length > r.table.links ||
    new Set(r.targetLinks).size !== r.targetLinks.length ||
    r.targetLinks.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= r.table.links)
  )
    throw new RangeError('Invalid temporal target-link replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    audit = verifyTemporalMemoryRank(r.table, c.tableAudit);
  if (!audit.certificate || !c.tableAudit.assumptionsSufficient)
    return mismatch('temporal table evidence or assumptions withheld');
  let weakest = r.targetLinks[0]!;
  for (const i of r.targetLinks.slice(1)) {
    const a = audit.certificate.results[i]!.thirdSingularValueSquaredLower,
      b = audit.certificate.results[weakest]!.thirdSingularValueSquaredLower;
    if (BigInt(a.numerator) * BigInt(b.denominator) < BigInt(b.numerator) * BigInt(a.denominator))
      weakest = i;
  }
  const target = audit.certificate.results[weakest]!.thirdSingularValueSquaredLower;
  if (BigInt(target.numerator) === 0n) return mismatch('nonpositive future target');
  const plan = verifyTemporalMemoryUnequalShotPlan(
    {
      model: {
        ...r.futurePlan,
        links: r.table.links,
        requiredObservedThirdSingularValueSquaredLower: target,
      },
      maximumReplayTransitions: r.maximumReplayTransitions,
    },
    c.shotPlan,
  );
  if (!plan.certificate) return mismatch('future conditional shot plan replay withheld');
  const current = r.targetLinks.filter(
      (i) => audit.certificate.results[i]!.conditionallyCertifiesQuantumMemory,
    ),
    decision = plan.certificate.selected
      ? 'conditional-shot-plan-within-declared-caps'
      : 'no-feasible-shot-plan-in-declared-family',
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, audit.certificate, plan.certificate, target, current, decision]))
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-temporal-memory-rank-planning') ||
    !Object.is(p.scope, 'verified-temporal-memory-rank-and-conditional-shot-planning') ||
    JSON.stringify([
      c.decision,
      c.targetLinks,
      c.currentConditionallyCertifiedTargetLinks,
      c.requiredFutureObservedThirdSingularValueSquaredLower,
      c.weakestLink,
      c.independentAuditReplay,
      c.independentShotPlanReplay,
      c.artifactDigest,
      c.futureObservedValueGuaranteed,
      c.deviceAssumptionsIndependentlyEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        decision,
        r.targetLinks,
        current,
        target,
        weakest,
        audit,
        plan,
        artifactDigest,
        false,
        false,
        false,
      ])
  )
    return mismatch('present table or future cost evidence differs');
  return {
    status: 'verified-temporal-memory-rank-planning' as const,
    certificate: {
      decision,
      currentConditionallyCertifiedTargetLinks: current,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
