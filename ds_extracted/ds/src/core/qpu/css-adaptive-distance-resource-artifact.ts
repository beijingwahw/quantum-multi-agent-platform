import {
  searchCssDistanceProofBracket,
  type CssDistanceProofSearchRequest,
} from '../../research/css-distance-proof-search.js';
import { verifyCssDistanceProofSearch } from '../../research/css-distance-proof-search-replay.js';
export interface CssAdaptiveDistanceResourceArtifactRequest {
  readonly search: CssDistanceProofSearchRequest;
  readonly minimumCorrectableWeight: number;
  readonly requireExactDistance: boolean;
}
/** Opt-in CSS distance resource admission from adaptive witness-guided
 * explicit proof search and independent replay. */
export function compileCssAdaptiveDistanceResourceArtifact(
  input: CssAdaptiveDistanceResourceArtifactRequest,
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid CSS adaptive resource admission');
  const search = searchCssDistanceProofBracket(r.search),
    replay = verifyCssDistanceProofSearch(r.search, search);
  if (replay.status !== 'verified-css-adaptive-distance-proof-search')
    return {
      status: 'css-adaptive-distance-resource-withheld' as const,
      search,
      replay,
      artifact: null,
    };
  const v = replay.certificate.verified;
  if (
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && v.status !== 'verified-exact-css-distance')
  )
    return {
      status: 'css-adaptive-distance-requirement-unproved' as const,
      search,
      replay,
      artifact: null,
    };
  return {
    status: 'verified-css-adaptive-distance-resource-artifact' as const,
    search,
    replay,
    artifact: {
      modelDigest: v.modelDigest,
      lowerBound: v.lowerBound,
      upperBound: v.upperBound,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      exactDistance: v.status === 'verified-exact-css-distance',
      hardwareExecuted: false as const,
      scope: 'verified-css-code-distance-resource-not-decoder-performance' as const,
    },
  };
}
