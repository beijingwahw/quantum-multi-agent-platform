import type { CssLossScenarioPolicyAdmissionRequest } from '../../research/css-loss-scenario-policy-admission.js';
import {
  certifyCategoricalShotConfidenceBox,
  type CategoricalShotConfidenceBoxRequest,
} from '../../research/categorical-shot-confidence-box.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import { certifyCssLossScenarioRobustPolicy } from '../../research/css-loss-scenario-robust-policy.js';
import { verifyCssLossScenarioRobustPolicy } from '../../research/css-loss-scenario-robust-policy-replay.js';
export interface CssObservedScenarioRobustPolicyArtifactRequest {
  readonly model: Omit<
    CssLossScenarioPolicyAdmissionRequest,
    'scenarios' | 'denominator' | 'minimumSuccessNumerator'
  > & {
    readonly scenarios: ReadonlyArray<
      Omit<CssLossScenarioPolicyAdmissionRequest['scenarios'][number], 'weightNumerator'>
    >;
  };
  readonly confidence: CategoricalShotConfidenceBoxRequest;
  readonly maximumReplayTerms: number;
  readonly minimumSuccessUnits: number;
}
/** Bind observed scenario-category confidence to a finite declared policy.
 * Empirical rounding provides a feasible reference mass vector only; robust
 * guarantee bounds use the entire independently verified confidence box. */
export function compileCssObservedScenarioRobustPolicyArtifact(
  input: CssObservedScenarioRobustPolicyArtifactRequest,
) {
  const r = structuredClone(input);
  if (JSON.stringify(r.model.scenarios.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes))
    throw new RangeError('Unmatched declared loss scenarios and observed categories');
  const D = 2 ** r.confidence.gridBits;
  if (
    !Number.isSafeInteger(r.minimumSuccessUnits) ||
    r.minimumSuccessUnits < 0 ||
    r.minimumSuccessUnits > D
  )
    throw new RangeError('Invalid observed scenario chance target');
  const confidence = certifyCategoricalShotConfidenceBox(r.confidence),
    confidenceReplay = verifyCategoricalShotConfidenceBox(
      r.confidence,
      confidence,
      r.maximumReplayTerms,
    );
  if (!confidenceReplay.certificate)
    return {
      status: 'css-observed-scenario-robust-policy-withheld' as const,
      confidence,
      confidenceReplay,
      policy: null,
      policyReplay: null,
      artifact: null,
    };
  const box = confidenceReplay.certificate.box,
    N = r.confidence.shots.length;
  const counts = r.confidence.outcomes.map(
    (id) => r.confidence.shots.filter((x) => x.outcomeId === id).length,
  );
  const empirical = counts.map((x, i) => ({
    i,
    mass: Math.floor((x * D) / N),
    remainder: (x * D) % N,
  }));
  const remaining = D - empirical.reduce((s, x) => s + x.mass, 0);
  for (const row of [...empirical]
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
    .slice(0, remaining))
    row.mass++;
  const policyModel = {
    ...r.model,
    scenarios: r.model.scenarios.map((s, i) => ({ ...s, weightNumerator: empirical[i]!.mass })),
    denominator: D,
    minimumSuccessNumerator: r.minimumSuccessUnits,
  };
  const policy = certifyCssLossScenarioRobustPolicy({
      policy: policyModel,
      probabilityBox: box.outcomes,
    }),
    policyReplay = verifyCssLossScenarioRobustPolicy(
      { policy: policyModel, probabilityBox: box.outcomes },
      policy,
    );
  if (!policyReplay.certificate)
    return {
      status: 'css-observed-scenario-robust-policy-withheld' as const,
      confidence,
      confidenceReplay,
      policy,
      policyReplay,
      artifact: null,
    };
  const v = policyReplay.certificate;
  return {
    status: 'verified-css-observed-scenario-robust-policy-artifact' as const,
    confidence,
    confidenceReplay,
    policy,
    policyReplay,
    artifact: {
      modelDigest: confidenceReplay.certificate.modelDigest,
      empiricalReferenceMasses: empirical.map((x) => x.mass),
      denominator: D,
      admissionStatus: v.admissionStatus,
      robustSuccessLowerNumerator: v.robustSuccessLowerNumerator,
      robustSuccessUpperNumerator: v.robustSuccessUpperNumerator,
      hardwareExecuted: false as const,
      scope:
        'declared-IID-scenario-confidence-and-worst-case-guarantee-not-physical-error-rate' as const,
    },
  };
}
