import type { CssLocatedErasureBlockGuaranteeRequest } from '../../research/css-located-erasure-block-guarantee.js';
import { verifyCssLocatedErasureBlockGuarantee } from '../../research/css-located-erasure-block-guarantee-replay.js';
import type { compileCssBlockLossResourceArtifact } from './css-block-loss-resource-artifact.js';
export type CssBlockLossResourceArtifactReport = ReturnType<
  typeof compileCssBlockLossResourceArtifact
>;
export function verifyCssBlockLossResourceArtifact(
  input: CssLocatedErasureBlockGuaranteeRequest,
  claimed: CssBlockLossResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssLocatedErasureBlockGuarantee(r, p.proof);
  if (
    v.status !== 'verified-css-located-erasure-block-guarantee' ||
    JSON.stringify(v) !== JSON.stringify(p.replay)
  )
    return mismatch('independent factorized region evidence differs');
  const c = v.certificate,
    a = p.artifact;
  const expectedBlocks = r.blocks.map((b) => ({
    id: b.id,
    qubits: [...b.qubits].sort((a, b) => a - b),
  }));
  if (
    !Object.is(p.status, 'verified-css-block-loss-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'verified-direct-sum-loss-aware-code-guarantee-not-device-decoder-performance',
    ) ||
    JSON.stringify(a.blocks) !== JSON.stringify(expectedBlocks) ||
    JSON.stringify(a.locatedErasures) !==
      JSON.stringify([...r.geometry.locatedErasures].sort((a, b) => a - b)) ||
    a.maximumUnknownErrors !== r.geometry.maximumUnknownErrors ||
    a.encodedQubits !== c.encodedQubits ||
    a.regionsCharged !== c.regionsCharged ||
    a.regionWorkCharged !== c.regionWorkCharged
  )
    return mismatch('original declared geometry or aggregate proof resources differ');
  return {
    status: 'verified-css-block-loss-resource-artifact-replay' as const,
    artifact: {
      encodedQubits: c.encodedQubits,
      regionsCharged: c.regionsCharged,
      hardwareExecuted: false as const,
    },
  };
}
