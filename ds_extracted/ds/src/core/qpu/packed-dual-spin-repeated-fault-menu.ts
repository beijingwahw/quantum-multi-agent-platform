import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
export interface PackedDualSpinRepeatedFaultMenuRequest {
  readonly common: {
    readonly dataIds: readonly string[];
    readonly checks: ReadonlyArray<{
      readonly id: string;
      readonly basis: 'X' | 'Z';
      readonly dataIds: readonly string[];
    }>;
    readonly repetitions: number;
    readonly minimumRestrictedDetectorFaultWeight: number;
    readonly maximumPackedDotCount: number;
    readonly maximumCycleTicks: number;
    readonly maximumAncillaLifetimeTicks: number;
  };
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly plan: PackedDualSpinRepeatedFaultArtifactRequest;
  }>;
  readonly maximumAggregateDeclaredWork: number;
}
/** Compare a finite declared original CSS order/rail/readout menu only
 * after each candidate's repeated restricted fault artifact independently
 * verifies. Rank verified eligible candidates by width/dots, maximum
 * lifetime and repeated time; withheld alternatives remain unknown. */
export function selectPackedDualSpinRepeatedFaultMenu(
  input: PackedDualSpinRepeatedFaultMenuRequest,
) {
  const r = structuredClone(input),
    c = r.common,
    scope = 'finite-declared-CSS-dual-conveyor-order-menu-restricted-detector-screen' as const,
    n = r.candidates.length,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 16) ||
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
    throw new RangeError('Invalid full declared CSS order menu caps');
  const normalized = (checks: typeof c.checks) =>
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
      JSON.stringify(normalized(checks as typeof c.checks)) !== JSON.stringify(normalized(c.checks))
    )
      throw new RangeError(
        'Original candidate does not preserve common CSS support, repetition or restricted threshold',
      );
    const budget = [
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
    if (budget.some((x) => !safe(x, 1, 100000000)))
      throw new RangeError('Original candidate declared work limit invalid');
    work += budget.reduce((s, x) => s + x, 0);
  }
  if (work > r.maximumAggregateDeclaredWork)
    throw new RangeError('Original full order menu aggregate work cap exceeded');
  const rows = [],
    proofs = [];
  let best: { id: string; objective: number[] } | null = null;
  const less = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
    return false;
  };
  for (const x of r.candidates) {
    const proof = compilePackedDualSpinRepeatedFaultArtifact(x.plan),
      replay = verifyPackedDualSpinRepeatedFaultArtifact(x.plan, proof);
    proofs.push({ id: x.id, proof, replay });
    if (!replay.certificate) {
      rows.push({
        id: x.id,
        classification: 'restricted-fault-or-order-proof-withheld',
        resources: null,
        restrictedDetectorFaultWeightLowerBound: null,
      });
      continue;
    }
    const e = replay.certificate,
      res = e.repeatedResources,
      admitted =
        res.packedDotCount <= c.maximumPackedDotCount &&
        res.cycleTicks <= c.maximumCycleTicks &&
        res.maximumAncillaLifetimeTicks <= c.maximumAncillaLifetimeTicks &&
        e.restrictedDetectorFaultWeightLowerBound >= c.minimumRestrictedDetectorFaultWeight;
    rows.push({
      id: x.id,
      classification: admitted
        ? 'verified-declared-resource-and-restricted-fault-caps'
        : 'declared-resource-cap-exceeded',
      resources: res,
      restrictedDetectorFaultWeightLowerBound: e.restrictedDetectorFaultWeightLowerBound,
    });
    const obj = [
      res.width,
      res.packedDotCount,
      res.maximumAncillaLifetimeTicks,
      res.sumAncillaLifetimeTicks,
      res.totalRepeatedCycleTicks,
    ];
    if (admitted && (!best || less(obj, best.objective))) best = { id: x.id, objective: obj };
  }
  const selectedId = best?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, proofs, rows, selectedId]))
      .digest('hex');
  return {
    status: 'verified-declared-packed-dual-spin-repeated-fault-menu' as const,
    scope,
    certificate: {
      rows,
      proofs,
      selectedId,
      artifactDigest,
      minimumAmongVerifiedDeclaredCandidatesEstablished: selectedId !== null,
      globalOrderOrPhysicalTimingOptimumEstablished: false as const,
      fullPhysicalCircuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
