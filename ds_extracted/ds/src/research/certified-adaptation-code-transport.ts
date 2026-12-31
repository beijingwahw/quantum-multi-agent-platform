import {
  selectNonpauliCodeAdaptation,
  type NonpauliCodeAdaptationRequest,
} from './nonpauli-code-adaptation.js';
import {
  certifyExactLogicalCodeTransport,
  type ExactLogicalCodeTransportRequest,
} from './exact-logical-code-transport.js';

export interface CertifiedAdaptationCodeTransportRequest {
  readonly adaptation: NonpauliCodeAdaptationRequest;
  readonly transports: ReadonlyArray<{
    readonly candidateId: string;
    readonly preparedAncilla: ExactLogicalCodeTransportRequest['preparedAncilla'];
    readonly physicalUnitary: ExactLogicalCodeTransportRequest['physicalUnitary'];
  }>;
  readonly maxTransportWork: number;
  readonly maxTotalWork: number;
}

/** Link the actual selected minimum declared adapted code to a supplied
 * exact code-switch witness, preserving the original logical state.
 * Never silently switch to a different candidate without a minimum proof. */
export function certifyAdaptationCodeTransport(input: CertifiedAdaptationCodeTransportRequest) {
  const r = structuredClone(input),
    ids = new Set<string>();
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.transports.length, 0, 24) ||
    !safe(r.maxTransportWork, 1, 10000000) ||
    !safe(r.maxTotalWork, 1, 30000000)
  )
    throw new RangeError('Invalid bounded adaptation transport budget');
  for (const t of r.transports) {
    if (
      typeof t.candidateId !== 'string' ||
      !t.candidateId.trim() ||
      ids.has(t.candidateId) ||
      !r.adaptation.candidates.some((x) => x.id === t.candidateId)
    )
      throw new RangeError('Invalid declared adaptation transport identity');
    ids.add(t.candidateId);
  }
  const reservedWork = r.adaptation.maxWork + r.maxTransportWork;
  const scope =
    'minimum-declared-adapted-code-with-supplied-exact-logical-transport-not-global-or-physical-fault-tolerance' as const;
  if (reservedWork > r.maxTotalWork)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      reservedWork,
      adaptation: null,
      transport: null,
    };
  const adaptation = selectNonpauliCodeAdaptation(r.adaptation);
  if (adaptation.status !== 'minimum-added-qubits-in-declared-candidates')
    return {
      status: 'adaptation-selection-not-certified-minimum' as const,
      scope,
      reservedWork,
      adaptation,
      transport: null,
    };
  const selected = adaptation.selected;
  if (selected.id === 'original')
    return {
      status: 'original-code-already-complete' as const,
      scope,
      reservedWork,
      adaptation,
      transport: null,
    };
  const candidate = r.adaptation.candidates.find((c) => c.id === selected.id);
  const t = r.transports.find((v) => v.candidateId === selected.id);
  if (candidate === undefined) throw new Error('Selected declared adaptation identity invariant');
  if (t === undefined)
    return {
      status: 'selected-code-transport-not-supplied' as const,
      scope,
      reservedWork,
      adaptation,
      transport: null,
    };
  const k = r.adaptation.originalCode.length;
  const intendedLogicalUnitary = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => ({
      realNumerator: i === j ? 1 : 0,
      imaginaryNumerator: 0,
      denominator: 1,
    })),
  );
  const transport = certifyExactLogicalCodeTransport({
    sourceCode: r.adaptation.originalCode,
    targetCode: candidate.codeVectors,
    preparedAncilla: t.preparedAncilla,
    physicalUnitary: t.physicalUnitary,
    intendedLogicalUnitary,
    maxRationalBits: r.adaptation.maxRationalBits,
    maxWork: r.maxTransportWork,
  });
  if (transport.status !== 'exact-intended-logical-code-transport')
    return {
      status: 'selected-code-transport-not-certified' as const,
      scope,
      reservedWork,
      adaptation,
      transport,
    };
  if (transport.certificate.addedRegisterQubits !== selected.addedQubits)
    throw new Error('Adaptation transport added-register proof disagreement');
  return {
    status: 'minimum-declared-adapted-code-and-exact-transport-certified' as const,
    scope,
    reservedWork,
    adaptation,
    transport,
    selectedCandidateId: selected.id,
    addedQubits: selected.addedQubits,
    quantumAdvantageClaimAllowed: false as const,
  };
}
