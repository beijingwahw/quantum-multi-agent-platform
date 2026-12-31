import { createHash } from 'node:crypto';
import {
  censusPackedSpinRailDeclaredPauliFaults,
  type PackedSpinRailDeclaredPauliFaultCensusRequest,
} from '../../research/packed-spin-rail-declared-pauli-fault-census.js';
import { verifyPackedSpinRailDeclaredPauliFaultCensus } from '../../research/packed-spin-rail-declared-pauli-fault-census-replay.js';
export interface PackedSpinRailFaultScreenArtifactRequest {
  readonly census: PackedSpinRailDeclaredPauliFaultCensusRequest;
  readonly maximumIndependentFaultWork: number;
  /** Threshold for the restricted one-round after-CNOT silent logical model only. */
  readonly minimumRestrictedSilentLogicalFaultWeight: number;
}
export function compilePackedSpinRailFaultScreenArtifact(
  input: PackedSpinRailFaultScreenArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-packed-spin-rail-timing-observable-and-restricted-after-CNOT-fault-screen' as const;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentFaultWork, 1, 100000000) ||
    !safe(r.minimumRestrictedSilentLogicalFaultWeight, 1, r.census.maximumFaultWeight + 1)
  )
    throw new RangeError('Invalid restricted declared fault-screen threshold');
  const proof = censusPackedSpinRailDeclaredPauliFaults(r.census),
    replay = verifyPackedSpinRailDeclaredPauliFaultCensus(
      r.census,
      proof,
      r.maximumIndependentFaultWork,
    );
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'packed-spin-rail-fault-screen-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const lower = replay.certificate.restrictedSilentLogicalFaultWeightLowerBound;
  if (lower < r.minimumRestrictedSilentLogicalFaultWeight)
    return {
      status: 'packed-spin-rail-restricted-fault-threshold-not-met' as const,
      scope,
      certificate: null,
    };
  const observable = proof.certificate.observableProof.certificate;
  if (
    Object.is(observable, null) ||
    !observable.allIdealMeasurementObservablesMatch ||
    !observable.timingReplay.certificate
  )
    throw new Error('Original verified rail observable/timing evidence missing');
  const timing = observable.timingReplay.certificate.timing,
    gateById = new Map(observable.gates.map((x) => [x.id, x])),
    rows = timing.gateStops.map((stop) => ({
      ...stop,
      directedCNOTs: stop.interactionIds.map((id) => gateById.get(id)!),
    }));
  const placement =
    observable.timingProof.certificate?.readoutProof.certificate?.placementReplay.certificate
      ?.placement;
  if (!placement) throw new Error('Original verified packed rail placement missing');
  const resources = {
    packedDotCount: placement.packedDotCount,
    width: placement.width,
    cycleTicks: timing.cycleTicks,
    maximumAncillaLifetimeTicks: timing.maximumLifetimeTicks,
    sumAncillaLifetimeTicks: timing.sumLifetimeTicks,
  };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, replay.certificate, rows, timing.readoutStops, resources]))
    .digest('hex');
  return {
    status: 'compiled-verified-packed-spin-rail-restricted-fault-screen' as const,
    scope,
    certificate: {
      proof,
      independentReplay: replay,
      gateStops: rows,
      readoutStops: timing.readoutStops,
      resources,
      restrictedSilentLogicalFaultWeightLowerBound: lower,
      artifactDigest,
      fullCircuitDistanceEstablished: false as const,
      physicalPulseScheduleEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
