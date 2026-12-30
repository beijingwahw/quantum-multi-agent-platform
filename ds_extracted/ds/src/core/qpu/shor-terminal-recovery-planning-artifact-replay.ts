import { createHash } from 'node:crypto';
import { shorDecodeFirstCoherentCircuit } from '../../research/shor-decode-first-coherent-circuit.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from '../../research/shor-decode-first-coherent-fault-audit-replay.js';
import type {
  ShorTerminalRecoveryPlanningRequest,
  compileShorTerminalRecoveryPlanningArtifact,
} from './shor-terminal-recovery-planning-artifact.js';
export type ShorTerminalRecoveryPlanningArtifactReport = ReturnType<
  typeof compileShorTerminalRecoveryPlanningArtifact
>;
/** Replay coherent fault evidence and logical source resource ledger;
 * reject any claim of internal-fault tolerance, encoded continuation,
 * transpiled schedule or hardware execution. */
export function verifyShorTerminalRecoveryPlanningArtifact(
  input: ShorTerminalRecoveryPlanningRequest,
  claimed: ShorTerminalRecoveryPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    valid = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
  if (
    !['terminal-logical-output', 'continued-encoded-computation'].includes(r.executionIntent) ||
    typeof r.requireInternalSingleFaultTolerance !== 'boolean' ||
    !valid(r.maxCircuitQubits, 1, 100000) ||
    !valid(r.maxRecoveryCcX, 0, 100000) ||
    !valid(r.maxFaultPatterns, 1, 381) ||
    !valid(r.maxIntegerBits, 1, 4096)
  )
    throw new RangeError('Invalid bounded Shor terminal recovery artifact replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (r.executionIntent !== 'terminal-logical-output' || r.requireInternalSingleFaultTolerance)
    return mismatch('terminal scope incompatible');
  const expected = shorDecodeFirstCoherentCircuit();
  if (JSON.stringify(c.program) !== JSON.stringify(expected))
    return mismatch('fixed logical circuit differs');
  const v = verifyShorDecodeFirstCoherentFaultAudit(
    { maxFaultPatterns: r.maxFaultPatterns, maxIntegerBits: r.maxIntegerBits },
    c.coherentFaultProof,
  );
  if (!v.certificate) return mismatch('complete coherent fault evidence withheld');
  const counts = { cx: 0, h: 0, ccx: 0 };
  for (const g of c.program.recovery) counts[g.kind]++;
  const resources = {
    allocatedDataQubits: 9,
    additionalSyndromeAncillas: 0,
    recoveryCx: counts.cx,
    recoveryH: counts.h,
    recoveryCcX: counts.ccx,
    intermediateMeasurements: 0,
    resets: 0,
  };
  if (r.maxCircuitQubits < 9 || r.maxRecoveryCcX < counts.ccx)
    return mismatch('source-level resource caps exceeded');
  const digest = createHash('sha256')
    .update(JSON.stringify([r, expected, resources, v.certificate]))
    .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.resources,
      c.independentFaultReplay,
      c.idealCorrectableSpanEstablished,
      c.internalSingleFaultSensitivityDetected,
      c.encodedProtectionAfterRecovery,
      c.transpiledHardwareScheduleConstructed,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      digest,
      resources,
      v,
      true,
      v.certificate.internalSingleFaultSensitivityDetected,
      false,
      false,
      false,
    ])
  )
    return mismatch('resource ledger or logical-only scope differs');
  return {
    status: 'verified-Shor-terminal-recovery-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      resources,
      internalSingleFaultSensitivityDetected: v.certificate.internalSingleFaultSensitivityDetected,
      hardwareExecuted: false as const,
    },
  };
}
