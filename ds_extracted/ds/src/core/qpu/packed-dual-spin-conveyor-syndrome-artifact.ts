import { createHash } from 'node:crypto';
import {
  optimizePackedDualSpinConveyorTiming,
  type PackedDualSpinConveyorTimingRequest,
} from '../../research/packed-dual-spin-conveyor-timing.js';
import { verifyPackedDualSpinConveyorTiming } from '../../research/packed-dual-spin-conveyor-timing-replay.js';
import {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from '../../research/abstract-css-syndrome-order-equivalence.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from '../../research/abstract-css-syndrome-order-equivalence-replay.js';
export interface PackedDualSpinConveyorSyndromeArtifactRequest {
  readonly timing: PackedDualSpinConveyorTimingRequest;
  readonly maximumIndependentTimingWork: number;
  readonly maximumAbstractObservableWork: number;
  readonly maximumIndependentAbstractWork: number;
}
export function compilePackedDualSpinConveyorSyndromeArtifact(
  input: PackedDualSpinConveyorSyndromeArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-packed-dual-conveyor-synchronized-timing-and-ideal-abstract-CSS-permutation' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
    !safe(r.maximumAbstractObservableWork, 1, 10000000) ||
    !safe(r.maximumIndependentAbstractWork, 1, 10000000)
  )
    throw new RangeError('Invalid dual syndrome artifact replay budget');
  const timing = optimizePackedDualSpinConveyorTiming(r.timing),
    timingReplay = verifyPackedDualSpinConveyorTiming(
      r.timing,
      timing,
      r.maximumIndependentTimingWork,
    );
  if (!timing.certificate || !timingReplay.certificate)
    return { status: 'dual-conveyor-syndrome-timing-withheld' as const, scope, certificate: null };
  const t = timingReplay.certificate.timing,
    placement = r.timing.readouts[0].placement,
    basis = new Map(r.timing.checkOrders.map((x) => [x.checkId, x.basis])),
    edges = new Map(placement.interactions.map((x) => [x.id, x]));
  const model: AbstractCssSyndromeOrderEquivalenceRequest = {
    dataIds: placement.dataIds,
    checks: placement.conveyorRails.flatMap((rail) =>
      rail.checkIds.map((id) => ({
        id,
        basis: basis.get(id)!,
        dataIds: placement.interactions.filter((e) => e.checkId === id).map((e) => e.dataId),
      })),
    ),
    gateOrder: t.gateStops.flatMap((s) => s.interactionIds.map((id) => edges.get(id)!)),
    maximumWork: r.maximumAbstractObservableWork,
  };
  const syndrome = certifyAbstractCssSyndromeOrderEquivalence(model),
    syndromeReplay = verifyAbstractCssSyndromeOrderEquivalence(
      model,
      syndrome,
      r.maximumIndependentAbstractWork,
    );
  if (!syndromeReplay.certificate?.idealAbstractCnotPermutationEquivalent)
    return {
      status: 'dual-conveyor-abstract-syndrome-equivalence-withheld' as const,
      scope,
      certificate: null,
    };
  const placed =
    timing.certificate.readoutProofs[0]!.certificate?.placementReplay.certificate?.placement;
  if (!placed) throw new Error('Original dual placement proof missing');
  const resources = {
    width: placed.width,
    packedDotCount: placed.packedDotCount,
    cycleTicks: t.cycleTicks,
    maximumAncillaLifetimeTicks: t.maximumLifetimeTicks,
    sumAncillaLifetimeTicks: t.sumLifetimeTicks,
  };
  const gateStops = t.gateStops.map((s) => ({
    ...s,
    directedCNOTs: s.interactionIds.map((id) => {
      const e = edges.get(id)!,
        x = basis.get(e.checkId) === 'X';
      return { id, control: x ? e.checkId : e.dataId, target: x ? e.dataId : e.checkId };
    }),
  }));
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([
        r,
        timingReplay.certificate,
        model,
        syndromeReplay.certificate,
        resources,
        gateStops,
        t.readoutStops,
      ]),
    )
    .digest('hex');
  return {
    status: 'compiled-verified-packed-dual-conveyor-syndrome-artifact' as const,
    scope,
    certificate: {
      timing,
      timingReplay,
      syndromeModel: model,
      syndrome,
      syndromeReplay,
      resources,
      gateStops,
      readoutStops: t.readoutStops,
      artifactDigest,
      idealAbstractCnotPermutationEquivalent: true as const,
      physicalPulseScheduleEstablished: false as const,
      fullCircuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
