import {
  optimizeCategoricalConfidenceWidthDesign,
  type CategoricalConfidenceWidthDesignRequest,
} from '../../research/categorical-confidence-width-design.js';
import { verifyCategoricalConfidenceWidthDesign } from '../../research/categorical-confidence-width-design-replay.js';
export interface CategoricalShotBudgetDesignArtifactRequest {
  readonly design: CategoricalConfidenceWidthDesignRequest;
  readonly maximumReplayTerms: number;
  readonly maximumPlannedShots: number;
}
/** Planning-only admission of a prospective worst-width shot-count menu. */
export function compileCategoricalShotBudgetDesignArtifact(
  input: CategoricalShotBudgetDesignArtifactRequest,
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.maximumPlannedShots) ||
    r.maximumPlannedShots < 0 ||
    r.maximumPlannedShots > 2048
  )
    throw new RangeError('Invalid declared categorical shot planning cap');
  const design = optimizeCategoricalConfidenceWidthDesign(r.design),
    replay = verifyCategoricalConfidenceWidthDesign(r.design, design, r.maximumReplayTerms);
  if (
    !replay.certificate ||
    replay.certificate.selectedShots === null ||
    replay.certificate.selectedShots > r.maximumPlannedShots
  )
    return {
      status: 'categorical-shot-budget-design-withheld' as const,
      design,
      replay,
      artifact: null,
    };
  return {
    status: 'verified-categorical-shot-budget-design-artifact' as const,
    design,
    replay,
    artifact: {
      plannedShots: replay.certificate.selectedShots,
      denominator: replay.certificate.denominator,
      targetWidthUnits: replay.certificate.targetWidthUnits,
      hardwareExecuted: false as const,
      scope: 'prospective-categorical-shot-budget-not-observed-or-executed' as const,
    },
  };
}
