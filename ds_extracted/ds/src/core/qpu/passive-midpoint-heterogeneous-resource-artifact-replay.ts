import { createHash } from 'node:crypto';
import { verifyHeterogeneousPassiveMidpointAllocation } from '../../research/exact-passive-midpoint-heterogeneous-allocation-replay.js';
import type {
  PassiveMidpointHeterogeneousResourceArtifactRequest,
  compilePassiveMidpointHeterogeneousResourceArtifact,
} from './passive-midpoint-heterogeneous-resource-artifact.js';
export type PassiveMidpointHeterogeneousResourceArtifactReport = ReturnType<
  typeof compilePassiveMidpointHeterogeneousResourceArtifact
>;
export function verifyPassiveMidpointHeterogeneousResourceArtifact(
  input: PassiveMidpointHeterogeneousResourceArtifactRequest,
  claimed: PassiveMidpointHeterogeneousResourceArtifactReport,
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
    const replay = verifyHeterogeneousPassiveMidpointAllocation(
      r.allocation,
      c.proof,
      r.maximumIndependentTransitions,
    );
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.independentReplay))
      return mismatch('Independent original heterogeneous optimum replay withheld');
    const counts = replay.certificate.counts,
      model = r.allocation;
    const timeBefore = (i: number) =>
      model.intervalCosts
        .slice(0, i)
        .reduce((sum, c, j) => sum + BigInt(c.ticks) * BigInt(counts[j]!), 0n);
    const volumeBefore = (i: number) =>
      model.intervalCosts
        .slice(0, i)
        .reduce(
          (sum, c, j) => sum + BigInt(c.ticks) * BigInt(c.physicalQubits) * BigInt(counts[j]!),
          0n,
        );
    const rows = counts.flatMap((n, interval) => {
      const s = model.steps[interval]!,
        cost = model.intervalCosts[interval]!,
        t = BigInt(cost.ticks),
        q = BigInt(cost.physicalQubits);
      return Array.from({ length: n }, (_, substep) => ({
        interval,
        substep,
        startTick: String(timeBefore(interval) + BigInt(substep) * t),
        endTick: String(timeBefore(interval) + BigInt(substep + 1) * t),
        cumulativeQubitTicks: String(volumeBefore(interval) + BigInt(substep + 1) * t * q),
        physicalQubits: cost.physicalQubits,
        stepNumerator: s.stepNumerator,
        stepDenominator: s.stepDenominator * n,
      }));
    });
    const ledger = {
      totalTicks: String(timeBefore(counts.length)),
      qubitTicks: String(volumeBefore(counts.length)),
      peakPhysicalQubits: Math.max(...model.intervalCosts.map((x) => x.physicalQubits)),
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, rows, ledger, replay.certificate]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-heterogeneous-midpoint-resource-artifact') ||
      !Object.is(
        p.scope,
        'finite-declared-heterogeneous-optimum-serial-midpoint-resource-artifact',
      ) ||
      JSON.stringify([
        c.rows,
        c.ledger,
        c.artifactDigest,
        c.hardwareExecuted,
        c.quantumSpeedupEstablished,
      ]) !== JSON.stringify([rows, ledger, digest, false, false])
    )
      return mismatch(
        'Original heterogeneous serial resource artifact rows, digest or scope differs',
      );
    return {
      status: 'verified-heterogeneous-midpoint-resource-artifact' as const,
      certificate: {
        artifactDigest: digest,
        ledger,
        errorUpper: replay.certificate.errorUpper,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
