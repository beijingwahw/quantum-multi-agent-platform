import { createHash } from 'node:crypto';
import { oddParity, binaryMaskToRow } from './binary-linear.js';
import {
  auditPackedSpinRailSyndromeObservables,
  type PackedSpinRailSyndromeObservableRequest,
} from './packed-spin-rail-syndrome-observables.js';
import { verifyPackedSpinRailSyndromeObservables } from './packed-spin-rail-syndrome-observables-replay.js';
export interface PackedSpinRailDeclaredPauliFaultCensusRequest {
  readonly observable: PackedSpinRailSyndromeObservableRequest;
  readonly maximumIndependentObservableWork: number;
  readonly maximumFaultWeight: number;
  readonly maximumFaultCombinations: number;
  readonly maximumWork: number;
}
type Fault = { gateId: string; gateIndex: number; pauliCode: number };
type Witness = {
  faults: Fault[];
  dataX: string;
  dataZ: string;
  measurementFlips: string;
  residualCssSyndrome: string;
};
/** One-round declared after-CNOT Pauli-fault location census. An undetected
 * logical requires all actual ancilla outcomes unchanged AND a nontrivial
 * CSS normalizer residual. This deliberately omits prep, measurement, idle,
 * coherent and multi-round faults; it is not a circuit-distance proof. */
export function censusPackedSpinRailDeclaredPauliFaults(
  input: PackedSpinRailDeclaredPauliFaultCensusRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-one-round-after-CNOT-Pauli-fault-silent-CSS-logical-census' as const;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentObservableWork, 1, 10000000) ||
    !safe(r.maximumFaultWeight, 1, 3) ||
    !safe(r.maximumFaultCombinations, 1, 1000000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid declared one-round Pauli fault census work');
  const observableProof = auditPackedSpinRailSyndromeObservables(r.observable),
    observableReplay = verifyPackedSpinRailSyndromeObservables(
      r.observable,
      observableProof,
      r.maximumIndependentObservableWork,
    );
  if (
    !observableProof.certificate ||
    !observableReplay.certificate?.allIdealMeasurementObservablesMatch
  )
    return {
      status: 'packed-spin-fault-observable-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const o = observableProof.certificate,
    t = r.observable.timing,
    placement = t.readout.placement,
    data = placement.dataIds,
    checks = placement.conveyorRails[0]!.checkIds,
    all = o.qubitOrder,
    n = data.length,
    L = o.gates.length,
    weight = Math.min(r.maximumFaultWeight, L);
  const choose = (n: number, k: number) => {
    let x = 1n;
    for (let i = 1; i <= k; i++) x = (x * BigInt(n + 1 - i)) / BigInt(i);
    return x;
  };
  const requiredCombinations = Array.from(
      { length: weight },
      (_, i) => choose(L, i + 1) * 15n ** BigInt(i + 1),
    ).reduce((s, x) => s + x, 0n),
    requiredWork = requiredCombinations * BigInt(n + checks.length + 12) + BigInt(15 * L * L * 2);
  if (
    requiredCombinations > BigInt(r.maximumFaultCombinations) ||
    requiredWork > BigInt(r.maximumWork)
  )
    return { status: 'packed-spin-fault-census-work-withheld' as const, scope, certificate: null };
  const bit = (id: string) => 1n << BigInt(all.indexOf(id)),
    dataMask = (1n << BigInt(n)) - 1n,
    basis = new Map(t.checkOrders.map((x) => [x.checkId, x.basis]));
  const h = checks.map((id) => ({
      checkId: id,
      basis: basis.get(id)!,
      mask: placement.interactions
        .filter((e) => e.checkId === id)
        .reduce((s, e) => s | bit(e.dataId), 0n),
    })),
    hx = h.filter((x) => x.basis === 'X').map((x) => x.mask),
    hz = h.filter((x) => x.basis === 'Z').map((x) => x.mask);
  const span = (rows: readonly bigint[]) => {
    let s = new Set<bigint>([0n]);
    for (const x of rows) s = new Set([...s, ...[...s].map((y) => x ^ y)]);
    return s;
  };
  const xSpan = span(hx),
    zSpan = span(hz),
    locations = o.gates.map((g, i) => {
      const control = bit(g.control),
        target = bit(g.target);
      return Array.from({ length: 15 }, (_, k) => {
        const code = k + 1;
        let x = (code & 1 ? control : 0n) | (code & 4 ? target : 0n),
          z = (code & 2 ? control : 0n) | (code & 8 ? target : 0n);
        for (const next of o.gates.slice(i + 1)) {
          const c = bit(next.control),
            t = bit(next.target);
          if (x & c) x ^= t;
          if (z & t) z ^= c;
        }
        return { fault: { gateId: g.id, gateIndex: i, pauliCode: code }, x, z };
      });
    });
  const rows = [],
    found: { witness: Witness | null; minimum: number | null } = { witness: null, minimum: null };
  for (let w = 1; w <= weight; w++) {
    const counts = {
      weight: w,
      total: 0,
      measurementDetected: 0,
      residualCssSyndromeNonzero: 0,
      silentStabilizerResidual: 0,
      silentNontrivialLogical: 0,
    };
    const visit = (start: number, chosen: Fault[], x: bigint, z: bigint) => {
      if (chosen.length < w) {
        for (let i = start; i <= L - (w - chosen.length); i++)
          for (const f of locations[i]!) visit(i + 1, [...chosen, f.fault], x ^ f.x, z ^ f.z);
        return;
      }
      counts.total++;
      const flip = checks.map((id) =>
          basis.get(id) === 'X' ? (z & bit(id)) !== 0n : (x & bit(id)) !== 0n,
        ),
        dx = x & dataMask,
        dz = z & dataMask,
        syndrome = h.map((a) => oddParity((a.basis === 'X' ? dz : dx) & a.mask));
      if (flip.some(Boolean)) counts.measurementDetected++;
      else if (syndrome.some(Boolean)) counts.residualCssSyndromeNonzero++;
      else if (xSpan.has(dx) && zSpan.has(dz)) counts.silentStabilizerResidual++;
      else {
        counts.silentNontrivialLogical++;
        if (!found.witness) {
          found.witness = {
            faults: chosen,
            dataX: binaryMaskToRow(dx, n),
            dataZ: binaryMaskToRow(dz, n),
            measurementFlips: flip.map((x) => (x ? '1' : '0')).join(''),
            residualCssSyndrome: syndrome.map((x) => (x ? '1' : '0')).join(''),
          };
          found.minimum = w;
        }
      }
    };
    visit(0, [], 0n, 0n);
    if (BigInt(counts.total) !== choose(L, w) * 15n ** BigInt(w))
      throw new Error('Original declared Pauli fault population incomplete');
    rows.push(counts);
  }
  const witness = found.witness,
    minSilentLogicalWeight = found.minimum,
    lower = minSilentLogicalWeight ?? weight + 1,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          observableReplay.certificate.artifactDigest,
          rows,
          witness,
          minSilentLogicalWeight,
          lower,
        ]),
      )
      .digest('hex');
  return {
    status: 'certified-declared-one-round-Pauli-fault-census' as const,
    scope,
    certificate: {
      observableProof,
      observableReplay,
      rows,
      witness,
      minimumSilentLogicalFaultWeight: minSilentLogicalWeight,
      restrictedSilentLogicalFaultWeightLowerBound: lower,
      requiredCombinations: String(requiredCombinations),
      requiredWork: String(requiredWork),
      artifactDigest: digest,
      fullCircuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
