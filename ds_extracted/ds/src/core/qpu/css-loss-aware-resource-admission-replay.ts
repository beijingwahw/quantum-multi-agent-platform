import type {
  CssLossAwareResourceAdmissionRequest,
  compileCssLossAwareResourceAdmission,
} from './css-loss-aware-resource-admission.js';
import { verifyCssMixedErrorErasureAdmission } from './css-mixed-error-erasure-admission-replay.js';
import { verifyCssLocatedErasureResourceArtifact } from './css-located-erasure-resource-artifact-replay.js';
export type CssLossAwareResourceAdmissionReport = ReturnType<
  typeof compileCssLossAwareResourceAdmission
>;
export function verifyCssLossAwareResourceAdmission(
  input: CssLossAwareResourceAdmissionRequest,
  claimed: CssLossAwareResourceAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    geometry = r.geometry,
    g = r.globalSearch;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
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
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const a = p.artifact;
  if (
    !Object.is(p.status, 'verified-css-loss-aware-admitted') ||
    !Object.is(
      a.scope,
      'verified-loss-aware-code-correctability-not-decoder-or-hardware-performance',
    ) ||
    !Object.is(a.hardwareExecuted, false) ||
    JSON.stringify(a.locatedErasures) !==
      JSON.stringify([...geometry.locatedErasures].sort((a, b) => a - b)) ||
    a.maximumUnknownErrors !== geometry.maximumUnknownErrors ||
    Boolean(g) !== Boolean(p.global)
  )
    return mismatch('original loss-aware geometry or method scope differs');
  if (a.method === 'global-distance-sufficient-condition') {
    if (!g || !p.global || !Object.is(p.located, null))
      return mismatch('global distance evidence absent');
    const v = verifyCssMixedErrorErasureAdmission(
      {
        search: g,
        maximumUnknownPauliErrors: geometry.maximumUnknownErrors,
        maximumKnownErasures: geometry.locatedErasures.length,
        requireExactDistance: false,
      },
      p.global,
    );
    if (v.artifact?.modelDigest !== a.modelDigest)
      return mismatch('independent global distance evidence differs');
  } else {
    if (
      !Object.is(a.method, 'exact-fixed-erasure-region-census') ||
      !p.located ||
      (!Object.is(p.global?.artifact, null) && !Object.is(p.global?.artifact, undefined))
    )
      return mismatch('fixed geometry fallback evidence differs');
    const v = verifyCssLocatedErasureResourceArtifact(geometry, p.located);
    if (v.artifact?.modelDigest !== a.modelDigest)
      return mismatch('independent fixed geometry region evidence differs');
  }
  return {
    status: 'verified-css-loss-aware-resource-admission-replay' as const,
    artifact: { method: a.method, modelDigest: a.modelDigest, hardwareExecuted: false as const },
  };
}
