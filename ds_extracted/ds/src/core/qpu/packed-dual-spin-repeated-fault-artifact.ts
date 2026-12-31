import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinConveyorSyndromeArtifact,
  type PackedDualSpinConveyorSyndromeArtifactRequest,
} from './packed-dual-spin-conveyor-syndrome-artifact.js';
import { verifyPackedDualSpinConveyorSyndromeArtifact } from './packed-dual-spin-conveyor-syndrome-artifact-replay.js';
import {
  censusAbstractCssRepeatedRoundFaults,
  type AbstractCssRepeatedRoundFaultCensusRequest,
} from '../../research/abstract-css-repeated-round-fault-census.js';
import { verifyAbstractCssRepeatedRoundFaultCensus } from '../../research/abstract-css-repeated-round-fault-census-replay.js';
export interface PackedDualSpinRepeatedFaultArtifactRequest {
  readonly syndrome: PackedDualSpinConveyorSyndromeArtifactRequest;
  readonly repetitions: number;
  readonly maximumIndependentOrderWorkPerRound: number;
  readonly maximumAggregateOrderWork: number;
  readonly maximumFaultWeight: number;
  readonly maximumFaultCombinations: number;
  readonly maximumFaultWork: number;
  readonly maximumIndependentFaultWork: number;
  readonly minimumRestrictedDetectorFaultWeight: number;
}
/** Derive coarse data idle fault locations from original timed intervals,
 * then authenticate the repeated abstract CSS gate/prep/measurement/idle
 * detector model. Each interval is one declared Pauli fault location,
 * not a physical duration-scaled noise channel. */
export function compilePackedDualSpinRepeatedFaultArtifact(
  input: PackedDualSpinRepeatedFaultArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-packed-dual-conveyor-repeated-abstract-CSS-declared-idle-interval-fault-artifact' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.repetitions, 1, 4) ||
    !safe(r.maximumFaultWeight, 1, 3) ||
    !safe(r.minimumRestrictedDetectorFaultWeight, 1, r.maximumFaultWeight + 1) ||
    !safe(r.maximumIndependentFaultWork, 1, 100000000)
  )
    throw new RangeError(
      'Invalid repeated dual-conveyor fault artifact threshold or replay budget',
    );
  const syndrome = compilePackedDualSpinConveyorSyndromeArtifact(r.syndrome),
    syndromeReplay = verifyPackedDualSpinConveyorSyndromeArtifact(r.syndrome, syndrome);
  if (!syndrome.certificate || !syndromeReplay.certificate)
    return {
      status: 'dual-repeated-fault-syndrome-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const model = syndrome.certificate.syndromeModel,
    data = model.dataIds,
    edges = new Map(model.gateOrder.map((x) => [x.id, x])),
    stops = syndrome.certificate.gateStops,
    cycle = syndrome.certificate.resources.cycleTicks,
    basisTicks = r.syndrome.timing.basisChangeTicks;
  const idleIntervals = [];
  for (let roundIndex = 0; roundIndex < r.repetitions; roundIndex++) {
    for (const dataId of data) {
      let priorEnd = 0,
        gateIndex = 0,
        ordinal = 0;
      for (const stop of stops) {
        if (stop.interactionIds.some((x) => edges.get(x)!.dataId === dataId)) {
          const idleEnd =
            stop.gateStartTick - (stop.basisChanges.includes(dataId) ? basisTicks : 0);
          if (priorEnd < idleEnd)
            idleIntervals.push({
              id: JSON.stringify([roundIndex, dataId, ordinal++]),
              roundIndex,
              beforeGateIndex: gateIndex,
              dataId,
              startTick: priorEnd,
              endTick: idleEnd,
            });
          priorEnd = stop.gateEndTick;
        }
        gateIndex += stop.interactionIds.length;
      }
      if (priorEnd < cycle)
        idleIntervals.push({
          id: JSON.stringify([roundIndex, dataId, ordinal]),
          roundIndex,
          beforeGateIndex: gateIndex,
          dataId,
          startTick: priorEnd,
          endTick: cycle,
        });
    }
  }
  if (idleIntervals.length > 128)
    return {
      status: 'dual-repeated-fault-idle-population-withheld' as const,
      scope,
      certificate: null,
    };
  const faultModel: AbstractCssRepeatedRoundFaultCensusRequest = {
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
  const fault = censusAbstractCssRepeatedRoundFaults(faultModel),
    faultReplay = verifyAbstractCssRepeatedRoundFaultCensus(
      faultModel,
      fault,
      r.maximumIndependentFaultWork,
    );
  if (!faultReplay.certificate || !fault.certificate)
    return {
      status: 'dual-repeated-fault-census-proof-withheld' as const,
      scope,
      certificate: null,
    };
  if (
    faultReplay.certificate.restrictedDetectorFaultWeightLowerBound <
    r.minimumRestrictedDetectorFaultWeight
  )
    return {
      status: 'dual-repeated-restricted-detector-threshold-not-met' as const,
      scope,
      certificate: null,
    };
  const repeatedResources = {
      ...syndromeReplay.certificate.resources,
      repetitions: r.repetitions,
      totalRepeatedCycleTicks: cycle * r.repetitions,
    },
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          syndromeReplay.certificate,
          idleIntervals,
          faultModel,
          faultReplay.certificate,
          repeatedResources,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-packed-dual-conveyor-repeated-fault-artifact' as const,
    scope,
    certificate: {
      syndrome,
      syndromeReplay,
      idleIntervals,
      faultModel,
      fault,
      faultReplay,
      repeatedResources,
      restrictedDetectorFaultWeightLowerBound:
        faultReplay.certificate.restrictedDetectorFaultWeightLowerBound,
      artifactDigest,
      oneIdleFaultLocationPerDeclaredInterval: true as const,
      fullPhysicalCircuitDistanceEstablished: false as const,
      physicalNoiseCalibrationEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
