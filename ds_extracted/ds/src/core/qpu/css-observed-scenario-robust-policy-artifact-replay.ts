import type {
  CssObservedScenarioRobustPolicyArtifactRequest,
  compileCssObservedScenarioRobustPolicyArtifact,
} from './css-observed-scenario-robust-policy-artifact.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import { verifyCssLossScenarioRobustPolicy } from '../../research/css-loss-scenario-robust-policy-replay.js';
export type CssObservedScenarioRobustPolicyArtifactReport = ReturnType<
  typeof compileCssObservedScenarioRobustPolicyArtifact
>;
export function verifyCssObservedScenarioRobustPolicyArtifact(
  input: CssObservedScenarioRobustPolicyArtifactRequest,
  claimed: CssObservedScenarioRobustPolicyArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (JSON.stringify(r.model.scenarios.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes))
    throw new RangeError('Unmatched declared loss scenarios and observed categories');
  const D = 2 ** r.confidence.gridBits;
  if (
    !Number.isSafeInteger(r.minimumSuccessUnits) ||
    r.minimumSuccessUnits < 0 ||
    r.minimumSuccessUnits > D
  )
    throw new RangeError('Invalid observed scenario chance target');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const c = verifyCategoricalShotConfidenceBox(r.confidence, p.confidence, r.maximumReplayTerms);
  if (
    !c.certificate ||
    JSON.stringify(c) !== JSON.stringify(p.confidenceReplay) ||
    Object.is(p.policy, null)
  )
    return mismatch('independent observed scenario confidence box differs');
  const box = c.certificate.box,
    N = BigInt(r.confidence.shots.length),
    grid = BigInt(D);
  const counts = new Map(r.confidence.outcomes.map((id) => [id, 0n]));
  for (const shot of r.confidence.shots)
    counts.set(shot.outcomeId, counts.get(shot.outcomeId)! + 1n);
  const masses = r.confidence.outcomes.map((id) => Number((counts.get(id)! * grid) / N)),
    remainders = r.confidence.outcomes.map((id) => (counts.get(id)! * grid) % N);
  let missing = D - masses.reduce((s, x) => s + x, 0);
  const eligible = new Set(masses.map((_, i) => i));
  while (missing > 0) {
    const next = [...eligible].reduce((a, b) => (remainders[b]! > remainders[a]! ? b : a));
    masses[next] = masses[next]! + 1;
    eligible.delete(next);
    missing--;
  }
  const policyModel = {
    ...r.model,
    scenarios: r.model.scenarios.map((s, i) => ({ ...s, weightNumerator: masses[i]! })),
    denominator: D,
    minimumSuccessNumerator: r.minimumSuccessUnits,
  };
  const v = verifyCssLossScenarioRobustPolicy(
    { policy: policyModel, probabilityBox: box.outcomes },
    p.policy,
  );
  if (!v.certificate || JSON.stringify(v) !== JSON.stringify(p.policyReplay))
    return mismatch('independent robust observed scenario policy bracket differs');
  const a = p.artifact,
    b = v.certificate;
  if (
    !Object.is(p.status, 'verified-css-observed-scenario-robust-policy-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-IID-scenario-confidence-and-worst-case-guarantee-not-physical-error-rate',
    ) ||
    a.modelDigest !== c.certificate.modelDigest ||
    a.denominator !== D ||
    JSON.stringify(a.empiricalReferenceMasses) !== JSON.stringify(masses) ||
    a.admissionStatus !== b.admissionStatus ||
    a.robustSuccessLowerNumerator !== b.robustSuccessLowerNumerator ||
    a.robustSuccessUpperNumerator !== b.robustSuccessUpperNumerator
  )
    return mismatch('materialized original observed scenario confidence guarantee differs');
  return {
    status: 'verified-css-observed-scenario-robust-policy-artifact-replay' as const,
    artifact: {
      modelDigest: a.modelDigest,
      admissionStatus: a.admissionStatus,
      robustSuccessLowerNumerator: a.robustSuccessLowerNumerator,
      robustSuccessUpperNumerator: a.robustSuccessUpperNumerator,
      denominator: D,
      hardwareExecuted: false as const,
    },
  };
}
