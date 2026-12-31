import type {
  CssDualDistanceResourceArtifactRequest,
  compileCssDualDistanceResourceArtifact,
} from './css-dual-distance-resource-artifact.js';
import { verifyCssDualSectorDistanceProof } from '../../research/css-dual-sector-distance-proof.js';
export type CssDualDistanceResourceArtifactReport = ReturnType<
  typeof compileCssDualDistanceResourceArtifact
>;
export function verifyCssDualDistanceResourceArtifact(
  input: CssDualDistanceResourceArtifactRequest,
  claimed: CssDualDistanceResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid dual CSS distance replay requirement');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssDualSectorDistanceProof(r.evidence),
    exact = v.status === 'verified-exact-css-dual-sector-distance',
    a = p.artifact;
  if (
    JSON.stringify(v) !== JSON.stringify(p.verified) ||
    !Object.is(p.status, 'verified-css-dual-distance-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'verified-full-css-distance-through-XZ-duality-not-decoder-performance') ||
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && !exact) ||
    a.modelDigest !== v.modelDigest ||
    a.lowerBound !== v.lowerBound ||
    a.upperBound !== v.upperBound ||
    a.guaranteedCorrectableWeight !== v.guaranteedCorrectableWeight ||
    a.provedSector !== v.provedSector ||
    a.exactDistance !== exact
  )
    return mismatch('independent dual-sector full-code guarantee or original requirement differs');
  return {
    status: 'verified-css-dual-distance-resource-artifact-replay' as const,
    artifact: {
      modelDigest: v.modelDigest,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      exactDistance: exact,
      hardwareExecuted: false as const,
    },
  };
}
