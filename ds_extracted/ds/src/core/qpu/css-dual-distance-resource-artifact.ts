import {
  verifyCssDualSectorDistanceProof,
  type CssDualSectorDistanceProofRequest,
} from '../../research/css-dual-sector-distance-proof.js';
export interface CssDualDistanceResourceArtifactRequest {
  readonly evidence: CssDualSectorDistanceProofRequest;
  readonly minimumCorrectableWeight: number;
  readonly requireExactDistance: boolean;
}
/** Admit a full-code distance guarantee using independently verified X/Z
 * duality, a single explicit sector proof and optional exact parity advance. */
export function compileCssDualDistanceResourceArtifact(
  input: CssDualDistanceResourceArtifactRequest,
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid dual CSS distance resource requirement');
  const v = verifyCssDualSectorDistanceProof(r.evidence),
    exact = v.status === 'verified-exact-css-dual-sector-distance';
  if (
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && !exact)
  )
    return { status: 'css-dual-distance-resource-withheld' as const, verified: v, artifact: null };
  return {
    status: 'verified-css-dual-distance-resource-artifact' as const,
    verified: v,
    artifact: {
      modelDigest: v.modelDigest,
      lowerBound: v.lowerBound,
      upperBound: v.upperBound,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      provedSector: v.provedSector,
      exactDistance: exact,
      hardwareExecuted: false as const,
      scope: 'verified-full-css-distance-through-XZ-duality-not-decoder-performance' as const,
    },
  };
}
