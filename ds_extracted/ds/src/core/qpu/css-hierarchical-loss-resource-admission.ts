import {
  compileCssLossAwareResourceAdmission,
  type CssLossAwareResourceAdmissionRequest,
} from './css-loss-aware-resource-admission.js';
import { compileCssAutoBlockLossResourceArtifact } from './css-auto-block-loss-resource-artifact.js';
export interface CssHierarchicalLossResourceAdmissionRequest {
  readonly loss: CssLossAwareResourceAdmissionRequest;
  readonly maximumDecompositionWork: number;
}
/** Opt-in multi-tier loss gate: global distance or whole fixed-region proof,
 * followed by independently certified canonical component decomposition. */
export function compileCssHierarchicalLossResourceAdmission(
  input: CssHierarchicalLossResourceAdmissionRequest,
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.maximumDecompositionWork) ||
    r.maximumDecompositionWork < 1 ||
    r.maximumDecompositionWork > 100000000
  )
    throw new RangeError('Invalid CSS hierarchical loss decomposition cap');
  const initial = compileCssLossAwareResourceAdmission(r.loss),
    scope = 'verified-hierarchical-code-loss-resource-not-device-performance' as const;
  if (initial.artifact)
    return {
      status: 'verified-css-hierarchical-loss-resource-admitted' as const,
      initial,
      decomposition: null,
      artifact: { method: initial.artifact.method, scope, hardwareExecuted: false as const },
    };
  const decomposition = compileCssAutoBlockLossResourceArtifact({
    geometry: r.loss.geometry,
    maximumDecompositionWork: r.maximumDecompositionWork,
  });
  if (!decomposition.artifact)
    return {
      status: 'css-hierarchical-loss-resource-withheld' as const,
      initial,
      decomposition,
      artifact: null,
    };
  return {
    status: 'verified-css-hierarchical-loss-resource-admitted' as const,
    initial,
    decomposition,
    artifact: {
      method: 'canonical-direct-sum-fixed-erasure' as const,
      scope,
      hardwareExecuted: false as const,
    },
  };
}
