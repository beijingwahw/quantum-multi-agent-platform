import type {
  CategoricalShotBudgetDesignArtifactRequest,
  compileCategoricalShotBudgetDesignArtifact,
} from './categorical-shot-budget-design-artifact.js';
import { verifyCategoricalConfidenceWidthDesign } from '../../research/categorical-confidence-width-design-replay.js';
export type CategoricalShotBudgetDesignArtifactReport = ReturnType<
  typeof compileCategoricalShotBudgetDesignArtifact
>;
export function verifyCategoricalShotBudgetDesignArtifact(
  input: CategoricalShotBudgetDesignArtifactRequest,
  claimed: CategoricalShotBudgetDesignArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (
    !Number.isSafeInteger(r.maximumPlannedShots) ||
    r.maximumPlannedShots < 0 ||
    r.maximumPlannedShots > 2048
  )
    throw new RangeError('Invalid declared categorical shot planning cap');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCategoricalConfidenceWidthDesign(r.design, p.design, r.maximumReplayTerms);
  if (
    !v.certificate ||
    JSON.stringify(v) !== JSON.stringify(p.replay) ||
    v.certificate.selectedShots === null ||
    v.certificate.selectedShots > r.maximumPlannedShots
  )
    return mismatch('independent prospective sample-size design differs');
  const a = p.artifact,
    c = v.certificate;
  if (
    !Object.is(p.status, 'verified-categorical-shot-budget-design-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'prospective-categorical-shot-budget-not-observed-or-executed') ||
    a.plannedShots !== c.selectedShots ||
    a.denominator !== c.denominator ||
    a.targetWidthUnits !== c.targetWidthUnits
  )
    return mismatch('planned shot resource or original width target differs');
  return {
    status: 'verified-categorical-shot-budget-design-artifact-replay' as const,
    artifact: { plannedShots: c.selectedShots, hardwareExecuted: false as const },
  };
}
