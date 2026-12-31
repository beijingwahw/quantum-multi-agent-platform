import {
  certifyExactLogicalCodeTransport,
  type ExactLogicalCodeTransportRequest,
} from './exact-logical-code-transport.js';
import {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from './certified-logical-noise-gate.js';

export interface CertifiedCodeTransportRecoveryRequest {
  readonly transport: ExactLogicalCodeTransportRequest;
  readonly postTransportNoise: CertifiedLogicalNoiseGateRequest['postGateNoise'];
  readonly maxRecoveryWork: number;
  readonly maxTotalWork: number;
}

/** Exact code-switch action followed by declared target-code CPTP noise
 * and its independently verified identity logical recovery. Errors during
 * the physical unitary or ancilla preparation are not inferred. */
export function certifyCodeTransportRecovery(input: CertifiedCodeTransportRecoveryRequest) {
  const r = structuredClone(input);
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxRecoveryWork, 1, 20000000) ||
    !safe(r.maxTotalWork, 1, 50000000) ||
    !safe(r.transport.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded code transport recovery budget');
  const reservedWork = r.transport.maxWork + r.maxRecoveryWork;
  const scope =
    'exact-declared-code-transport-post-switch-noise-recovery-not-noise-during-switch-or-hardware' as const;
  if (reservedWork > r.maxTotalWork)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      reservedWork,
      transport: null,
      recovery: null,
    };
  const transport = certifyExactLogicalCodeTransport(r.transport);
  if (transport.status !== 'exact-intended-logical-code-transport')
    return {
      status: 'code-transport-not-certified' as const,
      scope,
      reservedWork,
      transport,
      recovery: null,
    };
  const d = r.transport.targetCode[0]!.length,
    k = r.transport.targetCode.length;
  const identity = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => ({
        realNumerator: i === j ? 1 : 0,
        imaginaryNumerator: 0,
        denominator: 1,
      })),
    );
  const recovery = certifyLogicalNoiseGate({
    codeVectors: r.transport.targetCode,
    physicalUnitary: identity(d),
    intendedLogicalUnitary: identity(k),
    postGateNoise: r.postTransportNoise,
    maxRationalBits: r.transport.maxRationalBits,
    maxWork: r.maxRecoveryWork,
  });
  if (recovery.status !== 'exact-intended-logical-channel-certified')
    return {
      status: 'target-noise-recovery-not-certified' as const,
      scope,
      reservedWork,
      transport,
      recovery,
    };
  return {
    status: 'exact-code-transport-and-post-switch-recovery-certified' as const,
    scope,
    reservedWork,
    transport,
    recovery,
    logicalResources: {
      addedRegisterQubits: transport.certificate.addedRegisterQubits,
      constructedRecoveryEnvironmentQubits: recovery.recovery.recovery.minimumEnvironmentQubits,
    },
    quantumAdvantageClaimAllowed: false as const,
  };
}
