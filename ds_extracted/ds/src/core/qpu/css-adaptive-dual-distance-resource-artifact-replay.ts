import type {
  CssAdaptiveDualDistanceResourceArtifactRequest,
  compileCssAdaptiveDualDistanceResourceArtifact,
} from './css-adaptive-dual-distance-resource-artifact.js';
import { verifyCssDualSectorDistanceSearch } from '../../research/css-dual-sector-distance-search-replay.js';
export type CssAdaptiveDualDistanceResourceArtifactReport = ReturnType<
  typeof compileCssAdaptiveDualDistanceResourceArtifact
>;
export function verifyCssAdaptiveDualDistanceResourceArtifact(
  input: CssAdaptiveDualDistanceResourceArtifactRequest,
  claimed: CssAdaptiveDualDistanceResourceArtifactReport,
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
    throw new RangeError('Invalid adaptive dual CSS resource replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssDualSectorDistanceSearch(r.search, p.search);
  if (!v.certificate || JSON.stringify(v) !== JSON.stringify(p.replay))
    return mismatch('independent dual CSS adaptive search differs');
  const c = v.certificate.verified,
    a = p.artifact,
    exact = c.status === 'verified-exact-css-dual-sector-distance';
  if (
    !Object.is(p.status, 'verified-css-adaptive-dual-distance-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'adaptive-single-sector-verified-dual-code-distance-not-hardware-performance',
    ) ||
    c.guaranteedCorrectableWeight < r.minimumCorrectableWeight ||
    (r.requireExactDistance && !exact) ||
    a.modelDigest !== c.modelDigest ||
    a.lowerBound !== c.lowerBound ||
    a.upperBound !== c.upperBound ||
    a.guaranteedCorrectableWeight !== c.guaranteedCorrectableWeight ||
    a.provedSector !== c.provedSector ||
    a.exactDistance !== exact
  )
    return mismatch('original dual-code distance requirement or materialized evidence differs');
  return {
    status: 'verified-css-adaptive-dual-distance-resource-artifact-replay' as const,
    artifact: {
      modelDigest: a.modelDigest,
      guaranteedCorrectableWeight: a.guaranteedCorrectableWeight,
      exactDistance: exact,
      hardwareExecuted: false as const,
    },
  };
}
