import type {
  CssMixedErrorErasureAdmissionRequest,
  compileCssMixedErrorErasureAdmission,
} from './css-mixed-error-erasure-admission.js';
import { verifyCssAdaptiveDistanceResourceArtifact } from './css-adaptive-distance-resource-artifact-replay.js';
export type CssMixedErrorErasureAdmissionReport = ReturnType<
  typeof compileCssMixedErrorErasureAdmission
>;
export function verifyCssMixedErrorErasureAdmission(
  input: CssMixedErrorErasureAdmissionRequest,
  claimed: CssMixedErrorErasureAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (
    !safe(r.maximumUnknownPauliErrors, 0, 10) ||
    !safe(r.maximumKnownErasures, 0, 128) ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid CSS mixed error-erasure replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssAdaptiveDistanceResourceArtifact(
    {
      search: r.search,
      minimumCorrectableWeight: r.maximumUnknownPauliErrors,
      requireExactDistance: r.requireExactDistance,
    },
    p.resource,
  );
  if (
    !v.artifact ||
    Object.is(p.resource.artifact, null) ||
    Object.is(p.resource.artifact, undefined)
  )
    return mismatch('independent CSS distance resource differs');
  const a = p.artifact,
    d = p.resource.artifact.lowerBound,
    required = 2 * r.maximumUnknownPauliErrors + r.maximumKnownErasures + 1;
  if (
    !Object.is(p.status, 'verified-css-mixed-error-erasure-admitted') ||
    !Object.is(
      a.scope,
      'distance-sufficient-mixed-error-erasure-correctability-not-decoder-performance',
    ) ||
    !Object.is(a.hardwareExecuted, false) ||
    d < required ||
    a.distanceLowerBound !== d ||
    a.requiredDistance !== required ||
    a.modelDigest !== v.artifact.modelDigest ||
    a.maximumUnknownPauliErrors !== r.maximumUnknownPauliErrors ||
    a.maximumKnownErasures !== r.maximumKnownErasures
  )
    return mismatch('independent strict distance inequality or original limits differ');
  return {
    status: 'verified-css-mixed-error-erasure-admission-replay' as const,
    artifact: {
      modelDigest: v.artifact.modelDigest,
      requiredDistance: required,
      distanceLowerBound: d,
      hardwareExecuted: false as const,
    },
  };
}
