import { createHash } from 'node:crypto';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import type {
  PackedDualSpinRepeatedFaultMenuRequest,
  selectPackedDualSpinRepeatedFaultMenu,
} from './packed-dual-spin-repeated-fault-menu.js';
export type PackedDualSpinRepeatedFaultMenuReport = ReturnType<
  typeof selectPackedDualSpinRepeatedFaultMenu
>;
export function verifyPackedDualSpinRepeatedFaultMenu(
  input: PackedDualSpinRepeatedFaultMenuRequest,
  claimed: PackedDualSpinRepeatedFaultMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    q = p.certificate,
    c = r.common,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (Object.is(q, null)) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.candidates.length,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 16) ||
      q.proofs.length !== n ||
      new Set(r.candidates.map((x) => x.id)).size !== n ||
      r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
      !safe(c.dataIds.length, 1, 16) ||
      !safe(c.checks.length, 1, 16) ||
      new Set(c.dataIds).size !== c.dataIds.length ||
      new Set(c.checks.map((x) => x.id)).size !== c.checks.length ||
      !safe(c.repetitions, 1, 4) ||
      !safe(c.minimumRestrictedDetectorFaultWeight, 1, 4) ||
      !safe(c.maximumPackedDotCount, 1, 96) ||
      !safe(c.maximumCycleTicks, 1, 1000000000) ||
      !safe(c.maximumAncillaLifetimeTicks, 1, 1000000000) ||
      !safe(r.maximumAggregateDeclaredWork, 1, 10000000000)
    )
      return mismatch('Original complete CSS order menu caps or candidate population invalid');
    const normalized = (
      checks: ReadonlyArray<{ id: string; basis: string | undefined; dataIds: readonly string[] }>,
    ) =>
      checks
        .map((x) => ({ id: x.id, basis: x.basis, dataIds: [...x.dataIds].sort() }))
        .sort((a, b) => a.id.localeCompare(b.id));
    let work = 0;
    for (const x of r.candidates) {
      const p = x.plan,
        t = p.syndrome.timing,
        placement = t.readouts[0].placement,
        checks = placement.conveyorRails.flatMap((rail) =>
          rail.checkIds.map((id) => ({
            id,
            basis: t.checkOrders.find((x) => x.checkId === id)?.basis,
            dataIds: placement.interactions.filter((e) => e.checkId === id).map((e) => e.dataId),
          })),
        );
      if (
        p.repetitions !== c.repetitions ||
        p.minimumRestrictedDetectorFaultWeight !== c.minimumRestrictedDetectorFaultWeight ||
        JSON.stringify(placement.dataIds) !== JSON.stringify(c.dataIds) ||
        checks.some((x) => !x.basis) ||
        JSON.stringify(normalized(checks)) !== JSON.stringify(normalized(c.checks))
      )
        return mismatch('Original candidate changes common CSS supports or restricted threshold');
      const budgets = [
        p.maximumFaultWork,
        p.maximumIndependentFaultWork,
        p.maximumAggregateOrderWork,
        p.syndrome.maximumIndependentTimingWork,
        p.syndrome.maximumAbstractObservableWork,
        p.syndrome.maximumIndependentAbstractWork,
        t.maximumSearchWork,
        t.maximumIndependentReadoutWork,
        ...t.readouts.flatMap((x) => [
          x.maximumMatchingWork,
          x.maximumIndependentPlacementWork,
          x.placement.maximumWork,
        ]),
      ];
      if (budgets.some((x) => !safe(x, 1, 100000000)))
        return mismatch('Original candidate work cap invalid');
      work += budgets.reduce((s, v) => s + v, 0);
    }
    if (work > r.maximumAggregateDeclaredWork)
      return mismatch('Original full CSS order menu aggregate budget exceeded');
    const rows: typeof q.rows = [];
    for (const [i, x] of r.candidates.entries()) {
      const evidence = q.proofs[i]!;
      if (evidence.id !== x.id) return mismatch('Original candidate evidence identity differs');
      const replay = verifyPackedDualSpinRepeatedFaultArtifact(x.plan, evidence.proof);
      if (JSON.stringify(replay) !== JSON.stringify(evidence.replay))
        return mismatch('Original candidate repeated fault proof replay differs');
      if (!replay.certificate) {
        rows.push({
          id: x.id,
          classification: 'restricted-fault-or-order-proof-withheld',
          resources: null,
          restrictedDetectorFaultWeightLowerBound: null,
        });
        continue;
      }
      const v = replay.certificate,
        res = v.repeatedResources,
        admitted =
          res.packedDotCount <= c.maximumPackedDotCount &&
          res.cycleTicks <= c.maximumCycleTicks &&
          res.maximumAncillaLifetimeTicks <= c.maximumAncillaLifetimeTicks &&
          v.restrictedDetectorFaultWeightLowerBound >= c.minimumRestrictedDetectorFaultWeight;
      rows.push({
        id: x.id,
        classification: admitted
          ? 'verified-declared-resource-and-restricted-fault-caps'
          : 'declared-resource-cap-exceeded',
        resources: res,
        restrictedDetectorFaultWeightLowerBound: v.restrictedDetectorFaultWeightLowerBound,
      });
    }
    const eligible = rows
      .map((row, i) => ({ row, i }))
      .filter(
        (x) => x.row.classification === 'verified-declared-resource-and-restricted-fault-caps',
      );
    const objective = (res: NonNullable<(typeof rows)[number]['resources']>) => [
      res.width,
      res.packedDotCount,
      res.maximumAncillaLifetimeTicks,
      res.sumAncillaLifetimeTicks,
      res.totalRepeatedCycleTicks,
    ];
    eligible.sort((a, b) => {
      const x = objective(a.row.resources!),
        y = objective(b.row.resources!);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
      return a.i - b.i;
    });
    const selectedId = eligible[0]?.row.id ?? null,
      digest = createHash('sha256')
        .update(JSON.stringify([r, q.proofs, rows, selectedId]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-packed-dual-spin-repeated-fault-menu') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-dual-conveyor-order-menu-restricted-detector-screen',
      ) ||
      JSON.stringify([
        q.rows,
        q.selectedId,
        q.artifactDigest,
        q.minimumAmongVerifiedDeclaredCandidatesEstablished,
        q.globalOrderOrPhysicalTimingOptimumEstablished,
        q.fullPhysicalCircuitDistanceEstablished,
        q.hardwareExecuted,
      ]) !== JSON.stringify([rows, selectedId, digest, selectedId !== null, false, false, false])
    )
      return mismatch('Original verified-only candidate ranking or scope differs');
    return {
      status: 'verified-packed-dual-spin-repeated-fault-menu-replay' as const,
      certificate: { selectedId, rows, artifactDigest: digest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
