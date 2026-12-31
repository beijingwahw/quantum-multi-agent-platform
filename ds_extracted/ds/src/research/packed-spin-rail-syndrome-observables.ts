import { createHash } from 'node:crypto';
import { oddParity, gf2Rank, binaryMaskToRow } from './binary-linear.js';
import {
  optimizePackedSpinRailTiming,
  type PackedSpinRailTimingRequest,
} from './packed-spin-rail-timing.js';
import { verifyPackedSpinRailTiming } from './packed-spin-rail-timing-replay.js';
export interface PackedSpinRailSyndromeObservableRequest {
  readonly timing: PackedSpinRailTimingRequest;
  readonly maximumIndependentTimingWork: number;
  readonly maximumObservableWork: number;
}
/** Audit actual abstract directed CNOT order after the independently
 * verified rail timing. For each prepared ancilla, propagate its intended
 * measured Pauli backwards and check exact data parity and absence of
 * incompatible ancilla operators. This is not a full measurement instrument
 * or circuit-distance certificate. */
export function auditPackedSpinRailSyndromeObservables(
  input: PackedSpinRailSyndromeObservableRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-packed-spin-rail-abstract-CSS-syndrome-Heisenberg-observables' as const,
    t = r.timing,
    placement = t.readout.placement;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentTimingWork, 1, 100000000) ||
    !safe(r.maximumObservableWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded rail syndrome observable work');
  const timingProof = optimizePackedSpinRailTiming(t),
    timingReplay = verifyPackedSpinRailTiming(t, timingProof, r.maximumIndependentTimingWork);
  if (!timingProof.certificate || !timingReplay.certificate)
    return {
      status: 'packed-spin-syndrome-timing-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const data = placement.dataIds,
    checks = placement.conveyorRails[0]!.checkIds,
    all = [...data, ...checks],
    n = data.length,
    bit = (id: string) => 1n << BigInt(all.indexOf(id)),
    dataMask = (1n << BigInt(n)) - 1n;
  const basis = new Map(t.checkOrders.map((x) => [x.checkId, x.basis])),
    edges = new Map(placement.interactions.map((x) => [x.id, x]));
  const gates = timingReplay.certificate.timing.gateStops.flatMap((stop) =>
    stop.interactionIds.map((id) => {
      const e = edges.get(id)!;
      return {
        id,
        control: basis.get(e.checkId) === 'X' ? e.checkId : e.dataId,
        target: basis.get(e.checkId) === 'X' ? e.dataId : e.checkId,
      };
    }),
  );
  const hRows = checks.map((checkId) => ({
    checkId,
    basis: basis.get(checkId)!,
    mask: placement.interactions
      .filter((x) => x.checkId === checkId)
      .reduce((s, x) => s | bit(x.dataId), 0n),
  }));
  const x = hRows.filter((v) => v.basis === 'X'),
    z = hRows.filter((v) => v.basis === 'Z'),
    work = checks.length * (gates.length + checks.length + data.length) + x.length * z.length;
  if (work > r.maximumObservableWork)
    return {
      status: 'packed-spin-syndrome-observable-work-withheld' as const,
      scope,
      certificate: null,
    };
  const cssCommutes = x.every((a) => z.every((b) => !oddParity(a.mask & b.mask))),
    rankX = gf2Rank(x.map((v) => v.mask)),
    rankZ = gf2Rank(z.map((v) => v.mask));
  const rows = hRows.map((h) => {
    let px = h.basis === 'X' ? bit(h.checkId) : 0n,
      pz = h.basis === 'Z' ? bit(h.checkId) : 0n;
    for (const g of [...gates].reverse()) {
      const control = bit(g.control),
        target = bit(g.target);
      if (px & control) px ^= target;
      if (pz & target) pz ^= control;
    }
    const incompatibleAncillas = checks.filter((id) =>
      basis.get(id) === 'X' ? (pz & bit(id)) !== 0n : (px & bit(id)) !== 0n,
    );
    const expectedX = h.basis === 'X' ? h.mask : 0n,
      expectedZ = h.basis === 'Z' ? h.mask : 0n;
    return {
      checkId: h.checkId,
      basis: h.basis,
      propagatedX: binaryMaskToRow(px, all.length),
      propagatedZ: binaryMaskToRow(pz, all.length),
      expectedDataX: binaryMaskToRow(expectedX, n),
      expectedDataZ: binaryMaskToRow(expectedZ, n),
      incompatibleAncillas,
      observableMatches:
        (px & dataMask) === expectedX &&
        (pz & dataMask) === expectedZ &&
        incompatibleAncillas.length === 0,
    };
  });
  const allMatch = cssCommutes && rows.every((x) => x.observableMatches),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          timingReplay.certificate.artifactDigest,
          all,
          gates,
          rows,
          cssCommutes,
          rankX,
          rankZ,
        ]),
      )
      .digest('hex');
  return {
    status: 'audited-packed-spin-rail-syndrome-observables' as const,
    scope,
    certificate: {
      timingProof,
      timingReplay,
      qubitOrder: all,
      gates,
      rows,
      cssChecksCommute: cssCommutes,
      rankX,
      rankZ,
      logicalQubitsIfCss: cssCommutes ? n - rankX - rankZ : null,
      allIdealMeasurementObservablesMatch: allMatch,
      requiredObservableWork: work,
      artifactDigest: digest,
      fullMeasurementInstrumentEstablished: false as const,
      circuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
