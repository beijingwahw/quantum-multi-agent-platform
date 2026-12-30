import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  certifyAdaptationCodeTransport,
  type CertifiedAdaptationCodeTransportRequest,
} from './certified-adaptation-code-transport.js';
import { certifyExactOperatorSpanInclusion } from './exact-operator-span-inclusion.js';
import {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from './certified-logical-noise-gate.js';

export interface CertifiedAdaptedChannelRecoveryRequest {
  readonly selectedSwitch: CertifiedAdaptationCodeTransportRequest;
  readonly postTransportNoise: CertifiedLogicalNoiseGateRequest['postGateNoise'];
  readonly maxSpanWork: number;
  readonly maxRecoveryWork: number;
  readonly maxTotalWork: number;
}

/** Bind later declared weighted noise terms to the actual old/new tensor
 * error span certified for the selected adapted code. Independent span
 * replay and CPTP recovery must both pass; no substitution of an unrelated
 * convenient noise model. */
export function certifyAdaptedChannelRecovery(input: CertifiedAdaptedChannelRecoveryRequest) {
  const r = structuredClone(input);
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxSpanWork, 1, 10000000) ||
    !safe(r.maxRecoveryWork, 1, 20000000) ||
    !safe(r.maxTotalWork, 1, 100000000) ||
    !safe(r.selectedSwitch.maxTotalWork, 1, 30000000) ||
    !safe(r.postTransportNoise.length, 1, 16)
  )
    throw new RangeError('Invalid bounded adapted channel recovery request');
  const baseReserved = r.selectedSwitch.maxTotalWork + r.maxSpanWork + r.maxRecoveryWork;
  const scope =
    'exact-selected-adapted-code-transport-span-bound-target-cptp-recovery-not-physical-noise-or-switch-faults' as const;
  if (baseReserved > r.maxTotalWork)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      selection: null,
      span: null,
      recovery: null,
    };
  const selection = certifyAdaptationCodeTransport(r.selectedSwitch);
  if (selection.status !== 'minimum-declared-adapted-code-and-exact-transport-certified')
    return {
      status: 'adaptation-transport-not-certified' as const,
      scope,
      selection,
      span: null,
      recovery: null,
    };
  const request = r.selectedSwitch.adaptation,
    selected = request.candidates.find((c) => c.id === selection.selectedCandidateId);
  if (selected === undefined) throw new Error('Missing selected adapted code');
  const d = selected.codeVectors[0]!.length;
  const ancillary =
    selected.addedQubits === 0
      ? null
      : request.ancillaryErrorModels.find((x) => x.addedQubits === selected.addedQubits);
  if (selected.addedQubits !== 0 && ancillary === undefined)
    throw new Error('Missing selected ancillary error manifest');
  const liftWork = ancillary ? d * d * request.combinedErrors.length * ancillary.errors.length : 0;
  const reservedWork = baseReserved + liftWork;
  if (reservedWork > r.maxTotalWork)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      selection,
      span: null,
      recovery: null,
    };
  const a = boundedComplexRational(request.maxRationalBits);
  const generators = ancillary
    ? request.combinedErrors.flatMap((e) =>
        ancillary.errors.map((f) => {
          const E = e.matrix.map((row) => row.map(a.pc)),
            F = f.matrix.map((row) => row.map(a.pc)),
            n = F.length;
          return Array.from({ length: d }, (_, i) =>
            Array.from({ length: d }, (_, j) =>
              a.serialize(a.cmul(E[Math.floor(i / n)]![Math.floor(j / n)]!, F[i % n]![j % n]!)),
            ),
          );
        }),
      )
    : request.combinedErrors.map((e) => e.matrix);
  const span = certifyExactOperatorSpanInclusion({
    generators,
    targets: r.postTransportNoise.map((e) => e.matrix),
    maxRationalBits: request.maxRationalBits,
    maxWork: r.maxSpanWork,
  });
  if (span.status !== 'exact-target-span-included')
    return {
      status: 'post-switch-noise-span-not-certified' as const,
      scope,
      reservedWork,
      selection,
      span,
      recovery: null,
    };
  const k = selected.codeVectors.length,
    identity = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => ({
          realNumerator: i === j ? 1 : 0,
          imaginaryNumerator: 0,
          denominator: 1,
        })),
      );
  const recovery = certifyLogicalNoiseGate({
    codeVectors: selected.codeVectors,
    physicalUnitary: identity(d),
    intendedLogicalUnitary: identity(k),
    postGateNoise: r.postTransportNoise,
    maxRationalBits: request.maxRationalBits,
    maxWork: r.maxRecoveryWork,
  });
  if (recovery.status !== 'exact-intended-logical-channel-certified')
    return {
      status: 'adapted-target-noise-recovery-not-certified' as const,
      scope,
      reservedWork,
      selection,
      span,
      recovery,
    };
  return {
    status: 'exact-adapted-transport-and-span-bound-channel-recovery-certified' as const,
    scope,
    reservedWork,
    selection,
    span,
    recovery,
    addedRegisterQubits: selection.addedQubits,
    constructedRecoveryEnvironmentQubits: recovery.recovery.recovery.minimumEnvironmentQubits,
    quantumAdvantageClaimAllowed: false as const,
  };
}
