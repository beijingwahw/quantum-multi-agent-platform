import { createHash } from 'node:crypto';
import { verifyPassiveMidpointAllocation } from '../../research/exact-passive-midpoint-allocation-replay.js';
import type {
  PassiveMidpointResourceArtifactRequest,
  compilePassiveMidpointResourceArtifact,
} from './passive-midpoint-resource-artifact.js';
export type PassiveMidpointResourceArtifactReport = ReturnType<
  typeof compilePassiveMidpointResourceArtifact
>;
export function verifyPassiveMidpointResourceArtifact(
  input: PassiveMidpointResourceArtifactRequest,
  claimed: PassiveMidpointResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min,
      cost = r.perSubstep,
      caps = r.hardCaps;
    if (
      !safe(cost.ticks, 1) ||
      !safe(cost.physicalQubits, 1) ||
      !safe(caps.deadlineTicks, 0) ||
      !safe(caps.maximumQubitTicks, 0) ||
      !safe(caps.maximumPhysicalQubits, 0)
    )
      return mismatch('Original uniform declared resource model invalid');
    const replay = verifyPassiveMidpointAllocation(
        r.allocation,
        c.proof,
        r.maxIndependentTransitions,
      ),
      allocation = c.proof.certificate;
    if (
      !replay.certificate ||
      Object.is(allocation, null) ||
      JSON.stringify(replay) !== JSON.stringify(c.independentReplay)
    )
      return mismatch('Independent original midpoint allocation replay withheld');
    const denominator = r.allocation.steps.map(
      (s, i) => s.stepDenominator * allocation.substepsPerInterval[i]!,
    );
    const entries = allocation.substepsPerInterval.flatMap((n, interval) =>
      Array.from({ length: n }, (_, substep) => ({ interval, substep })),
    );
    const tick = BigInt(cost.ticks),
      q = BigInt(cost.physicalQubits);
    const rows = entries.map((e, i) => ({
      ...e,
      startTick: String(BigInt(i) * tick),
      endTick: String(BigInt(i + 1) * tick),
      physicalQubits: cost.physicalQubits,
      stepDenominator: denominator[e.interval]!,
    }));
    const total = BigInt(entries.length) * tick,
      volume = total * q;
    if (
      total > BigInt(caps.deadlineTicks) ||
      volume > BigInt(caps.maximumQubitTicks) ||
      cost.physicalQubits > caps.maximumPhysicalQubits
    )
      return mismatch('Original hard declared resource cap violated');
    const ledger = {
      totalTicks: String(total),
      qubitTicks: String(volume),
      peakPhysicalQubits: cost.physicalQubits,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, rows, ledger, replay.certificate]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-passive-midpoint-resource-artifact') ||
      !Object.is(
        p.scope,
        'finite-serial-passive-midpoint-declared-uniform-cost-not-physical-execution',
      ) ||
      JSON.stringify([
        c.rows,
        c.ledger,
        c.artifactDigest,
        c.hardwareExecuted,
        c.quantumSpeedupEstablished,
      ]) !== JSON.stringify([rows, ledger, digest, false, false])
    )
      return mismatch('Original midpoint serial plan ledger or scope differs');
    return {
      status: 'verified-passive-midpoint-declared-resource-artifact' as const,
      certificate: {
        artifactDigest: digest,
        ledger,
        errorUpper: replay.certificate.uncappedErrorUpper,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
