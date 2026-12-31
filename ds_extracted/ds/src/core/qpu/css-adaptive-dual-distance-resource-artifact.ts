import {
  searchCssDualSectorDistanceProof,
  type CssDualSectorDistanceSearchRequest,
} from '../../research/css-dual-sector-distance-search.js';
import { verifyCssDualSectorDistanceSearch } from '../../research/css-dual-sector-distance-search-replay.js';
export interface CssAdaptiveDualDistanceResourceArtifactRequest {
  readonly search: CssDualSectorDistanceSearchRequest;
  readonly minimumCorrectableWeight: number;
  readonly requireExactDistance: boolean;
}
/** Opt-in full-code distance admission using one adaptive sector search,
 * independently verified parity and declared X/Z duality. */
export function compileCssAdaptiveDualDistanceResourceArtifact(
  input: CssAdaptiveDualDistanceResourceArtifactRequest,
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid adaptive dual CSS resource requirement');
  const search = searchCssDualSectorDistanceProof(r.search),
    replay = verifyCssDualSectorDistanceSearch(r.search, search);
  if (!replay.certificate)
    return {
      status: 'css-adaptive-dual-distance-resource-withheld' as const,
      search,
      replay,
      artifact: null,
    };
  const v = replay.certificate.verified,
    exact = v.status === 'verified-exact-css-dual-sector-distance';
  if (
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && !exact)
  )
    return {
      status: 'css-adaptive-dual-distance-requirement-unproved' as const,
      search,
      replay,
      artifact: null,
    };
  return {
    status: 'verified-css-adaptive-dual-distance-resource-artifact' as const,
    search,
    replay,
    artifact: {
      modelDigest: v.modelDigest,
      lowerBound: v.lowerBound,
      upperBound: v.upperBound,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      provedSector: v.provedSector,
      exactDistance: exact,
      hardwareExecuted: false as const,
      scope: 'adaptive-single-sector-verified-dual-code-distance-not-hardware-performance' as const,
    },
  };
}
