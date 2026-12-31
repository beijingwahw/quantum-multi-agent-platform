import {
  certifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorRequest,
} from '../../research/css-located-erasure-unknown-error-guarantee.js';
import { verifyCssLocatedErasureUnknownError } from '../../research/css-located-erasure-unknown-error-guarantee-replay.js';
/** Opt-in exact fixed erasure geometry resource admission. */
export function compileCssLocatedErasureResourceArtifact(
  input: CssLocatedErasureUnknownErrorRequest,
) {
  const r = structuredClone(input),
    proof = certifyCssLocatedErasureUnknownError(r),
    replay = verifyCssLocatedErasureUnknownError(r, proof);
  if (replay.status !== 'verified-css-located-erasure-unknown-error-guarantee')
    return {
      status: 'css-located-erasure-resource-withheld' as const,
      proof,
      replay,
      artifact: null,
    };
  const c = replay.certificate;
  return {
    status: 'verified-css-located-erasure-resource-artifact' as const,
    proof,
    replay,
    artifact: {
      modelDigest: c.modelDigest,
      encodedQubits: c.encodedQubits,
      locatedErasures: c.locatedErasures,
      maximumUnknownErrors: c.maximumUnknownErrors,
      regionsVisited: c.regionsVisited,
      hardwareExecuted: false as const,
      scope:
        'verified-fixed-erasure-geometry-and-mixed-error-support-census-not-decoder-performance' as const,
    },
  };
}
