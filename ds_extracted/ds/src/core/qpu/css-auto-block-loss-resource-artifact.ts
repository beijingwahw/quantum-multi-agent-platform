import { evaluateCssModuleErasures } from '../../research/css-module-erasure.js';
import type { CssLocatedErasureUnknownErrorRequest } from '../../research/css-located-erasure-unknown-error-guarantee.js';
import { compileCssBlockLossResourceArtifact } from './css-block-loss-resource-artifact.js';
export interface CssAutoBlockLossResourceArtifactRequest {
  readonly geometry: CssLocatedErasureUnknownErrorRequest;
  readonly maximumDecompositionWork: number;
}
/** Reuse the canonical joint CSS row-space components to automatically
 * form the exact block factorization, then require complete region proofs. */
export function compileCssAutoBlockLossResourceArtifact(
  input: CssAutoBlockLossResourceArtifactRequest,
) {
  const r = structuredClone(input),
    g = r.geometry;
  if (
    !Number.isSafeInteger(g.qubits) ||
    g.qubits < 1 ||
    g.qubits > 128 ||
    g.xChecks.length > 128 ||
    g.zChecks.length > 128 ||
    !Number.isSafeInteger(r.maximumDecompositionWork) ||
    r.maximumDecompositionWork < 1 ||
    r.maximumDecompositionWork > 100000000
  )
    throw new RangeError('Invalid bounded automatic CSS component request');
  const initialWork =
    g.qubits *
    (1 + g.xChecks.length * (g.xChecks.length + 1) + g.zChecks.length * (g.zChecks.length + 1));
  if (initialWork > r.maximumDecompositionWork)
    return {
      status: 'css-auto-block-loss-resource-withheld' as const,
      proof: null,
      artifact: null,
    };
  const dataQubits = Array.from({ length: g.qubits }, (_, i) => String(i));
  const model = evaluateCssModuleErasures({
    dataQubits,
    xChecks: g.xChecks,
    zChecks: g.zChecks,
    modules: [{ id: 'all', qubits: dataQubits }],
    erasures: [],
    maxSearchModules: 0,
    maxSubsets: 1,
    maxSearchRankWork: 1,
  });
  const blocks = model.components.map((c, i) => ({
    id: 'component-' + i,
    qubits: c.qubits.map(Number),
  }));
  const remaining = r.maximumDecompositionWork - initialWork;
  if (remaining <= 0)
    return {
      status: 'css-auto-block-loss-resource-withheld' as const,
      proof: null,
      artifact: null,
    };
  const proof = compileCssBlockLossResourceArtifact({
    geometry: g,
    blocks,
    maximumDecompositionWork: remaining,
  });
  if (!proof.artifact)
    return { status: 'css-auto-block-loss-resource-withheld' as const, proof, artifact: null };
  return {
    status: 'verified-css-auto-block-loss-resource-artifact' as const,
    proof,
    artifact: {
      blocks,
      encodedQubits: proof.artifact.encodedQubits,
      regionsCharged: proof.artifact.regionsCharged,
      initialDecompositionWork: initialWork,
      hardwareExecuted: false as const,
      scope:
        'verified-canonical-css-components-and-loss-region-proof-not-device-performance' as const,
    },
  };
}
