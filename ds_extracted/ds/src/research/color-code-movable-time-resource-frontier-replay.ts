import { verifyColorCodeMovableTimeOptimalProgram } from './color-code-movable-time-optimal-program-replay.js';
import type {
  ColorCodeMovableTimeResourceFrontierRequest,
  certifyColorCodeMovableTimeResourceFrontier,
} from './color-code-movable-time-resource-frontier.js';
export type ColorCodeMovableTimeResourceFrontierReport = ReturnType<
  typeof certifyColorCodeMovableTimeResourceFrontier
>;
/** Independently replay every finite cap result, then filter the complete
 * set by pairwise Pareto dominance instead of the producer's ordered
 * strict-decrease scan. Reject omitted rows or fabricated frontier points. */
export function verifyColorCodeMovableTimeResourceFrontier(
  input: ColorCodeMovableTimeResourceFrontierRequest,
  claimed: ColorCodeMovableTimeResourceFrontierReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.candidatePatchCaps.length, 1, 16) ||
    !safe(r.maxMenuOptions, 1, 16) ||
    new Set(r.candidatePatchCaps).size !== r.candidatePatchCaps.length ||
    r.candidatePatchCaps.some((x) => !safe(x, 1, 256))
  )
    throw new RangeError('Invalid bounded color-code resource frontier replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    caps = [...r.candidatePatchCaps].sort((a, b) => a - b);
  if (caps.length > r.maxMenuOptions || c.rows.length !== caps.length)
    return mismatch('complete patch cap population missing');
  const feasible: Array<{ patchCap: number; minimumDeclaredTicks: number }> = [];
  for (const [i, patchCap] of caps.entries()) {
    const row = c.rows[i]!,
      v = verifyColorCodeMovableTimeOptimalProgram(
        { ...r.base, maxResidentAndPhasePatches: patchCap },
        row.proof,
      );
    if (
      row.patchCap !== patchCap ||
      row.minimumDeclaredTicks !== v.certificate?.minimumDeclaredTicks
    )
      return mismatch('finite cap optimum replay differs');
    if (v.certificate.minimumDeclaredTicks !== null)
      feasible.push({ patchCap, minimumDeclaredTicks: v.certificate.minimumDeclaredTicks });
  }
  for (const a of feasible)
    for (const row of c.rows)
      if (
        row.patchCap > a.patchCap &&
        (row.minimumDeclaredTicks === null || row.minimumDeclaredTicks > a.minimumDeclaredTicks)
      )
        return mismatch('nonmonotone patch cap optimum');
  const front = feasible.filter(
    (a) =>
      !feasible.some(
        (b) =>
          b.patchCap <= a.patchCap &&
          b.minimumDeclaredTicks <= a.minimumDeclaredTicks &&
          (b.patchCap < a.patchCap || b.minimumDeclaredTicks < a.minimumDeclaredTicks),
      ),
  );
  if (
    JSON.stringify([
      c.frontier,
      c.completeWithinDeclaredCapMenu,
      c.minimumPhysicalTimeEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([front, true, false, false])
  )
    return mismatch('pairwise patch/time frontier or scope differs');
  return {
    status: 'verified-complete-movable-color-code-resource-time-frontier' as const,
    certificate: {
      frontier: front,
      completeWithinDeclaredCapMenu: true as const,
      minimumPhysicalTimeEstablished: false as const,
    },
  };
}
