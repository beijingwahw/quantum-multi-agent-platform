import { createHash } from 'node:crypto';
import { verifyPackedDualSpinConveyorSyndromeArtifact } from './packed-dual-spin-conveyor-syndrome-artifact-replay.js';
import { verifyAbstractCssRepeatedRoundFaultCensus } from '../../research/abstract-css-repeated-round-fault-census-replay.js';
import type {
  PackedDualSpinRepeatedFaultArtifactRequest,
  compilePackedDualSpinRepeatedFaultArtifact,
} from './packed-dual-spin-repeated-fault-artifact.js';
export type PackedDualSpinRepeatedFaultArtifactReport = ReturnType<
  typeof compilePackedDualSpinRepeatedFaultArtifact
>;
export function verifyPackedDualSpinRepeatedFaultArtifact(
  input: PackedDualSpinRepeatedFaultArtifactRequest,
  claimed: PackedDualSpinRepeatedFaultArtifactReport,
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
      !safe(r.repetitions, 1, 4) ||
      !safe(r.maximumFaultWeight, 1, 3) ||
      !safe(r.minimumRestrictedDetectorFaultWeight, 1, r.maximumFaultWeight + 1) ||
      !safe(r.maximumIndependentFaultWork, 1, 100000000)
    )
      return mismatch('Original repeated dual fault threshold or work invalid');
    const syndrome = verifyPackedDualSpinConveyorSyndromeArtifact(r.syndrome, c.syndrome);
    if (
      !syndrome.certificate ||
      Object.is(c.syndrome.certificate, null) ||
      JSON.stringify(syndrome) !== JSON.stringify(c.syndromeReplay)
    )
      return mismatch('Original canonical dual timing proof withheld');
    const s = c.syndrome.certificate,
      model = s.syndromeModel,
      stops = s.gateStops,
      cycle = syndrome.certificate.resources.cycleTicks,
      basisTicks = r.syndrome.timing.basisChangeTicks;
    const gateIndices = stops.map((_, i) =>
        stops.slice(0, i).reduce((s, v) => s + v.interactionIds.length, 0),
      ),
      idleIntervals = [];
    for (let roundIndex = 0; roundIndex < r.repetitions; roundIndex++)
      for (const dataId of model.dataIds) {
        const related = stops.flatMap((stop, i) =>
          stop.interactionIds.some(
            (id) => model.gateOrder.find((e) => e.id === id)!.dataId === dataId,
          )
            ? [{ stop, index: gateIndices[i]! }]
            : [],
        );
        let ordinal = 0;
        for (const [i, row] of related.entries()) {
          const startTick = i === 0 ? 0 : related[i - 1]!.stop.gateEndTick,
            endTick =
              row.stop.gateStartTick - (row.stop.basisChanges.includes(dataId) ? basisTicks : 0);
          if (startTick < endTick)
            idleIntervals.push({
              id: JSON.stringify([roundIndex, dataId, ordinal++]),
              roundIndex,
              beforeGateIndex: row.index,
              dataId,
              startTick,
              endTick,
            });
        }
        const startTick = related[related.length - 1]?.stop.gateEndTick ?? 0;
        if (startTick < cycle)
          idleIntervals.push({
            id: JSON.stringify([roundIndex, dataId, ordinal]),
            roundIndex,
            beforeGateIndex: model.gateOrder.length,
            dataId,
            startTick,
            endTick: cycle,
          });
      }
    if (
      idleIntervals.length > 128 ||
      JSON.stringify(idleIntervals) !== JSON.stringify(c.idleIntervals)
    )
      return mismatch('Original actual timed idle interval location manifest differs');
    const faultModel = {
      rounds: Array.from({ length: r.repetitions }, () => model),
      idleLocations: idleIntervals.map(({ id, roundIndex, beforeGateIndex, dataId }) => ({
        id,
        roundIndex,
        beforeGateIndex,
        dataId,
      })),
      maximumIndependentOrderWorkPerRound: r.maximumIndependentOrderWorkPerRound,
      maximumAggregateOrderWork: r.maximumAggregateOrderWork,
      maximumFaultWeight: r.maximumFaultWeight,
      maximumFaultCombinations: r.maximumFaultCombinations,
      maximumFaultWork: r.maximumFaultWork,
    };
    if (JSON.stringify(faultModel) !== JSON.stringify(c.faultModel))
      return mismatch('Original repeated abstract fault model differs');
    const fault = verifyAbstractCssRepeatedRoundFaultCensus(
      faultModel,
      c.fault,
      r.maximumIndependentFaultWork,
    );
    if (
      !fault.certificate ||
      JSON.stringify(fault) !== JSON.stringify(c.faultReplay) ||
      fault.certificate.restrictedDetectorFaultWeightLowerBound <
        r.minimumRestrictedDetectorFaultWeight
    )
      return mismatch('Original restricted detector threshold proof withheld');
    const repeatedResources = {
        ...syndrome.certificate.resources,
        repetitions: r.repetitions,
        totalRepeatedCycleTicks: cycle * r.repetitions,
      },
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            syndrome.certificate,
            idleIntervals,
            faultModel,
            fault.certificate,
            repeatedResources,
          ]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-packed-dual-conveyor-repeated-fault-artifact') ||
      !Object.is(
        p.scope,
        'finite-packed-dual-conveyor-repeated-abstract-CSS-declared-idle-interval-fault-artifact',
      ) ||
      JSON.stringify([
        c.repeatedResources,
        c.restrictedDetectorFaultWeightLowerBound,
        c.artifactDigest,
        c.oneIdleFaultLocationPerDeclaredInterval,
        c.fullPhysicalCircuitDistanceEstablished,
        c.physicalNoiseCalibrationEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          repeatedResources,
          fault.certificate.restrictedDetectorFaultWeightLowerBound,
          digest,
          true,
          false,
          false,
          false,
        ])
    )
      return mismatch(
        'Original repeated timed resources, fault threshold or physical scope differs',
      );
    return {
      status: 'verified-packed-dual-conveyor-repeated-fault-artifact' as const,
      certificate: {
        artifactDigest: digest,
        repeatedResources,
        restrictedDetectorFaultWeightLowerBound:
          fault.certificate.restrictedDetectorFaultWeightLowerBound,
        fullPhysicalCircuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
