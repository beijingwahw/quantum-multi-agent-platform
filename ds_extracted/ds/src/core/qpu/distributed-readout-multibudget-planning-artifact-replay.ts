import { createHash } from 'node:crypto';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
import type {
  DistributedReadoutMultibudgetPlanningArtifactRequest,
  compileDistributedReadoutMultibudgetPlanningArtifact,
} from './distributed-readout-multibudget-planning-artifact.js';
export type DistributedReadoutMultibudgetPlanningArtifactReport = ReturnType<
  typeof compileDistributedReadoutMultibudgetPlanningArtifact
>;
/** Independently replay the finite batch optimum and derive every pair range,
 * declared serial start/end tick and admission threshold. */
export function verifyDistributedReadoutMultibudgetPlanningArtifact(
  input: DistributedReadoutMultibudgetPlanningArtifactRequest,
  claimed: DistributedReadoutMultibudgetPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.directQubitTicks, 1, 1000000) ||
    !safe(r.controlledCallTicks, 1, 1000000) ||
    !safe(r.classicalReplyBitTicks, 0, 1000000) ||
    !safe(r.maximumDeadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid distributed serial timing replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDistributedReadoutExactMultibudget(r.optimization, c.optimizationProof),
    base = c.optimizationProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(base, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentOptimizationReplay)
  )
    return mismatch('exact multibudget plan proof differs');
  let tick = 0,
    pairs = 0;
  const rows = base.batches.map((batch, index) => {
    const start = tick,
      first = pairs;
    tick +=
      batch.queries === 0
        ? batch.transmittedQubits * r.directQubitTicks
        : batch.queries * r.controlledCallTicks +
          batch.classicalReplyBits * r.classicalReplyBitTicks;
    pairs += batch.pairs;
    return {
      index,
      pairStart: first,
      pairEndExclusive: pairs,
      startTick: start,
      endTick: tick,
      method: batch.queries === 0 ? ('one-way-direct' as const) : ('feedback-clock' as const),
      controlledCalls: batch.queries,
      transmittedQubits: batch.transmittedQubits,
      classicalReplyBits: batch.classicalReplyBits,
    };
  });
  if (!Number.isSafeInteger(tick) || pairs !== r.optimization.pairs)
    return mismatch('complete serial pair or tick population differs');
  const deadlineMet = tick <= r.maximumDeadlineTicks,
    admitted = deadlineMet && base.meetsDeclaredFailureTarget,
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, rows, tick, deadlineMet, admitted]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.rows,
      c.artifactDigest,
      c.totalDeclaredTicks,
      c.selectedPlanDeadlineMet,
      c.selectedPlanFailureTargetMet,
      c.admission,
      c.completeTimeConstrainedOptimalityEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-distributed-readout-multibudget-serial-plan',
      'verified-distributed-readout-multibudget-selected-plan-serial-schedule',
      rows,
      digest,
      tick,
      deadlineMet,
      base.meetsDeclaredFailureTarget,
      admitted ? 'admitted-selected-declared-plan' : 'withhold-selected-declared-plan',
      false,
      false,
    ])
  )
    return mismatch('declared selected schedule or threshold differs');
  return {
    status: 'verified-distributed-readout-multibudget-serial-plan' as const,
    certificate: {
      artifactDigest: digest,
      totalDeclaredTicks: tick,
      selectedPlanDeadlineMet: deadlineMet,
      hardwareExecuted: false as const,
    },
  };
}
