import { createHash } from 'node:crypto';
import { verifyPackedDualSpinConveyorTiming } from '../../research/packed-dual-spin-conveyor-timing-replay.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from '../../research/abstract-css-syndrome-order-equivalence-replay.js';
import type {
  PackedDualSpinConveyorSyndromeArtifactRequest,
  compilePackedDualSpinConveyorSyndromeArtifact,
} from './packed-dual-spin-conveyor-syndrome-artifact.js';
export type PackedDualSpinConveyorSyndromeArtifactReport = ReturnType<
  typeof compilePackedDualSpinConveyorSyndromeArtifact
>;
export function verifyPackedDualSpinConveyorSyndromeArtifact(
  input: PackedDualSpinConveyorSyndromeArtifactRequest,
  claimed: PackedDualSpinConveyorSyndromeArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
      !safe(r.maximumAbstractObservableWork, 1, 10000000) ||
      !safe(r.maximumIndependentAbstractWork, 1, 10000000)
    )
      return mismatch('Original dual syndrome budget invalid');
    const timing = verifyPackedDualSpinConveyorTiming(
      r.timing,
      c.timing,
      r.maximumIndependentTimingWork,
    );
    if (
      !timing.certificate ||
      !c.timing.certificate ||
      JSON.stringify(timing) !== JSON.stringify(c.timingReplay)
    )
      return mismatch('Original fixed dual conveyor timing proof withheld');
    const t = timing.certificate.timing,
      placement = r.timing.readouts[0].placement,
      ordered = t.gateStops.flatMap((s) => s.interactionIds);
    const model = {
      dataIds: placement.dataIds,
      checks: placement.conveyorRails.flatMap((rail) =>
        rail.checkIds.map((id) => ({
          id,
          basis: r.timing.checkOrders.find((x) => x.checkId === id)!.basis,
          dataIds: placement.interactions.filter((e) => e.checkId === id).map((x) => x.dataId),
        })),
      ),
      gateOrder: ordered.map((id) => placement.interactions.find((e) => e.id === id)!),
      maximumWork: r.maximumAbstractObservableWork,
    };
    if (JSON.stringify(model) !== JSON.stringify(c.syndromeModel))
      return mismatch('Original actual timed CSS manifest differs');
    const syndrome = verifyAbstractCssSyndromeOrderEquivalence(
      model,
      c.syndrome,
      r.maximumIndependentAbstractWork,
    );
    if (
      !syndrome.certificate ||
      !syndrome.certificate.idealAbstractCnotPermutationEquivalent ||
      JSON.stringify(syndrome) !== JSON.stringify(c.syndromeReplay)
    )
      return mismatch('Original timed canonical abstract CSS extraction not established');
    const placed =
      c.timing.certificate.readoutProofs[0]!.certificate?.placementReplay.certificate?.placement;
    if (!placed) return mismatch('Original dual placement proof missing');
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
        const e = placement.interactions.find((x) => x.id === id)!,
          x = r.timing.checkOrders.find((x) => x.checkId === e.checkId)!.basis === 'X';
        return { id, control: x ? e.checkId : e.dataId, target: x ? e.dataId : e.checkId };
      }),
    }));
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          timing.certificate,
          model,
          syndrome.certificate,
          resources,
          gateStops,
          t.readoutStops,
        ]),
      )
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-packed-dual-conveyor-syndrome-artifact') ||
      !Object.is(
        p.scope,
        'finite-packed-dual-conveyor-synchronized-timing-and-ideal-abstract-CSS-permutation',
      ) ||
      JSON.stringify([
        c.resources,
        c.gateStops,
        c.readoutStops,
        c.artifactDigest,
        c.idealAbstractCnotPermutationEquivalent,
        c.physicalPulseScheduleEstablished,
        c.fullCircuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([resources, gateStops, t.readoutStops, digest, true, false, false, false])
    )
      return mismatch('Original dual conductor resource artifact or abstract scope differs');
    return {
      status: 'verified-packed-dual-conveyor-syndrome-artifact' as const,
      certificate: {
        artifactDigest: digest,
        resources,
        idealAbstractCnotPermutationEquivalent: true as const,
        fullCircuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
