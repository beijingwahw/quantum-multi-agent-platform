import { createHash } from 'node:crypto';
import { verifyPackedSpinRailDeclaredPauliFaultCensus } from '../../research/packed-spin-rail-declared-pauli-fault-census-replay.js';
import type {
  PackedSpinRailFaultScreenArtifactRequest,
  compilePackedSpinRailFaultScreenArtifact,
} from './packed-spin-rail-fault-screen-artifact.js';
export type PackedSpinRailFaultScreenArtifactReport = ReturnType<
  typeof compilePackedSpinRailFaultScreenArtifact
>;
export function verifyPackedSpinRailFaultScreenArtifact(
  input: PackedSpinRailFaultScreenArtifactRequest,
  claimed: PackedSpinRailFaultScreenArtifactReport,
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
      !safe(r.maximumIndependentFaultWork, 1, 100000000) ||
      !safe(r.minimumRestrictedSilentLogicalFaultWeight, 1, r.census.maximumFaultWeight + 1)
    )
      return mismatch('Original restricted fault threshold invalid');
    const replay = verifyPackedSpinRailDeclaredPauliFaultCensus(
      r.census,
      c.proof,
      r.maximumIndependentFaultWork,
    );
    if (
      !replay.certificate ||
      Object.is(c.proof.certificate, null) ||
      JSON.stringify(replay) !== JSON.stringify(c.independentReplay) ||
      replay.certificate.restrictedSilentLogicalFaultWeightLowerBound <
        r.minimumRestrictedSilentLogicalFaultWeight
    )
      return mismatch('Original restricted fault proof or threshold not established');
    const observable = c.proof.certificate.observableProof.certificate;
    if (!observable.allIdealMeasurementObservablesMatch || !observable.timingReplay.certificate)
      return mismatch('Original independently verified timing and observables missing');
    const timing = observable.timingReplay.certificate.timing,
      rows = timing.gateStops.map((s) => ({
        ...s,
        directedCNOTs: s.interactionIds.map((id) => {
          const gate = observable.gates.find((g) => g.id === id);
          if (!gate) throw new Error('Original directed CNOT identity not found');
          return gate;
        }),
      }));
    const placed =
      observable.timingProof.certificate?.readoutProof.certificate?.placementReplay.certificate
        ?.placement;
    if (!placed) return mismatch('Original packed dot extent proof missing');
    const resources = {
        packedDotCount: placed.packedDotCount,
        width: placed.width,
        cycleTicks: timing.cycleTicks,
        maximumAncillaLifetimeTicks: timing.maximumLifetimeTicks,
        sumAncillaLifetimeTicks: timing.sumLifetimeTicks,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, replay.certificate, rows, timing.readoutStops, resources]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-packed-spin-rail-restricted-fault-screen') ||
      !Object.is(
        p.scope,
        'finite-packed-spin-rail-timing-observable-and-restricted-after-CNOT-fault-screen',
      ) ||
      JSON.stringify([
        c.gateStops,
        c.readoutStops,
        c.resources,
        c.restrictedSilentLogicalFaultWeightLowerBound,
        c.artifactDigest,
        c.fullCircuitDistanceEstablished,
        c.physicalPulseScheduleEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          rows,
          timing.readoutStops,
          resources,
          replay.certificate.restrictedSilentLogicalFaultWeightLowerBound,
          digest,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original timing/resource/restricted fault artifact scope or digest differs');
    return {
      status: 'verified-packed-spin-rail-restricted-fault-screen-artifact' as const,
      certificate: {
        artifactDigest: digest,
        resources,
        restrictedSilentLogicalFaultWeightLowerBound:
          replay.certificate.restrictedSilentLogicalFaultWeightLowerBound,
        fullCircuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
