import { createHash } from 'node:crypto';
import { oddParity, binaryMaskToRow } from './binary-linear.js';
import {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from './abstract-css-syndrome-order-equivalence.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from './abstract-css-syndrome-order-equivalence-replay.js';
export interface AbstractCssRepeatedRoundFaultCensusRequest {
  readonly rounds: readonly AbstractCssSyndromeOrderEquivalenceRequest[];
  /** Explicit data idle fault locations before logical gate index, including
   * index = gate count before readout. One Pauli location per declaration. */
  readonly idleLocations: ReadonlyArray<{
    readonly id: string;
    readonly roundIndex: number;
    readonly beforeGateIndex: number;
    readonly dataId: string;
  }>;
  readonly maximumIndependentOrderWorkPerRound: number;
  readonly maximumAggregateOrderWork: number;
  readonly maximumFaultWeight: number;
  readonly maximumFaultCombinations: number;
  readonly maximumFaultWork: number;
}
type Location = {
  id: string;
  roundIndex: number;
  kind: 'prep' | 'gate' | 'idle' | 'measurement';
  index: number;
  qubits: string[];
  alternatives: number;
};
type Fault = { locationId: string; pauliCode: number };
type Response = { x: bigint; z: bigint; records: bigint };
type Witness = {
  faults: Fault[];
  finalDataX: string;
  finalDataZ: string;
  measuredRoundFlips: string;
  detectors: string;
};
/** Finite repeated ideal CSS circuit Pauli fault census including all
 * ancilla preparations, directed CNOTs, measurement bit flips, and original
 * declared data-idle locations. Detectors use consecutive measured checks
 * and an ideal terminal data-syndrome boundary. */
export function censusAbstractCssRepeatedRoundFaults(
  input: AbstractCssRepeatedRoundFaultCensusRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-repeated-abstract-CSS-Pauli-location-detector-silent-logical-census' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(r.rounds.length, 1, 4) ||
    !safe(r.maximumIndependentOrderWorkPerRound, 1, 10000000) ||
    !safe(r.maximumAggregateOrderWork, 1, 100000000) ||
    !safe(r.maximumFaultWeight, 1, 3) ||
    !safe(r.maximumFaultCombinations, 1, 1000000) ||
    !safe(r.maximumFaultWork, 1, 100000000) ||
    r.idleLocations.length > 128 ||
    new Set(r.idleLocations.map((x) => x.id)).size !== r.idleLocations.length ||
    new Set(r.idleLocations.map((x) => JSON.stringify([x.roundIndex, x.beforeGateIndex, x.dataId])))
      .size !== r.idleLocations.length
  )
    throw new RangeError('Invalid repeated abstract CSS fault census caps');
  const first = r.rounds[0]!,
    data = first.dataIds,
    checks = first.checks,
    all = [...data, ...checks.map((x) => x.id)],
    n = data.length,
    k = checks.length,
    R = r.rounds.length;
  if (
    n > 16 ||
    k > 16 ||
    r.rounds.some(
      (x) =>
        JSON.stringify([x.dataIds, x.checks]) !== JSON.stringify([data, checks]) ||
        x.gateOrder.length > 64,
    ) ||
    r.rounds.reduce((s, x) => s + x.maximumWork + r.maximumIndependentOrderWorkPerRound, 0) >
      r.maximumAggregateOrderWork ||
    r.idleLocations.some(
      (x) =>
        !id(x.id) ||
        !safe(x.roundIndex, 0, R - 1) ||
        !safe(x.beforeGateIndex, 0, r.rounds[x.roundIndex]!.gateOrder.length) ||
        !data.includes(x.dataId),
    )
  )
    throw new RangeError(
      'Original repeated rounds must preserve CSS supports and bounded idle location manifest',
    );
  const orderProofs = [];
  for (const round of r.rounds) {
    const proof = certifyAbstractCssSyndromeOrderEquivalence(round),
      replay = verifyAbstractCssSyndromeOrderEquivalence(
        round,
        proof,
        r.maximumIndependentOrderWorkPerRound,
      );
    if (!proof.certificate || !replay.certificate?.idealAbstractCnotPermutationEquivalent)
      return {
        status: 'repeated-CSS-original-order-proof-withheld' as const,
        scope,
        certificate: null,
      };
    orderProofs.push({ proof, replay });
  }
  const bit = (id: string) => 1n << BigInt(all.indexOf(id)),
    dataMask = (1n << BigInt(n)) - 1n,
    checkMap = new Map(checks.map((x) => [x.id, x])),
    h = checks.map((x) => ({ basis: x.basis, mask: x.dataIds.reduce((s, d) => s | bit(d), 0n) }));
  const directed = r.rounds.map((round) =>
    round.gateOrder.map((g) =>
      checkMap.get(g.checkId)!.basis === 'X'
        ? { control: g.checkId, target: g.dataId }
        : { control: g.dataId, target: g.checkId },
    ),
  );
  const locations: Location[] = [];
  for (let ri = 0; ri < R; ri++) {
    for (const [j, ch] of checks.entries())
      locations.push({
        id: JSON.stringify([ri, 'prep', ch.id]),
        roundIndex: ri,
        kind: 'prep',
        index: j,
        qubits: [ch.id],
        alternatives: 3,
      });
    for (let i = 0; i <= directed[ri]!.length; i++) {
      for (const idle of r.idleLocations.filter(
        (x) => x.roundIndex === ri && x.beforeGateIndex === i,
      ))
        locations.push({
          id: JSON.stringify([ri, 'idle', idle.id]),
          roundIndex: ri,
          kind: 'idle',
          index: i,
          qubits: [idle.dataId],
          alternatives: 3,
        });
      if (i < directed[ri]!.length) {
        const g = directed[ri]![i]!;
        locations.push({
          id: JSON.stringify([ri, 'gate', r.rounds[ri]!.gateOrder[i]!.id]),
          roundIndex: ri,
          kind: 'gate',
          index: i,
          qubits: [g.control, g.target],
          alternatives: 15,
        });
      }
    }
    for (const [j, ch] of checks.entries())
      locations.push({
        id: JSON.stringify([ri, 'measurement', ch.id]),
        roundIndex: ri,
        kind: 'measurement',
        index: j,
        qubits: [ch.id],
        alternatives: 1,
      });
  }
  const L = locations.length,
    weight = Math.min(r.maximumFaultWeight, L),
    poly = Array<bigint>(weight + 1).fill(0n);
  poly[0] = 1n;
  for (const location of locations)
    for (let q = weight; q >= 1; q--)
      poly[q] = poly[q]! + poly[q - 1]! * BigInt(location.alternatives);
  const required = poly.slice(1).reduce((s, x) => s + x, 0n),
    sumAlternatives = locations.reduce((s, x) => s + x.alternatives, 0),
    requiredWork =
      required * BigInt(R * k * 2 + n + k + 20) +
      BigInt(
        sumAlternatives *
          (r.rounds.reduce((s, x) => s + x.gateOrder.length, 0) + R * k + locations.length + 10),
      );
  if (required > BigInt(r.maximumFaultCombinations) || requiredWork > BigInt(r.maximumFaultWork))
    return { status: 'repeated-CSS-fault-census-work-withheld' as const, scope, certificate: null };
  const inject = (response: { x: bigint; z: bigint }, location: Location, code: number) => {
    for (const [i, id] of location.qubits.entries()) {
      const mask = bit(id);
      if (code & (1 << (2 * i))) response.x ^= mask;
      if (code & (2 << (2 * i))) response.z ^= mask;
    }
  };
  const responseFor = (location: Location, code: number): Response => {
    const state = { x: 0n, z: 0n };
    let records = 0n;
    for (let round = 0; round < R; round++) {
      state.x &= dataMask;
      state.z &= dataMask;
      if (location.roundIndex === round && location.kind === 'prep') inject(state, location, code);
      for (let i = 0; i <= directed[round]!.length; i++) {
        if (location.roundIndex === round && location.kind === 'idle' && location.index === i)
          inject(state, location, code);
        if (i === directed[round]!.length) continue;
        const g = directed[round]![i]!,
          control = bit(g.control),
          target = bit(g.target);
        if (state.x & control) state.x ^= target;
        if (state.z & target) state.z ^= control;
        if (location.roundIndex === round && location.kind === 'gate' && location.index === i)
          inject(state, location, code);
      }
      for (const [j, ch] of checks.entries()) {
        const flip =
            ch.basis === 'X' ? (state.z & bit(ch.id)) !== 0n : (state.x & bit(ch.id)) !== 0n,
          measurementFault =
            location.roundIndex === round &&
            location.kind === 'measurement' &&
            location.index === j;
        if (flip !== measurementFault) records |= 1n << BigInt(round * k + j);
      }
    }
    return { x: state.x & dataMask, z: state.z & dataMask, records };
  };
  const responses = locations.map((location) =>
    Array.from({ length: location.alternatives }, (_, i) => ({
      fault: { locationId: location.id, pauliCode: i + 1 },
      value: responseFor(location, i + 1),
    })),
  );
  const span = (rows: readonly bigint[]) => {
      let s = new Set<bigint>([0n]);
      for (const x of rows) s = new Set([...s, ...[...s].map((y) => x ^ y)]);
      return s;
    },
    xs = span(h.filter((x) => x.basis === 'X').map((x) => x.mask)),
    zs = span(h.filter((x) => x.basis === 'Z').map((x) => x.mask));
  const detectorBits = (state: Response) => {
    const records = Array.from({ length: R }, (_, round) =>
        checks.map((_, j) => (state.records & (1n << BigInt(round * k + j))) !== 0n),
      ),
      terminal = h.map((row) => oddParity((row.basis === 'X' ? state.z : state.x) & row.mask));
    const detectors = records.flatMap((row, i) =>
      row.map((x, j) => x !== (i ? records[i - 1]![j] : false)),
    );
    detectors.push(...terminal.map((x, j) => x !== records[R - 1]![j]));
    return detectors.map((x) => (x ? '1' : '0')).join('');
  };
  const rows = [],
    found: { witness: Witness | null; minimum: number | null } = { witness: null, minimum: null };
  for (let w = 1; w <= weight; w++) {
    const counts = {
      weight: w,
      total: 0,
      detectorNonzero: 0,
      silentStabilizerResidual: 0,
      silentNontrivialLogical: 0,
    };
    const visit = (at: number, chosen: Fault[], state: Response) => {
      if (chosen.length < w) {
        for (let i = at; i <= L - (w - chosen.length); i++)
          for (const f of responses[i]!)
            visit(i + 1, [...chosen, f.fault], {
              x: state.x ^ f.value.x,
              z: state.z ^ f.value.z,
              records: state.records ^ f.value.records,
            });
        return;
      }
      counts.total++;
      const detectors = detectorBits(state);
      if (detectors.includes('1')) counts.detectorNonzero++;
      else if (xs.has(state.x) && zs.has(state.z)) counts.silentStabilizerResidual++;
      else {
        counts.silentNontrivialLogical++;
        if (!found.witness) {
          found.minimum = w;
          found.witness = {
            faults: chosen,
            finalDataX: binaryMaskToRow(state.x, n),
            finalDataZ: binaryMaskToRow(state.z, n),
            measuredRoundFlips: binaryMaskToRow(state.records, R * k),
            detectors,
          };
        }
      }
    };
    visit(0, [], { x: 0n, z: 0n, records: 0n });
    if (BigInt(counts.total) !== poly[w])
      throw new Error('Original repeated fault distinct-location population incomplete');
    rows.push(counts);
  }
  const lower = found.minimum ?? weight + 1,
    digest = createHash('sha256')
      .update(
        JSON.stringify([r, orderProofs, locations, rows, found.witness, found.minimum, lower]),
      )
      .digest('hex');
  return {
    status: 'certified-declared-repeated-abstract-CSS-fault-census' as const,
    scope,
    certificate: {
      orderProofs,
      locations,
      rows,
      witness: found.witness,
      minimumSilentLogicalFaultWeight: found.minimum,
      restrictedDetectorFaultWeightLowerBound: lower,
      requiredCombinations: String(required),
      requiredWork: String(requiredWork),
      artifactDigest: digest,
      idealTerminalSyndromeBoundaryIncluded: true as const,
      fullPhysicalCircuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
