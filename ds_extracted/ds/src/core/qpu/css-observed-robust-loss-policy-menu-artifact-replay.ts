import type {
  CssObservedRobustLossPolicyMenuArtifactRequest,
  compileCssObservedRobustLossPolicyMenuArtifact,
} from './css-observed-robust-loss-policy-menu-artifact.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import { verifyCssLossScenarioRobustPolicyPlanningArtifact } from './css-loss-scenario-robust-policy-planning-artifact-replay.js';
export type CssObservedRobustLossPolicyMenuArtifactReport = ReturnType<
  typeof compileCssObservedRobustLossPolicyMenuArtifact
>;
export function verifyCssObservedRobustLossPolicyMenuArtifact(
  input: CssObservedRobustLossPolicyMenuArtifactRequest,
  claimed: CssObservedRobustLossPolicyMenuArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    D = 2 ** r.confidence.gridBits,
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (
    JSON.stringify(r.model.scenarios.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes) ||
    !Number.isSafeInteger(r.minimumSuccessUnits) ||
    r.minimumSuccessUnits < 0 ||
    r.minimumSuccessUnits > D
  )
    throw new RangeError('Invalid matched observed scenario menu replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const c = verifyCategoricalShotConfidenceBox(r.confidence, p.confidence, r.maximumReplayTerms);
  if (
    !c.certificate ||
    JSON.stringify(c) !== JSON.stringify(p.replay) ||
    Object.is(p.planning, null)
  )
    return mismatch('independent observed scenario confidence differs');
  const box = c.certificate.box,
    N = BigInt(r.confidence.shots.length),
    grid = BigInt(D),
    counts = new Map(r.confidence.outcomes.map((x) => [x, 0n]));
  for (const shot of r.confidence.shots)
    counts.set(shot.outcomeId, counts.get(shot.outcomeId)! + 1n);
  const masses = r.confidence.outcomes.map((id) => Number((counts.get(id)! * grid) / N)),
    remainders = r.confidence.outcomes.map((id) => (counts.get(id)! * grid) % N);
  let left = D - masses.reduce((s, x) => s + x, 0);
  const eligible = new Set(masses.map((_, i) => i));
  while (left > 0) {
    const i = [...eligible].reduce((a, b) => (remainders[b]! > remainders[a]! ? b : a));
    masses[i] = masses[i]! + 1;
    eligible.delete(i);
    left--;
  }
  const model = {
    ...r.model,
    scenarios: r.model.scenarios.map((s, i) => ({ ...s, weightNumerator: masses[i]! })),
    denominator: D,
    minimumSuccessNumerator: r.minimumSuccessUnits,
  };
  const v = verifyCssLossScenarioRobustPolicyPlanningArtifact(
    {
      model,
      probabilityBox: box.outcomes,
      candidates: r.candidates,
      maximumMenuDeclaredRegions: r.maximumMenuDeclaredRegions,
      maximumMenuDeclaredRankWork: r.maximumMenuDeclaredRankWork,
    },
    p.planning,
  );
  if (!v.artifact || Object.is(p.planning.artifact, null))
    return mismatch('independently verified robust policy menu differs');
  const a = p.artifact,
    b = p.planning.artifact;
  if (
    !Object.is(p.status, 'verified-observed-robust-css-loss-policy-menu-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-IID-scenario-confidence-robust-policy-menu-not-measured-logical-error-rates',
    ) ||
    a.modelDigest !== c.certificate.modelDigest ||
    a.denominator !== D ||
    JSON.stringify(a.empiricalReferenceMasses) !== JSON.stringify(masses) ||
    a.selectedPolicyId !== v.artifact.selectedPolicyId ||
    JSON.stringify(a.policy) !== JSON.stringify(b.policy) ||
    a.robustSuccessLowerNumerator !== b.robustSuccessLowerNumerator ||
    a.robustSuccessUpperNumerator !== b.robustSuccessUpperNumerator
  )
    return mismatch('materialized observed robust policy or guarantee mass differs');
  return {
    status: 'verified-observed-robust-css-loss-policy-menu-artifact-replay' as const,
    artifact: {
      modelDigest: a.modelDigest,
      selectedPolicyId: a.selectedPolicyId,
      robustSuccessLowerNumerator: a.robustSuccessLowerNumerator,
      denominator: D,
      hardwareExecuted: false as const,
    },
  };
}
