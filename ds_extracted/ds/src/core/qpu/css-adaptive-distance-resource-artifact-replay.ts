import type {
  CssAdaptiveDistanceResourceArtifactRequest,
  compileCssAdaptiveDistanceResourceArtifact,
} from './css-adaptive-distance-resource-artifact.js';
import { verifyCssDistanceProofSearch } from '../../research/css-distance-proof-search-replay.js';
export type CssAdaptiveDistanceResourceArtifactReport = ReturnType<
  typeof compileCssAdaptiveDistanceResourceArtifact
>;
export function verifyCssAdaptiveDistanceResourceArtifact(
  input: CssAdaptiveDistanceResourceArtifactRequest,
  claimed: CssAdaptiveDistanceResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (
    !Number.isSafeInteger(r.minimumCorrectableWeight) ||
    r.minimumCorrectableWeight < 0 ||
    r.minimumCorrectableWeight > 10 ||
    typeof r.requireExactDistance !== 'boolean'
  )
    throw new RangeError('Invalid CSS adaptive resource replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const replay = verifyCssDistanceProofSearch(r.search, p.search);
  if (
    replay.status !== 'verified-css-adaptive-distance-proof-search' ||
    JSON.stringify(replay) !== JSON.stringify(p.replay)
  )
    return mismatch('independent adaptive distance proof differs');
  const v = replay.certificate.verified,
    a = p.artifact,
    exact = v.status === 'verified-exact-css-distance';
  if (
    !Object.is(p.status, 'verified-css-adaptive-distance-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'verified-css-code-distance-resource-not-decoder-performance') ||
    v.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && !exact) ||
    a.modelDigest !== v.modelDigest ||
    a.lowerBound !== v.lowerBound ||
    a.upperBound !== v.upperBound ||
    a.guaranteedCorrectableWeight !== v.guaranteedCorrectableWeight ||
    a.exactDistance !== exact
  )
    return mismatch('original requirement or exact verified resource bounds differ');
  return {
    status: 'verified-css-adaptive-distance-resource-artifact-replay' as const,
    artifact: {
      modelDigest: v.modelDigest,
      guaranteedCorrectableWeight: v.guaranteedCorrectableWeight,
      exactDistance: exact,
      hardwareExecuted: false as const,
    },
  };
}
