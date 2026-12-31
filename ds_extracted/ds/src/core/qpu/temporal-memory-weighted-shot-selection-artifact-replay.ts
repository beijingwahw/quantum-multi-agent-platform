import { createHash } from 'node:crypto';
import { verifyTemporalMemoryUnequalShotPlan } from '../../research/temporal-memory-unequal-shot-plan-replay.js';
import { verifyTemporalMemoryScalableWeightedShotPlan } from '../../research/temporal-memory-scalable-weighted-shot-plan-replay.js';
import type {
  TemporalMemoryWeightedShotSelectionArtifactRequest,
  compileTemporalMemoryWeightedShotSelectionArtifact,
} from './temporal-memory-weighted-shot-selection-artifact.js';
export type TemporalMemoryWeightedShotSelectionArtifactReport = ReturnType<
  typeof compileTemporalMemoryWeightedShotSelectionArtifact
>;
/** Independently verify exact or scalable temporal shot evidence,
 * preserving explicit method distinction and fallback authorization. */
export function verifyTemporalMemoryWeightedShotSelectionArtifact(
  input: TemporalMemoryWeightedShotSelectionArtifactRequest,
  claimed: TemporalMemoryWeightedShotSelectionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    typeof r.allowScalableFallback !== 'boolean' ||
    !Number.isSafeInteger(r.maxShotsPerSetting) ||
    r.maxShotsPerSetting < 1 ||
    r.maxShotsPerSetting > 1000000000
  )
    throw new RangeError('Invalid temporal shot selection replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    model = {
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
  if (r.maxShotsPerSetting <= 2000 !== (c.exactProof !== null))
    return mismatch('bounded exact proof attempt differs');
  const exact = c.exactProof
    ? verifyTemporalMemoryUnequalShotPlan(
        { model, maximumReplayTransitions: r.maximumReplayTransitions },
        c.exactProof,
      )
    : null;
  if (JSON.stringify(exact) !== JSON.stringify(c.independentExactReplay))
    return mismatch('exact shot frontier replay differs');
  let decision: string,
    method: string,
    lower: string | null,
    upper: string | null,
    artifactDigest: string;
  if (exact?.certificate) {
    if (!Object.is(c.scalableProof, null) || !Object.is(c.independentScalableReplay, null))
      return mismatch('scalable method cannot replace a verified exact frontier');
    decision = exact.certificate.selected
      ? 'admit-exact-minimum-weighted-shot-plan'
      : 'withhold-complete-bounded-shot-cap-infeasible';
    method = 'exact-integer-frontier';
    lower = exact.certificate.selected?.weightedCost ?? null;
    upper = lower;
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, decision, exact.certificate]))
      .digest('hex');
  } else {
    if (!r.allowScalableFallback || !c.scalableProof)
      return mismatch('scalable fallback not authorized or proof absent');
    const request = {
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
      replay = verifyTemporalMemoryScalableWeightedShotPlan(request, c.scalableProof);
    if (
      !replay.certificate ||
      JSON.stringify(replay) !== JSON.stringify(c.independentScalableReplay)
    )
      return mismatch('scalable bracket replay withheld');
    const feasible = replay.status === 'verified-temporal-scalable-weighted-shot-bracket';
    decision = feasible
      ? 'admit-verified-scalable-feasible-cost-bracket'
      : 'withhold-saturated-shot-cap-infeasible';
    method = 'scalable-cost-ray';
    lower = feasible ? replay.certificate.continuousDerivedIntegerCostLower : null;
    upper = feasible ? replay.certificate.selectedWeightedCost : null;
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, decision, replay.certificate]))
      .digest('hex');
  }
  if (
    !Object.is(p.status, 'compiled-verified-temporal-weighted-shot-selection') ||
    !Object.is(p.scope, 'verified-temporal-memory-weighted-shot-selection') ||
    JSON.stringify([
      c.decision,
      c.method,
      c.weightedCostLower,
      c.weightedCostUpper,
      c.artifactDigest,
      c.futureObservedTargetGuaranteed,
      c.hardwareExecuted,
    ]) !== JSON.stringify([decision, method, lower, upper, artifactDigest, false, false])
  )
    return mismatch('method, feasibility, weighted cost or digest differs');
  return {
    status: 'verified-temporal-weighted-shot-selection' as const,
    certificate: {
      decision,
      method,
      weightedCostLower: lower,
      weightedCostUpper: upper,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
