import type { CssLocatedErasureUnknownErrorRequest } from '../../research/css-located-erasure-unknown-error-guarantee.js';
import { verifyCssLocatedErasureUnknownError } from '../../research/css-located-erasure-unknown-error-guarantee-replay.js';
import type { compileCssLocatedErasureResourceArtifact } from './css-located-erasure-resource-artifact.js';
export type CssLocatedErasureResourceArtifactReport = ReturnType<
  typeof compileCssLocatedErasureResourceArtifact
>;
export function verifyCssLocatedErasureResourceArtifact(
  input: CssLocatedErasureUnknownErrorRequest,
  claimed: CssLocatedErasureResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssLocatedErasureUnknownError(r, p.proof);
  if (
    v.status !== 'verified-css-located-erasure-unknown-error-guarantee' ||
    JSON.stringify(v) !== JSON.stringify(p.replay)
  )
    return mismatch('independent fixed-erasure support evidence differs');
  const c = v.certificate,
    a = p.artifact;
  if (
    !Object.is(p.status, 'verified-css-located-erasure-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'verified-fixed-erasure-geometry-and-mixed-error-support-census-not-decoder-performance',
    ) ||
    a.modelDigest !== c.modelDigest ||
    a.encodedQubits !== c.encodedQubits ||
    a.maximumUnknownErrors !== c.maximumUnknownErrors ||
    a.regionsVisited !== c.regionsVisited ||
    JSON.stringify(a.locatedErasures) !== JSON.stringify(c.locatedErasures)
  )
    return mismatch('certified original erasure geometry or support population differs');
  return {
    status: 'verified-css-located-erasure-resource-artifact-replay' as const,
    artifact: {
      modelDigest: c.modelDigest,
      encodedQubits: c.encodedQubits,
      regionsVisited: c.regionsVisited,
      hardwareExecuted: false as const,
    },
  };
}
