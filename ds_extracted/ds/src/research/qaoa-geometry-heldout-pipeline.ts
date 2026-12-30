import {
  refineQaoaGeometryWithinBudget,
  type QaoaGeometryRefinementRequest,
} from './qaoa-geometry-budgeted-refinement.js';
import {
  freezeQaoaHeldoutObjective,
  type QaoaHeldoutObjectivePlan,
} from './qaoa-heldout-objective-gate.js';
export interface QaoaGeometryHeldoutPipelineRequest extends Omit<
  QaoaHeldoutObjectivePlan,
  'baselineId' | 'proposals'
> {
  readonly initialAngles: readonly number[];
  readonly tangentWorkPerEvaluation: number;
  readonly refinement: Omit<QaoaGeometryRefinementRequest, 'geometry'>;
}
/** The exact integer Ising model, not a separately described reward,
 * supplies both classical geometry proposals and frozen finite-shot
 * targets. Statevector tangent arithmetic uses its binary64 evaluation;
 * the subsequent held-out raw-shot gate recomputes exact rational energies.
 * No shots are requested or claimed here.
 */
export function prepareQaoaGeometryHeldoutPipeline(r: QaoaGeometryHeldoutPipelineRequest) {
  const { initialAngles, tangentWorkPerEvaluation, refinement, ...frozen } = r;
  const objective = r.objective;
  // Validate the model and frozen confidence parameters before expensive
  // tangent work. Same-angle validation proposals do not become a result.
  freezeQaoaHeldoutObjective({
    ...frozen,
    baselineId: 'baseline',
    proposals: [
      { id: 'baseline', angles: initialAngles },
      { id: 'validation-only', angles: initialAngles },
    ],
  });
  const simulation = refineQaoaGeometryWithinBudget({
    ...refinement,
    geometry: {
      fields: objective.fields.map((x) => x / objective.denominator),
      couplings: objective.couplings.map((x) => ({
        left: x.left,
        right: x.right,
        coefficient: x.numerator / objective.denominator,
      })),
      angles: initialAngles,
      maxWork: tangentWorkPerEvaluation,
    },
  });
  // Identical exact parameter vectors represent the same frozen circuit.
  // Reuse a single future ensemble, rather than charging duplicate shots
  // or pretending two identical proposals are different hypotheses.
  const proposals = [{ id: 'baseline', angles: [...initialAngles] }];
  const representatives = new Map([[JSON.stringify(initialAngles), 'baseline']]);
  const aliases = simulation.arms.map((arm) => {
    const key = JSON.stringify(arm.finalAngles),
      existing = representatives.get(key);
    if (existing !== undefined) return { method: arm.method, representativeId: existing };
    representatives.set(key, arm.method);
    proposals.push({ id: arm.method, angles: [...arm.finalAngles] });
    return { method: arm.method, representativeId: arm.method };
  });
  if (proposals.length === 1)
    return {
      status: 'no-distinct-proposal' as const,
      plan: null,
      binding: null,
      simulation,
      aliases,
    };
  const plan: QaoaHeldoutObjectivePlan = { ...frozen, baselineId: 'baseline', proposals };
  const binding = freezeQaoaHeldoutObjective(plan);
  return {
    status: 'frozen' as const,
    plan,
    binding,
    simulation,
    aliases,
    scope:
      'frozen-classical-geometry-proposals-awaiting-independent-observed-shot-ensembles' as const,
  };
}
