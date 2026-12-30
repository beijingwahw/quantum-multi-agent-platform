import { createHash } from 'node:crypto';
import { shorDecodeFirstCoherentCircuit } from '../../research/shor-decode-first-coherent-circuit.js';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../../research/shor-decode-first-coherent-fault-audit.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from '../../research/shor-decode-first-coherent-fault-audit-replay.js';
export interface ShorTerminalRecoveryPlanningRequest {
  readonly executionIntent: 'terminal-logical-output' | 'continued-encoded-computation';
  readonly requireInternalSingleFaultTolerance: boolean;
  readonly maxCircuitQubits: number;
  readonly maxRecoveryCcX: number;
  readonly maxFaultPatterns: number;
  readonly maxIntegerBits: number;
}
/** Admit a fixed coherent Shor terminal recovery only for declared terminal
 * output, with explicit source-level resource and complete fault evidence.
 * Reject continued encoded computation and any request requiring internal
 * single-fault tolerance, which this logical construction does not meet. */
export function compileShorTerminalRecoveryPlanningArtifact(
  input: ShorTerminalRecoveryPlanningRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-Shor-terminal-logical-recovery-planning-no-hardware' as const,
    valid = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
  if (
    !['terminal-logical-output', 'continued-encoded-computation'].includes(r.executionIntent) ||
    typeof r.requireInternalSingleFaultTolerance !== 'boolean' ||
    !valid(r.maxCircuitQubits, 1, 100000) ||
    !valid(r.maxRecoveryCcX, 0, 100000) ||
    !valid(r.maxFaultPatterns, 1, 381) ||
    !valid(r.maxIntegerBits, 1, 4096)
  )
    throw new RangeError('Invalid bounded Shor terminal recovery planning request');
  if (r.executionIntent !== 'terminal-logical-output' || r.requireInternalSingleFaultTolerance)
    return {
      status: 'Shor-terminal-recovery-scope-incompatible' as const,
      scope,
      certificate: null,
    };
  const program = shorDecodeFirstCoherentCircuit(),
    resources = {
      allocatedDataQubits: 9,
      additionalSyndromeAncillas: 0,
      recoveryCx: program.recovery.filter((g) => g.kind === 'cx').length,
      recoveryH: program.recovery.filter((g) => g.kind === 'h').length,
      recoveryCcX: program.recovery.filter((g) => g.kind === 'ccx').length,
      intermediateMeasurements: 0,
      resets: 0,
    };
  if (
    resources.allocatedDataQubits > r.maxCircuitQubits ||
    resources.recoveryCcX > r.maxRecoveryCcX
  )
    return {
      status: 'Shor-terminal-recovery-resource-cap-withheld' as const,
      scope,
      certificate: null,
    };
  const faultRequest = { maxFaultPatterns: r.maxFaultPatterns, maxIntegerBits: r.maxIntegerBits },
    p = certifyShorDecodeFirstCoherentFaultAudit(faultRequest),
    v = verifyShorDecodeFirstCoherentFaultAudit(faultRequest, p);
  if (!v.certificate)
    return {
      status: 'Shor-terminal-recovery-fault-evidence-withheld' as const,
      scope,
      certificate: null,
    };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, program, resources, v.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-Shor-terminal-recovery-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      program,
      resources,
      coherentFaultProof: p,
      independentFaultReplay: v,
      idealCorrectableSpanEstablished: true as const,
      internalSingleFaultSensitivityDetected: v.certificate.internalSingleFaultSensitivityDetected,
      encodedProtectionAfterRecovery: false as const,
      transpiledHardwareScheduleConstructed: false as const,
      hardwareExecuted: false as const,
    },
  };
}
