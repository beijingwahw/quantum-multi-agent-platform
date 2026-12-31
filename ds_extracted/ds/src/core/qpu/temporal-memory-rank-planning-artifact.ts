import { createHash } from 'node:crypto';
import {
  auditTemporalMemoryRank,
  type TemporalMemoryRankRequest,
} from '../../research/temporal-memory-rank.js';
import { verifyTemporalMemoryRank } from '../../research/temporal-memory-rank-replay.js';
import {
  certifyTemporalMemoryUnequalShotPlan,
  type TemporalMemoryUnequalShotPlanRequest,
} from '../../research/temporal-memory-unequal-shot-plan.js';
import { verifyTemporalMemoryUnequalShotPlan } from '../../research/temporal-memory-unequal-shot-plan-replay.js';
export interface TemporalMemoryRankPlanningArtifactRequest {
  readonly table: TemporalMemoryRankRequest;
  readonly targetLinks: readonly number[];
  readonly futurePlan: Omit<
    TemporalMemoryUnequalShotPlanRequest,
    'links' | 'requiredObservedThirdSingularValueSquaredLower'
  >;
  readonly maximumReplayTransitions: number;
}
/** Derive a future required third-singular-value target from the
 * weakest specified link in the independently replayed declared table.
 * Keep present conditional certification distinct from prospective
 * shot planning, which never guarantees that target will recur. */
export function compileTemporalMemoryRankPlanningArtifact(
  input: TemporalMemoryRankPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-temporal-memory-rank-and-conditional-shot-planning' as const;
  if (
    r.targetLinks.length < 1 ||
    r.targetLinks.length > r.table.links ||
    new Set(r.targetLinks).size !== r.targetLinks.length ||
    r.targetLinks.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= r.table.links)
  )
    throw new RangeError('Invalid temporal target-link population');
  const audit = auditTemporalMemoryRank(r.table),
    auditReplay = verifyTemporalMemoryRank(r.table, audit);
  if (!auditReplay.certificate || !audit.assumptionsSufficient)
    return {
      status: 'temporal-memory-planning-audit-or-assumptions-withheld' as const,
      scope,
      certificate: null,
    };
  const targets = r.targetLinks.map((i) => auditReplay.certificate.results[i]!),
    weakest = targets.reduce((a, b) => {
      const x = a.thirdSingularValueSquaredLower,
        y = b.thirdSingularValueSquaredLower;
      return BigInt(x.numerator) * BigInt(y.denominator) <=
        BigInt(y.numerator) * BigInt(x.denominator)
        ? a
        : b;
    }),
    target = weakest.thirdSingularValueSquaredLower;
  if (BigInt(target.numerator) === 0n)
    return {
      status: 'temporal-memory-planning-nonpositive-target-withheld' as const,
      scope,
      certificate: null,
    };
  const planRequest = {
      ...r.futurePlan,
      links: r.table.links,
      requiredObservedThirdSingularValueSquaredLower: target,
    },
    plan = certifyTemporalMemoryUnequalShotPlan(planRequest),
    planReplay = verifyTemporalMemoryUnequalShotPlan(
      { model: planRequest, maximumReplayTransitions: r.maximumReplayTransitions },
      plan,
    );
  if (!planReplay.certificate)
    return {
      status: 'temporal-memory-planning-shot-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const currentTargetLinks = targets
      .filter((x) => x.conditionallyCertifiesQuantumMemory)
      .map((x) => x.link),
    decision = planReplay.certificate.selected
      ? ('conditional-shot-plan-within-declared-caps' as const)
      : ('no-feasible-shot-plan-in-declared-family' as const),
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          auditReplay.certificate,
          planReplay.certificate,
          target,
          currentTargetLinks,
          decision,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-temporal-memory-rank-planning' as const,
    scope,
    certificate: {
      decision,
      targetLinks: r.targetLinks,
      currentConditionallyCertifiedTargetLinks: currentTargetLinks,
      requiredFutureObservedThirdSingularValueSquaredLower: target,
      weakestLink: weakest.link,
      tableAudit: audit,
      independentAuditReplay: auditReplay,
      shotPlan: plan,
      independentShotPlanReplay: planReplay,
      artifactDigest,
      futureObservedValueGuaranteed: false as const,
      deviceAssumptionsIndependentlyEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
