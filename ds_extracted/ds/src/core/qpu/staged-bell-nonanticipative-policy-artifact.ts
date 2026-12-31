import { createHash } from 'node:crypto';
import {
  certifyStagedBellServiceWindowCensus,
  type StagedBellServiceWindowCensusRequest,
} from '../../research/staged-bell-service-window-census.js';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import {
  planNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyRequest,
} from '../../research/nonanticipative-bell-window-policy.js';
import { verifyNonanticipativeBellWindowPolicy } from '../../research/nonanticipative-bell-window-policy-replay.js';
export interface StagedBellNonanticipativePolicyArtifactRequest {
  readonly model: Omit<NonanticipativeBellWindowPolicyRequest, 'scenarios'>;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly sources: readonly StagedBellServiceWindowCensusRequest[];
  }>;
  readonly maximumAggregateSourceWork: number;
  readonly maximumIndependentPolicyWork: number;
}
export function compileStagedBellNonanticipativePolicyArtifact(
  input: StagedBellNonanticipativePolicyArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-original-staged-window-declared-nonanticipative-Bell-policy' as const;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.scenarios.length, 1, 16) ||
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
    throw new RangeError(
      'Invalid complete staged nonanticipative source population or aggregate cap',
    );
  const proofs = [],
    scenarios = [];
  for (const scenario of r.scenarios) {
    const windows = [],
      sourceProofs = [];
    for (const source of scenario.sources) {
      const proof = certifyStagedBellServiceWindowCensus(source),
        replay = verifyStagedBellServiceWindowCensus(source, proof);
      if (!replay.certificate)
        return {
          status: 'staged-nonanticipative-source-proof-withheld' as const,
          scope,
          certificate: null,
        };
      sourceProofs.push({ channelId: source.communicationQubit, proof, replay });
      for (const w of replay.certificate.windows)
        windows.push({
          id: JSON.stringify([w.communicationQubit, w.id]),
          channelId: w.communicationQubit,
          availableAt: w.availableAt,
          expiresAt: w.expiresAt,
        });
    }
    proofs.push({ id: scenario.id, sourceProofs });
    scenarios.push({ id: scenario.id, windows });
  }
  const model = { ...r.model, scenarios },
    policy = planNonanticipativeBellWindowPolicy(model),
    replay = verifyNonanticipativeBellWindowPolicy(model, policy, r.maximumIndependentPolicyWork);
  if (!policy.certificate || !replay.certificate)
    return {
      status: 'staged-nonanticipative-policy-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, proofs, model, policy, replay]))
    .digest('hex');
  return {
    status: 'compiled-verified-staged-nonanticipative-Bell-policy' as const,
    scope,
    certificate: {
      proofs,
      model,
      policy,
      independentPolicyReplay: replay,
      artifactDigest: digest,
      nonanticipativeForDeclaredExogenousObservationEstablished: true as const,
      dynamicAlternativeConsumeHistoriesEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
