import { createHash } from 'node:crypto';
import {
  allocateCertifiedPassiveMidpointSteps,
  type PassiveMidpointAllocationRequest,
} from '../../research/exact-passive-midpoint-allocation.js';
import { verifyPassiveMidpointAllocation } from '../../research/exact-passive-midpoint-allocation-replay.js';
export interface PassiveMidpointResourceArtifactRequest {
  readonly allocation: PassiveMidpointAllocationRequest;
  readonly maxIndependentTransitions: number;
  /** Uniform declared implementation cost for each serialized midpoint step; not an observed backend cost. */
  readonly perSubstep: { readonly ticks: number; readonly physicalQubits: number };
  readonly hardCaps: {
    readonly deadlineTicks: number;
    readonly maximumQubitTicks: number;
    readonly maximumPhysicalQubits: number;
  };
}
export function compilePassiveMidpointResourceArtifact(
  input: PassiveMidpointResourceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-serial-passive-midpoint-declared-uniform-cost-not-physical-execution' as const;
  const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
  const cost = r.perSubstep,
    caps = r.hardCaps;
  if (
    !safe(cost.ticks, 1) ||
    !safe(cost.physicalQubits, 1) ||
    !safe(caps.deadlineTicks, 0) ||
    !safe(caps.maximumQubitTicks, 0) ||
    !safe(caps.maximumPhysicalQubits, 0)
  )
    throw new RangeError('Invalid declared serial midpoint cost or hard resource cap');
  const proof = allocateCertifiedPassiveMidpointSteps(r.allocation),
    replay = verifyPassiveMidpointAllocation(r.allocation, proof, r.maxIndependentTransitions);
  if (!proof.certificate || !replay.certificate)
    return { status: 'passive-midpoint-optimum-proof-withheld' as const, scope, certificate: null };
  const n = BigInt(replay.certificate.totalSubsteps),
    totalTicks = n * BigInt(cost.ticks),
    qubitTicks = totalTicks * BigInt(cost.physicalQubits);
  const meets = {
    deadline: totalTicks <= BigInt(caps.deadlineTicks),
    volume: qubitTicks <= BigInt(caps.maximumQubitTicks),
    peak: cost.physicalQubits <= caps.maximumPhysicalQubits,
  };
  if (!Object.values(meets).every(Boolean))
    return {
      status: 'passive-midpoint-uniform-resource-inadmissible' as const,
      scope,
      certificate: null,
    };
  const rows = [];
  let position = 0n;
  for (const [interval, substeps] of proof.certificate.substepsPerInterval.entries())
    for (let k = 0; k < substeps; k++) {
      const end = position + BigInt(cost.ticks);
      rows.push({
        interval,
        substep: k,
        startTick: String(position),
        endTick: String(end),
        physicalQubits: cost.physicalQubits,
        stepDenominator: r.allocation.steps[interval]!.stepDenominator * substeps,
      });
      position = end;
    }
  const ledger = {
    totalTicks: String(totalTicks),
    qubitTicks: String(qubitTicks),
    peakPhysicalQubits: cost.physicalQubits,
  };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, rows, ledger, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-passive-midpoint-resource-artifact' as const,
    scope,
    certificate: {
      proof,
      independentReplay: replay,
      rows,
      ledger,
      artifactDigest: digest,
      hardwareExecuted: false as const,
      quantumSpeedupEstablished: false as const,
    },
  };
}
