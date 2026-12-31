import type {
  CssHierarchicalLossResourceAdmissionRequest,
  compileCssHierarchicalLossResourceAdmission,
} from './css-hierarchical-loss-resource-admission.js';
import { verifyCssLossAwareResourceAdmission } from './css-loss-aware-resource-admission-replay.js';
import { verifyCssAutoBlockLossResourceArtifact } from './css-auto-block-loss-resource-artifact-replay.js';
export type CssHierarchicalLossResourceAdmissionReport = ReturnType<
  typeof compileCssHierarchicalLossResourceAdmission
>;
export function verifyCssHierarchicalLossResourceAdmission(
  input: CssHierarchicalLossResourceAdmissionRequest,
  claimed: CssHierarchicalLossResourceAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (
    !Number.isSafeInteger(r.maximumDecompositionWork) ||
    r.maximumDecompositionWork < 1 ||
    r.maximumDecompositionWork > 100000000
  )
    throw new RangeError('Invalid CSS hierarchical loss replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const a = p.artifact;
  if (
    !Object.is(p.status, 'verified-css-hierarchical-loss-resource-admitted') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'verified-hierarchical-code-loss-resource-not-device-performance')
  )
    return mismatch('hierarchical loss artifact scope differs');
  if (a.method === 'canonical-direct-sum-fixed-erasure') {
    if (
      !p.decomposition ||
      (!Object.is(p.initial.artifact, null) && !Object.is(p.initial.artifact, undefined))
    )
      return mismatch('canonical decomposition fallback evidence differs');
    const v = verifyCssAutoBlockLossResourceArtifact(
      { geometry: r.loss.geometry, maximumDecompositionWork: r.maximumDecompositionWork },
      p.decomposition,
    );
    if (!v.artifact) return mismatch('independent canonical factorized loss proof differs');
  } else {
    if (!Object.is(p.decomposition, null))
      return mismatch('unexpected decomposition on initial admission');
    const v = verifyCssLossAwareResourceAdmission(r.loss, p.initial);
    if (v.artifact?.method !== a.method)
      return mismatch('independent initial loss proof method differs');
  }
  return {
    status: 'verified-css-hierarchical-loss-resource-admission-replay' as const,
    artifact: { method: a.method, hardwareExecuted: false as const },
  };
}
