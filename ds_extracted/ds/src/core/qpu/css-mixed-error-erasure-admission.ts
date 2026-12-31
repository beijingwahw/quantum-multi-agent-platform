import { compileCssAdaptiveDistanceResourceArtifact } from './css-adaptive-distance-resource-artifact.js';
import type { CssDistanceProofSearchRequest } from '../../research/css-distance-proof-search.js';
export interface CssMixedErrorErasureAdmissionRequest {
  readonly search: CssDistanceProofSearchRequest;
  readonly maximumUnknownPauliErrors: number;
  readonly maximumKnownErasures: number;
  readonly requireExactDistance: boolean;
}
/** Distance sufficient condition 2t+e<d for unknown Pauli errors and
 * known erasure locations. Opt-in code property, not a recovery execution. */
export function compileCssMixedErrorErasureAdmission(input: CssMixedErrorErasureAdmissionRequest) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumUnknownPauliErrors, 0, 10) ||
    !safe(r.maximumKnownErasures, 0, 128) ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid CSS mixed error-erasure admission');
  const resource = compileCssAdaptiveDistanceResourceArtifact({
    search: r.search,
    minimumCorrectableWeight: r.maximumUnknownPauliErrors,
    requireExactDistance: r.requireExactDistance,
  });
  const requiredDistance = 2 * r.maximumUnknownPauliErrors + r.maximumKnownErasures + 1;
  if (!resource.artifact || resource.artifact.lowerBound < requiredDistance)
    return {
      status: 'css-mixed-error-erasure-guarantee-withheld' as const,
      resource,
      artifact: null,
    };
  return {
    status: 'verified-css-mixed-error-erasure-admitted' as const,
    resource,
    artifact: {
      modelDigest: resource.artifact.modelDigest,
      distanceLowerBound: resource.artifact.lowerBound,
      requiredDistance,
      maximumUnknownPauliErrors: r.maximumUnknownPauliErrors,
      maximumKnownErasures: r.maximumKnownErasures,
      hardwareExecuted: false as const,
      scope:
        'distance-sufficient-mixed-error-erasure-correctability-not-decoder-performance' as const,
    },
  };
}
