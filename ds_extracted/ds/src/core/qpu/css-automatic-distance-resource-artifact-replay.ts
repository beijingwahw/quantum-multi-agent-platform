import type {
  CssAutomaticDistanceResourceArtifactRequest,
  compileCssAutomaticDistanceResourceArtifact,
} from './css-automatic-distance-resource-artifact.js';
import { verifyCssXzDualityPermutation } from '../../research/css-dual-sector-distance-proof.js';
import { verifyCssAdaptiveDualDistanceResourceArtifact } from './css-adaptive-dual-distance-resource-artifact-replay.js';
import { verifyCssAdaptiveDistanceResourceArtifact } from './css-adaptive-distance-resource-artifact-replay.js';
export type CssAutomaticDistanceResourceArtifactReport = ReturnType<
  typeof compileCssAutomaticDistanceResourceArtifact
>;
export function verifyCssAutomaticDistanceResourceArtifact(
  input: CssAutomaticDistanceResourceArtifactRequest,
  claimed: CssAutomaticDistanceResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    s = r.search,
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  const safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumDualitySearchNodes, 1, 1000000) ||
    !safe(r.maximumDualityRankWork, 1, 100000000) ||
    !safe(s.qubits, 1, 128)
  )
    throw new RangeError('Invalid bounded automatic CSS distance replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const a = p.artifact;
  if (
    !Object.is(p.status, 'verified-css-automatic-distance-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'verified-automatic-CSS-distance-route-not-hardware-performance')
  )
    return mismatch('automatic distance artifact scope differs');
  let nested: {
    lowerBound: number;
    upperBound: number | null;
    guaranteedCorrectableWeight: number;
    exactDistance: boolean;
  };
  if (a.method === 'verified-single-sector-duality') {
    if (
      s.qubits > 16 ||
      s.enableParityRefinement === false ||
      !p.duality?.certificate ||
      !p.dual?.artifact ||
      !Object.is(p.fallback, null) ||
      !safe(p.duality.nodes, 0, r.maximumDualitySearchNodes) ||
      !safe(p.duality.rankWork, 0, r.maximumDualityRankWork)
    )
      return mismatch('declared duality witness or search cap differs');
    const dc = p.duality.certificate;
    if (
      JSON.stringify(verifyCssXzDualityPermutation(s, dc.permutation)) !==
      JSON.stringify(dc.verified)
    )
      return mismatch('independent XZ exchange witness differs');
    const v = verifyCssAdaptiveDualDistanceResourceArtifact(
      {
        search: {
          qubits: s.qubits,
          xChecks: s.xChecks,
          zChecks: s.zChecks,
          xzDualityPermutation: dc.permutation,
          provedSector: 'X',
          initialWeightCutoff: s.initialWeightCutoff,
          maximumNodes: s.maximumNodesPerSector,
          maximumRounds: s.maximumRoundsPerSector,
        },
        minimumCorrectableWeight: r.minimumCorrectableWeight,
        requireExactDistance: r.requireExactDistance,
      },
      p.dual,
    );
    if (!v.artifact) return mismatch('independent single-sector dual proof differs');
    nested = p.dual.artifact;
  } else {
    if (
      !Object.is(a.method, 'verified-two-sector-proof') ||
      !p.fallback?.artifact ||
      (!Object.is(p.dual?.artifact, null) && !Object.is(p.dual?.artifact, undefined))
    )
      return mismatch('two-sector fallback evidence differs');
    const v = verifyCssAdaptiveDistanceResourceArtifact(r, p.fallback);
    if (!v.artifact) return mismatch('independent two-sector fallback differs');
    nested = p.fallback.artifact;
  }
  if (
    a.lowerBound !== nested.lowerBound ||
    a.upperBound !== nested.upperBound ||
    a.guaranteedCorrectableWeight !== nested.guaranteedCorrectableWeight ||
    a.exactDistance !== nested.exactDistance
  )
    return mismatch('materialized automatic distance resource guarantee differs');
  return {
    status: 'verified-css-automatic-distance-resource-artifact-replay' as const,
    artifact: {
      method: a.method,
      guaranteedCorrectableWeight: a.guaranteedCorrectableWeight,
      exactDistance: a.exactDistance,
      hardwareExecuted: false as const,
    },
  };
}
