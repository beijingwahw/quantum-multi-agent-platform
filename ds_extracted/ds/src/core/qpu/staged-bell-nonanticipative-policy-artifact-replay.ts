import { createHash } from 'node:crypto';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import { verifyNonanticipativeBellWindowPolicy } from '../../research/nonanticipative-bell-window-policy-replay.js';
import type {
  StagedBellNonanticipativePolicyArtifactRequest,
  compileStagedBellNonanticipativePolicyArtifact,
} from './staged-bell-nonanticipative-policy-artifact.js';
export type StagedBellNonanticipativePolicyArtifactReport = ReturnType<
  typeof compileStagedBellNonanticipativePolicyArtifact
>;
export function verifyStagedBellNonanticipativePolicyArtifact(
  input: StagedBellNonanticipativePolicyArtifactRequest,
  claimed: StagedBellNonanticipativePolicyArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.scenarios.length, 1, 16) ||
      c.proofs.length !== r.scenarios.length ||
      new Set(r.scenarios.map((s) => s.id)).size !== r.scenarios.length ||
      r.scenarios.some(
        (s) =>
          typeof s.id !== 'string' ||
          !s.id.trim() ||
          s.sources.length < 1 ||
          s.sources.length > 64 ||
          new Set(s.sources.map((x) => x.communicationQubit)).size !== s.sources.length,
      ) ||
      !safe(r.maximumAggregateSourceWork, 1, 100000000) ||
      !safe(r.maximumIndependentPolicyWork, 1, 10000000) ||
      r.scenarios.some((s) => s.sources.some((x) => !safe(x.trace.maxWork, 1, 2000000))) ||
      r.scenarios.reduce((sum, s) => sum + s.sources.reduce((x, t) => x + t.trace.maxWork, 0), 0) >
        r.maximumAggregateSourceWork
    )
      return mismatch('Original nonanticipative staged source caps or population differs');
    const scenarios = [];
    for (const [i, s] of r.scenarios.entries()) {
      const proof = c.proofs[i]!;
      if (proof.id !== s.id || proof.sourceProofs.length !== s.sources.length)
        return mismatch('Original staged scenario source proof identity differs');
      const windows = [];
      for (const [j, source] of s.sources.entries()) {
        const evidence = proof.sourceProofs[j]!;
        const replay = verifyStagedBellServiceWindowCensus(source, evidence.proof);
        if (
          evidence.channelId !== source.communicationQubit ||
          !replay.certificate ||
          JSON.stringify(evidence.replay) !== JSON.stringify(replay)
        )
          return mismatch('Original staged scenario source census fails independent replay');
        windows.push(
          ...replay.certificate.windows.map((w) => ({
            id: JSON.stringify([w.communicationQubit, w.id]),
            channelId: w.communicationQubit,
            availableAt: w.availableAt,
            expiresAt: w.expiresAt,
          })),
        );
      }
      scenarios.push({ id: s.id, windows });
    }
    const model = { ...r.model, scenarios };
    if (JSON.stringify(model) !== JSON.stringify(c.model))
      return mismatch('Original model windows not bound to staged evidence');
    const replay = verifyNonanticipativeBellWindowPolicy(
      model,
      c.policy,
      r.maximumIndependentPolicyWork,
    );
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.independentPolicyReplay))
      return mismatch('Original finite nonanticipative policy unsuccessful or altered');
    const digest = createHash('sha256')
      .update(JSON.stringify([r, c.proofs, model, c.policy, replay]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-staged-nonanticipative-Bell-policy') ||
      !Object.is(p.scope, 'verified-original-staged-window-declared-nonanticipative-Bell-policy') ||
      JSON.stringify([
        c.artifactDigest,
        c.nonanticipativeForDeclaredExogenousObservationEstablished,
        c.dynamicAlternativeConsumeHistoriesEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([digest, true, false, false])
    )
      return mismatch('Original staged policy digest or conditional scope differs');
    return {
      status: 'verified-staged-nonanticipative-Bell-policy-artifact' as const,
      certificate: {
        artifactDigest: digest,
        verifiedPolicyRows: replay.certificate.verifiedPolicyRows,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
