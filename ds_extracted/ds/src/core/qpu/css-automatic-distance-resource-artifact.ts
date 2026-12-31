import { searchCssXzDualityPermutation } from '../../research/css-xz-duality-search.js';
import { compileCssAdaptiveDualDistanceResourceArtifact } from './css-adaptive-dual-distance-resource-artifact.js';
import {
  compileCssAdaptiveDistanceResourceArtifact,
  type CssAdaptiveDistanceResourceArtifactRequest,
} from './css-adaptive-distance-resource-artifact.js';
export interface CssAutomaticDistanceResourceArtifactRequest extends CssAdaptiveDistanceResourceArtifactRequest {
  readonly maximumDualitySearchNodes: number;
  readonly maximumDualityRankWork: number;
}
/** Try an independently verified small-code duality witness and one-sector
 * proof; if unavailable or insufficient, use the complete two-sector route. */
export function compileCssAutomaticDistanceResourceArtifact(
  input: CssAutomaticDistanceResourceArtifactRequest,
) {
  const r = structuredClone(input),
    s = r.search,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumDualitySearchNodes, 1, 1000000) ||
    !safe(r.maximumDualityRankWork, 1, 100000000) ||
    !safe(s.qubits, 1, 128)
  )
    throw new RangeError('Invalid bounded automatic CSS distance resource');
  const duality =
    s.qubits <= 16 && s.enableParityRefinement !== false
      ? searchCssXzDualityPermutation({
          qubits: s.qubits,
          xChecks: s.xChecks,
          zChecks: s.zChecks,
          maximumSearchNodes: r.maximumDualitySearchNodes,
          maximumRankWork: r.maximumDualityRankWork,
        })
      : null;
  const dual = duality?.certificate
    ? compileCssAdaptiveDualDistanceResourceArtifact({
        search: {
          qubits: s.qubits,
          xChecks: s.xChecks,
          zChecks: s.zChecks,
          xzDualityPermutation: duality.certificate.permutation,
          provedSector: 'X',
          initialWeightCutoff: s.initialWeightCutoff,
          maximumNodes: s.maximumNodesPerSector,
          maximumRounds: s.maximumRoundsPerSector,
        },
        minimumCorrectableWeight: r.minimumCorrectableWeight,
        requireExactDistance: r.requireExactDistance,
      })
    : null;
  const scope = 'verified-automatic-CSS-distance-route-not-hardware-performance' as const;
  if (dual?.artifact)
    return {
      status: 'verified-css-automatic-distance-resource-artifact' as const,
      duality,
      dual,
      fallback: null,
      artifact: {
        method: 'verified-single-sector-duality' as const,
        lowerBound: dual.artifact.lowerBound,
        upperBound: dual.artifact.upperBound,
        guaranteedCorrectableWeight: dual.artifact.guaranteedCorrectableWeight,
        exactDistance: dual.artifact.exactDistance,
        scope,
        hardwareExecuted: false as const,
      },
    };
  const fallback = compileCssAdaptiveDistanceResourceArtifact(r);
  if (!fallback.artifact)
    return {
      status: 'css-automatic-distance-resource-withheld' as const,
      duality,
      dual,
      fallback,
      artifact: null,
    };
  return {
    status: 'verified-css-automatic-distance-resource-artifact' as const,
    duality,
    dual,
    fallback,
    artifact: {
      method: 'verified-two-sector-proof' as const,
      lowerBound: fallback.artifact.lowerBound,
      upperBound: fallback.artifact.upperBound,
      guaranteedCorrectableWeight: fallback.artifact.guaranteedCorrectableWeight,
      exactDistance: fallback.artifact.exactDistance,
      scope,
      hardwareExecuted: false as const,
    },
  };
}
