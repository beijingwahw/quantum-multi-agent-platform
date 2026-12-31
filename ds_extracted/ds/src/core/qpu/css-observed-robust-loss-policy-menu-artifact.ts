import type { CssLossScenarioRobustPolicyMenuRequest } from '../../research/css-loss-scenario-robust-policy-menu.js';
import type { CssLossScenarioPolicyAdmissionRequest } from '../../research/css-loss-scenario-policy-admission.js';
import {
  certifyCategoricalShotConfidenceBox,
  type CategoricalShotConfidenceBoxRequest,
} from '../../research/categorical-shot-confidence-box.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import { compileCssLossScenarioRobustPolicyPlanningArtifact } from './css-loss-scenario-robust-policy-planning-artifact.js';
export interface CssObservedRobustLossPolicyMenuArtifactRequest {
  readonly model: Omit<
    CssLossScenarioPolicyAdmissionRequest,
    'scenarios' | 'policy' | 'denominator' | 'minimumSuccessNumerator'
  > & {
    readonly scenarios: ReadonlyArray<
      Omit<CssLossScenarioPolicyAdmissionRequest['scenarios'][number], 'weightNumerator'>
    >;
  };
  readonly confidence: CategoricalShotConfidenceBoxRequest;
  readonly maximumReplayTerms: number;
  readonly minimumSuccessUnits: number;
  readonly candidates: CssLossScenarioRobustPolicyMenuRequest['candidates'];
  readonly maximumMenuDeclaredRegions: number;
  readonly maximumMenuDeclaredRankWork: number;
}
/** Independently derived categorical scenario confidence supplies the
 * common uncertainty set for a finite nonanticipative robust policy menu. */
export function compileCssObservedRobustLossPolicyMenuArtifact(
  input: CssObservedRobustLossPolicyMenuArtifactRequest,
) {
  const r = structuredClone(input),
    D = 2 ** r.confidence.gridBits;
  if (
    JSON.stringify(r.model.scenarios.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes) ||
    !Number.isSafeInteger(r.minimumSuccessUnits) ||
    r.minimumSuccessUnits < 0 ||
    r.minimumSuccessUnits > D
  )
    throw new RangeError('Invalid matched observed scenario policy menu');
  const confidence = certifyCategoricalShotConfidenceBox(r.confidence),
    replay = verifyCategoricalShotConfidenceBox(r.confidence, confidence, r.maximumReplayTerms);
  if (!replay.certificate)
    return {
      status: 'observed-robust-css-loss-policy-menu-withheld' as const,
      confidence,
      replay,
      planning: null,
      artifact: null,
    };
  const box = replay.certificate.box,
    N = r.confidence.shots.length,
    counts = r.confidence.outcomes.map(
      (id) => r.confidence.shots.filter((x) => x.outcomeId === id).length,
    );
  const empirical = counts.map((x, i) => ({
    i,
    mass: Math.floor((x * D) / N),
    remainder: (x * D) % N,
  }));
  const extra = D - empirical.reduce((s, x) => s + x.mass, 0);
  for (const x of [...empirical]
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
    .slice(0, extra))
    x.mass++;
  const masses = empirical.map((x) => x.mass);
  const model = {
    ...r.model,
    scenarios: r.model.scenarios.map((s, i) => ({ ...s, weightNumerator: masses[i]! })),
    denominator: D,
    minimumSuccessNumerator: r.minimumSuccessUnits,
  };
  const planning = compileCssLossScenarioRobustPolicyPlanningArtifact({
    model,
    probabilityBox: box.outcomes,
    candidates: r.candidates,
    maximumMenuDeclaredRegions: r.maximumMenuDeclaredRegions,
    maximumMenuDeclaredRankWork: r.maximumMenuDeclaredRankWork,
  });
  if (!planning.artifact)
    return {
      status: 'observed-robust-css-loss-policy-menu-withheld' as const,
      confidence,
      replay,
      planning,
      artifact: null,
    };
  return {
    status: 'verified-observed-robust-css-loss-policy-menu-artifact' as const,
    confidence,
    replay,
    planning,
    artifact: {
      modelDigest: replay.certificate.modelDigest,
      empiricalReferenceMasses: masses,
      selectedPolicyId: planning.artifact.selectedPolicyId,
      policy: planning.artifact.policy,
      denominator: D,
      robustSuccessLowerNumerator: planning.artifact.robustSuccessLowerNumerator,
      robustSuccessUpperNumerator: planning.artifact.robustSuccessUpperNumerator,
      hardwareExecuted: false as const,
      scope:
        'declared-IID-scenario-confidence-robust-policy-menu-not-measured-logical-error-rates' as const,
    },
  };
}
