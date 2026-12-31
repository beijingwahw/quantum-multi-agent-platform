import { createHash } from 'node:crypto';
import { verifyNeutralAtomMultiprogramPlanningArtifact } from './neutral-atom-multiprogram-planning-artifact-replay.js';
import type {
  NeutralAtomMultiprogramMenuRequest,
  selectNeutralAtomMultiprogramMenu,
} from './neutral-atom-multiprogram-menu.js';
export type NeutralAtomMultiprogramMenuReport = ReturnType<
  typeof selectNeutralAtomMultiprogramMenu
>;
export function verifyNeutralAtomMultiprogramMenu(
  input: NeutralAtomMultiprogramMenuRequest,
  claimed: NeutralAtomMultiprogramMenuReport,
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
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 20000000;
  if (
    !['makespan-then-turnaround', 'turnaround-then-makespan'].includes(r.objective) ||
    r.candidates.length < 1 ||
    r.candidates.length > 256 ||
    ![
      r.maximumAggregateSearchWork,
      r.maximumAggregateIndependentWork,
      r.maximumAggregateCompositionWork,
      r.common.maxSearchWork,
      r.common.resources.maxIndependentWork,
      r.common.composition.maxWork,
    ].every(positive) ||
    BigInt(r.candidates.length) * BigInt(r.common.maxSearchWork) >
      BigInt(r.maximumAggregateSearchWork) ||
    BigInt(r.candidates.length) * BigInt(r.common.resources.maxIndependentWork) >
      BigInt(r.maximumAggregateIndependentWork) ||
    BigInt(r.candidates.length) * BigInt(r.common.composition.maxWork) >
      BigInt(r.maximumAggregateCompositionWork) ||
    c.proofs.length !== r.candidates.length ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim())
  )
    return mismatch('Invalid complete original menu or aggregate cap');
  const rows = [],
    eligible: Array<{ id: string; index: number; first: bigint; second: bigint }> = [];
  for (let i = 0; i < r.candidates.length; i++) {
    const candidate = r.candidates[i]!,
      actual = c.proofs[i]!;
    if (actual.id !== candidate.id) return mismatch('Original candidate identity differs');
    const request = {
      ...r.common,
      composition: { ...r.common.composition, composition: candidate.sequence },
      placements: candidate.placements,
    };
    const replay = verifyNeutralAtomMultiprogramPlanningArtifact(request, actual.proof);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(actual.replay))
      return mismatch('Original candidate proof or replay differs');
    const v = replay.certificate,
      turn =
        v.completion === null
          ? null
          : v.completion.reduce((s, x) => s + BigInt(x.turnaroundTicksToLastNativePulse), 0n);
    rows.push({
      id: candidate.id,
      admitted: v.admitted,
      makespanTicks: v.metrics.minimumTicks,
      sumTurnaroundTicksToLastNativePulse: turn === null ? null : String(turn),
    });
    if (v.admitted && turn !== null && v.metrics.minimumTicks !== null) {
      const span = BigInt(v.metrics.minimumTicks);
      eligible.push({
        id: candidate.id,
        index: i,
        first: r.objective === 'makespan-then-turnaround' ? span : turn,
        second: r.objective === 'makespan-then-turnaround' ? turn : span,
      });
    }
  }
  eligible.sort((a, b) =>
    a.first < b.first
      ? -1
      : a.first > b.first
        ? 1
        : a.second < b.second
          ? -1
          : a.second > b.second
            ? 1
            : a.index - b.index,
  );
  const selectedId = eligible[0]?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, c.proofs, rows, selectedId]))
      .digest('hex');
  if (
    !Object.is(p.status, 'verified-finite-multiprogram-menu-selection') ||
    !Object.is(p.scope, 'verified-finite-multiprogram-composition-menu') ||
    JSON.stringify([
      c.selectedId,
      c.rows,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalRuntimeOptimumProved,
    ]) !== JSON.stringify([selectedId, rows, artifactDigest, false, false])
  )
    return mismatch('Finite menu ranking, scope or digest differs');
  return {
    status: 'verified-finite-multiprogram-menu' as const,
    certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
  };
}
