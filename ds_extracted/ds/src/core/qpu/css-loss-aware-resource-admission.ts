import { compileCssMixedErrorErasureAdmission } from './css-mixed-error-erasure-admission.js';
import { compileCssLocatedErasureResourceArtifact } from './css-located-erasure-resource-artifact.js';
import type { CssDistanceProofSearchRequest } from '../../research/css-distance-proof-search.js';
import type { CssLocatedErasureUnknownErrorRequest } from '../../research/css-located-erasure-unknown-error-guarantee.js';
export interface CssLossAwareResourceAdmissionRequest {
  readonly geometry: CssLocatedErasureUnknownErrorRequest;
  readonly globalSearch?: CssDistanceProofSearchRequest;
}
/** Prefer the ordinary global sufficient distance inequality when certified;
 * otherwise consider the exact fixed erasure geometry. No noisy execution. */
export function compileCssLossAwareResourceAdmission(input: CssLossAwareResourceAdmissionRequest) {
  const r = structuredClone(input),
    geometry = r.geometry,
    g = r.globalSearch;
  if (
    g &&
    JSON.stringify([g.qubits, g.xChecks, g.zChecks]) !==
      JSON.stringify([geometry.qubits, geometry.xChecks, geometry.zChecks])
  )
    throw new RangeError('Unmatched global and geometry CSS models');
  if (
    !Number.isSafeInteger(geometry.qubits) ||
    geometry.qubits < 1 ||
    geometry.qubits > 128 ||
    new Set(geometry.locatedErasures).size !== geometry.locatedErasures.length ||
    geometry.locatedErasures.some(
      (q) => !Number.isSafeInteger(q) || q < 0 || q >= geometry.qubits,
    ) ||
    !Number.isSafeInteger(geometry.maximumUnknownErrors) ||
    geometry.maximumUnknownErrors < 0 ||
    geometry.maximumUnknownErrors > 10
  )
    throw new RangeError('Invalid declared fixed erasure geometry');
  const global = g
    ? compileCssMixedErrorErasureAdmission({
        search: g,
        maximumUnknownPauliErrors: geometry.maximumUnknownErrors,
        maximumKnownErasures: geometry.locatedErasures.length,
        requireExactDistance: false,
      })
    : null;
  const scope =
    'verified-loss-aware-code-correctability-not-decoder-or-hardware-performance' as const;
  if (global?.artifact)
    return {
      status: 'verified-css-loss-aware-admitted' as const,
      global,
      located: null,
      artifact: {
        method: 'global-distance-sufficient-condition' as const,
        modelDigest: global.artifact.modelDigest,
        locatedErasures: [...geometry.locatedErasures].sort((a, b) => a - b),
        maximumUnknownErrors: geometry.maximumUnknownErrors,
        scope,
        hardwareExecuted: false as const,
      },
    };
  const located = compileCssLocatedErasureResourceArtifact(geometry);
  if (!located.artifact)
    return { status: 'css-loss-aware-resource-withheld' as const, global, located, artifact: null };
  return {
    status: 'verified-css-loss-aware-admitted' as const,
    global,
    located,
    artifact: {
      method: 'exact-fixed-erasure-region-census' as const,
      modelDigest: located.artifact.modelDigest,
      locatedErasures: located.artifact.locatedErasures,
      maximumUnknownErrors: located.artifact.maximumUnknownErrors,
      scope,
      hardwareExecuted: false as const,
    },
  };
}
