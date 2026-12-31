import { createHash } from 'node:crypto';
import type { TaskPriority } from '../../types/quantum-types.js';
import { verifyNeutralAtomMultiprogramMenu } from './neutral-atom-multiprogram-menu-replay.js';
import type {
  NeutralAtomPriorityMultiprogramMenuRequest,
  selectNeutralAtomPriorityMultiprogramMenu,
} from './neutral-atom-priority-multiprogram-menu.js';
export type NeutralAtomPriorityMultiprogramMenuReport = ReturnType<
  typeof selectNeutralAtomPriorityMultiprogramMenu
>;
export function verifyNeutralAtomPriorityMultiprogramMenu(
  input: NeutralAtomPriorityMultiprogramMenuRequest,
  claimed: NeutralAtomPriorityMultiprogramMenuReport,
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
  const tiers: readonly TaskPriority[] = ['critical', 'high', 'medium', 'low'],
    jobs = r.menu.common.composition.jobs;
  if (
    r.jobPriorities.length !== jobs.length ||
    r.jobPriorities.some((x, i) => x.jobId !== jobs[i]!.id || !tiers.includes(x.priority))
  )
    return mismatch('Original priority manifest differs');
  const replay = verifyNeutralAtomMultiprogramMenu(
    { ...r.menu, objective: 'makespan-then-turnaround' },
    c.proof,
  );
  if (!replay.certificate || Object.is(c.proof.certificate, null))
    return mismatch('Original complete menu proof withheld');
  const rows = [],
    eligible: Array<{ id: string; index: number; values: bigint[] }> = [];
  for (let index = 0; index < c.proof.certificate.proofs.length; index++) {
    const x = c.proof.certificate.proofs[index]!,
      original = x.replay.certificate;
    if (Object.is(original, null) || Object.is(original, undefined))
      return mismatch('Original verified candidate missing');
    let values: bigint[] | null = null;
    if (
      original.admitted &&
      original.completion !== null &&
      original.metrics.minimumTicks !== null
    ) {
      values = tiers.map((t) =>
        r.jobPriorities
          .filter((p) => p.priority === t)
          .reduce((sum, p) => {
            const entry = original.completion!.find((j) => j.jobId === p.jobId);
            if (!entry) throw new Error('Missing original priority completion');
            return sum + BigInt(entry.turnaroundTicksToLastNativePulse);
          }, 0n),
      );
      values.push(BigInt(original.metrics.minimumTicks));
      eligible.push({ id: x.id, index, values });
    }
    rows.push({ id: x.id, admitted: original.admitted, objective: values?.map(String) ?? null });
  }
  eligible.sort((a, b) => {
    for (let i = 0; i < a.values.length; i++) {
      if (a.values[i]! < b.values[i]!) return -1;
      if (a.values[i]! > b.values[i]!) return 1;
    }
    return a.index - b.index;
  });
  const selectedId = eligible[0]?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, c.proof, replay, rows, selectedId]))
      .digest('hex');
  if (
    !Object.is(p.status, 'verified-priority-lexicographic-multiprogram-selection') ||
    !Object.is(p.scope, 'verified-finite-priority-lexicographic-multiprogram-menu') ||
    JSON.stringify([
      c.selectedId,
      c.rows,
      c.objectiveOrder,
      c.replay,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalRuntimeOptimumProved,
    ]) !==
      JSON.stringify([
        selectedId,
        rows,
        [
          'critical-turnaround',
          'high-turnaround',
          'medium-turnaround',
          'low-turnaround',
          'makespan',
        ],
        replay,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('Original priority ranking, objective order, scope or digest differs');
  return {
    status: 'verified-priority-lexicographic-multiprogram-menu' as const,
    certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
  };
}
