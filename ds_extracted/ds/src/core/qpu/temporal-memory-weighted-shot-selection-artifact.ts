import { createHash } from 'node:crypto';
import {
  certifyTemporalMemoryUnequalShotPlan,
  type TemporalMemoryUnequalShotPlanRequest,
} from '../../research/temporal-memory-unequal-shot-plan.js';
import { verifyTemporalMemoryUnequalShotPlan } from '../../research/temporal-memory-unequal-shot-plan-replay.js';
import { certifyTemporalMemoryScalableWeightedShotPlan } from '../../research/temporal-memory-scalable-weighted-shot-plan.js';
import { verifyTemporalMemoryScalableWeightedShotPlan } from '../../research/temporal-memory-scalable-weighted-shot-plan-replay.js';
export interface TemporalMemoryWeightedShotSelectionArtifactRequest extends TemporalMemoryUnequalShotPlanRequest {
  readonly maximumReplayTransitions: number;
  readonly maximumBinarySteps: number;
  readonly allowScalableFallback: boolean;
}
/** Prefer complete finite integer cost optimization when enabled and
 * bounded; otherwise explicitly distinguish a scalable conditional
 * feasible cost bracket from an exact optimum. Neither method predicts
 * an observed singular value or physical shot success. */
export function compileTemporalMemoryWeightedShotSelectionArtifact(
  input: TemporalMemoryWeightedShotSelectionArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-temporal-memory-weighted-shot-selection' as const;
  if (
    typeof r.allowScalableFallback !== 'boolean' ||
    !Number.isSafeInteger(r.maxShotsPerSetting) ||
    r.maxShotsPerSetting < 1 ||
    r.maxShotsPerSetting > 1000000000
  )
    throw new RangeError('Invalid temporal weighted shot selection');
  const model = {
    links: r.links,
    requiredObservedThirdSingularValueSquaredLower:
      r.requiredObservedThirdSingularValueSquaredLower,
    failureProbability: r.failureProbability,
    settingCosts: r.settingCosts,
    maxShotsPerSetting: r.maxShotsPerSetting,
    maximumTransitions: r.maximumTransitions,
    maximumIntegerBits: r.maximumIntegerBits,
    ...(r.bilocalImperfections ? { bilocalImperfections: r.bilocalImperfections } : {}),
  };
  const exact = r.maxShotsPerSetting <= 2000 ? certifyTemporalMemoryUnequalShotPlan(model) : null,
    exactReplay = exact
      ? verifyTemporalMemoryUnequalShotPlan(
          { model, maximumReplayTransitions: r.maximumReplayTransitions },
          exact,
        )
      : null;
  if (exactReplay?.certificate) {
    const x = exactReplay.certificate.selected,
      decision = x
        ? ('admit-exact-minimum-weighted-shot-plan' as const)
        : ('withhold-complete-bounded-shot-cap-infeasible' as const),
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, decision, exactReplay.certificate]))
        .digest('hex');
    return {
      status: 'compiled-verified-temporal-weighted-shot-selection' as const,
      scope,
      certificate: {
        decision,
        method: 'exact-integer-frontier' as const,
        exactProof: exact,
        independentExactReplay: exactReplay,
        scalableProof: null,
        independentScalableReplay: null,
        weightedCostLower: x?.weightedCost ?? null,
        weightedCostUpper: x?.weightedCost ?? null,
        artifactDigest,
        futureObservedTargetGuaranteed: false as const,
        hardwareExecuted: false as const,
      },
    };
  }
  if (!r.allowScalableFallback)
    return {
      status: 'temporal-weighted-shot-exact-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const scalableRequest = {
      links: r.links,
      requiredObservedThirdSingularValueSquaredLower:
        r.requiredObservedThirdSingularValueSquaredLower,
      failureProbability: r.failureProbability,
      settingCosts: r.settingCosts,
      maxShotsPerSetting: r.maxShotsPerSetting,
      maximumIntegerBits: r.maximumIntegerBits,
      maximumBinarySteps: r.maximumBinarySteps,
      ...(r.bilocalImperfections ? { bilocalImperfections: r.bilocalImperfections } : {}),
    },
    scalable = certifyTemporalMemoryScalableWeightedShotPlan(scalableRequest),
    replay = verifyTemporalMemoryScalableWeightedShotPlan(scalableRequest, scalable);
  if (!replay.certificate)
    return {
      status: 'temporal-weighted-shot-scalable-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const feasible = replay.status === 'verified-temporal-scalable-weighted-shot-bracket',
    decision = feasible
      ? ('admit-verified-scalable-feasible-cost-bracket' as const)
      : ('withhold-saturated-shot-cap-infeasible' as const),
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, decision, replay.certificate]))
      .digest('hex');
  return {
    status: 'compiled-verified-temporal-weighted-shot-selection' as const,
    scope,
    certificate: {
      decision,
      method: 'scalable-cost-ray' as const,
      exactProof: exact,
      independentExactReplay: exactReplay,
      scalableProof: scalable,
      independentScalableReplay: replay,
      weightedCostLower: feasible ? replay.certificate.continuousDerivedIntegerCostLower : null,
      weightedCostUpper: feasible ? replay.certificate.selectedWeightedCost : null,
      artifactDigest,
      futureObservedTargetGuaranteed: false as const,
      hardwareExecuted: false as const,
    },
  };
}
