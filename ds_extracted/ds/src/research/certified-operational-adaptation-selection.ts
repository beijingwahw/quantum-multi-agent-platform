import {
  certifyAdaptationPrepostNoise,
  type CertifiedAdaptationPrepostNoiseRequest,
} from './certified-adaptation-prepost-noise.js';
import type { NonpauliCodeAdaptationRequest } from './nonpauli-code-adaptation.js';
import type { CertifiedAdaptationCodeTransportRequest } from './certified-adaptation-code-transport.js';

type Transport = CertifiedAdaptationCodeTransportRequest['transports'][number];
export interface CertifiedOperationalAdaptationSelectionRequest {
  readonly adaptation: NonpauliCodeAdaptationRequest;
  readonly preTransportNoise: CertifiedAdaptationPrepostNoiseRequest['preTransportNoise'];
  /** Multiple explicitly supplied transport/noise alternatives may share a code candidate. */
  readonly alternatives: ReadonlyArray<{
    readonly id: string;
    readonly declaredResourceCost: number;
    readonly transport: Transport;
    readonly postTransportNoise: CertifiedAdaptationPrepostNoiseRequest['postTransportNoise'];
  }>;
  readonly maxTransportWork: number;
  readonly maxSpanWork: number;
  readonly maxRecoveryWork: number;
  readonly maxCompositionWork: number;
  readonly maxAdaptedRecoveryWork: number;
  readonly maxSwitchWork: number;
  readonly maxWorkPerCandidate: number;
  readonly maxCandidateChecks: number;
  readonly maxTotalWork: number;
}

/** Rank complete explicitly supplied code/switch/channel witnesses by added
 * register qubits then declared cost. Only a completed mathematical
 * rejection of a lower-ranked supplied witness permits skipping it. */
export function selectCertifiedOperationalAdaptation(
  input: CertifiedOperationalAdaptationSelectionRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.alternatives.length, 1, 48) ||
    !safe(r.maxCandidateChecks, 1, 48) ||
    !safe(r.maxWorkPerCandidate, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded operational adaptation selection');
  const ids = new Set<string>(),
    candidates = new Map(r.adaptation.candidates.map((c) => [c.id, c]));
  const ordered = r.alternatives
    .map((a) => {
      const candidate = candidates.get(a.transport.candidateId);
      if (
        typeof a.id !== 'string' ||
        !a.id.trim() ||
        ids.has(a.id) ||
        candidate === undefined ||
        !safe(a.declaredResourceCost, 0, 1000000000)
      )
        throw new RangeError('Invalid declared operational adaptation alternative');
      ids.add(a.id);
      return { a, candidate };
    })
    .sort(
      (x, y) =>
        x.candidate.addedQubits - y.candidate.addedQubits ||
        x.a.declaredResourceCost - y.a.declaredResourceCost ||
        x.a.id.localeCompare(y.a.id),
    );
  const scope =
    'minimum-ranked-complete-declared-code-switch-channel-witness-not-global-code-or-device-optimum' as const;
  const checked: Array<{ id: string; candidateId: string; status: string; disposition: string }> =
    [];
  let work = 0;
  for (const { a, candidate } of ordered) {
    if (checked.length === r.maxCandidateChecks || r.maxWorkPerCandidate > r.maxTotalWork - work)
      return {
        status: 'operational-search-budget-exhausted' as const,
        scope,
        checked,
        work,
        selected: null,
      };
    work += r.maxWorkPerCandidate;
    const result = certifyAdaptationPrepostNoise({
      selectedSwitch: {
        adaptation: { ...r.adaptation, candidates: [candidate] },
        transports: [a.transport],
        maxTransportWork: r.maxTransportWork,
        maxTotalWork: r.maxSwitchWork,
      },
      preTransportNoise: r.preTransportNoise,
      postTransportNoise: a.postTransportNoise,
      maxSpanWork: r.maxSpanWork,
      maxRecoveryWork: r.maxRecoveryWork,
      maxCompositionWork: r.maxCompositionWork,
      maxAdaptedRecoveryWork: r.maxAdaptedRecoveryWork,
      maxTotalWork: r.maxWorkPerCandidate,
    });
    if (result.status === 'exact-prepost-adapted-logical-channel-certified') {
      checked.push({
        id: a.id,
        candidateId: candidate.id,
        status: result.status,
        disposition: 'certified',
      });
      return {
        status: 'minimum-ranked-declared-operational-adaptation-certified' as const,
        scope,
        checked,
        work,
        selected: {
          id: a.id,
          candidateId: candidate.id,
          addedQubits: candidate.addedQubits,
          declaredResourceCost: a.declaredResourceCost,
          result,
        },
      };
    }
    let rejected = false;
    if (result.status === 'adaptation-transport-not-certified') {
      const selection = result.selection;
      if (
        selection.status === 'adaptation-selection-not-certified-minimum' &&
        selection.adaptation.status === 'no-correctable-declared-candidate'
      )
        rejected = true;
      if (
        selection.status === 'selected-code-transport-not-certified' &&
        selection.transport.status !== 'work-budget-exhausted'
      )
        rejected = true;
    } else if (result.status === 'pre-or-post-noise-not-trace-preserving') rejected = true;
    else if (
      result.status === 'effective-channel-recovery-not-certified' &&
      result.channel.status === 'post-switch-noise-span-not-certified' &&
      result.channel.span.status === 'target-outside-declared-span'
    )
      rejected = true;
    checked.push({
      id: a.id,
      candidateId: candidate.id,
      status: result.status,
      disposition: rejected ? 'completed-witness-rejection' : 'unresolved',
    });
    if (!rejected)
      return {
        status: 'lower-ranked-operational-witness-unresolved' as const,
        scope,
        checked,
        work,
        selected: null,
      };
  }
  return {
    status: 'no-declared-operational-witness-certified' as const,
    scope,
    checked,
    work,
    selected: null,
  };
}
