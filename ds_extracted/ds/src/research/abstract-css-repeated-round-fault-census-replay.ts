import { createHash } from 'node:crypto';
import { verifyAbstractCssSyndromeOrderEquivalence } from './abstract-css-syndrome-order-equivalence-replay.js';
import type {
  AbstractCssRepeatedRoundFaultCensusRequest,
  censusAbstractCssRepeatedRoundFaults,
} from './abstract-css-repeated-round-fault-census.js';
export type AbstractCssRepeatedRoundFaultCensusReport = ReturnType<
  typeof censusAbstractCssRepeatedRoundFaults
>;
/** Independently inject each full distinct-location fault tuple into
 * actual repeated abstract CNOT rounds, carry data Pauli frame across
 * resets and reconstruct all detector differences and terminal syndrome. */
export function verifyAbstractCssRepeatedRoundFaultCensus(
  input: AbstractCssRepeatedRoundFaultCensusRequest,
  claimed: AbstractCssRepeatedRoundFaultCensusReport,
  maxIndependentWork: number,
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
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      !safe(r.rounds.length, 1, 4) ||
      !safe(r.maximumIndependentOrderWorkPerRound, 1, 10000000) ||
      !safe(r.maximumAggregateOrderWork, 1, 100000000) ||
      !safe(r.maximumFaultWeight, 1, 3) ||
      !safe(r.maximumFaultCombinations, 1, 1000000) ||
      !safe(r.maximumFaultWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000) ||
      r.idleLocations.length > 128 ||
      new Set(r.idleLocations.map((x) => x.id)).size !== r.idleLocations.length ||
      new Set(
        r.idleLocations.map((x) => JSON.stringify([x.roundIndex, x.beforeGateIndex, x.dataId])),
      ).size !== r.idleLocations.length
    )
      return mismatch('Original repeated abstract CSS fault census caps invalid');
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
      ) ||
      c.orderProofs.length !== R
    )
      return mismatch('Original repeated CSS supports, idle manifest or proof population differs');
    for (const [i, round] of r.rounds.entries()) {
      const evidence = c.orderProofs[i]!,
        replay = verifyAbstractCssSyndromeOrderEquivalence(
          round,
          evidence.proof,
          r.maximumIndependentOrderWorkPerRound,
        );
      if (
        !replay.certificate ||
        !replay.certificate.idealAbstractCnotPermutationEquivalent ||
        JSON.stringify(replay) !== JSON.stringify(evidence.replay)
      )
        return mismatch('Original repeated abstract canonical order proof differs');
    }
    const checkMap = new Map(checks.map((x) => [x.id, x])),
      gates = r.rounds.map((round) =>
        round.gateOrder.map((g) =>
          checkMap.get(g.checkId)!.basis === 'X'
            ? { control: g.checkId, target: g.dataId }
            : { control: g.dataId, target: g.checkId },
        ),
      );
    const locations: typeof c.locations = [];
    for (const [ri, round] of r.rounds.entries()) {
      locations.push(
        ...checks.map((ch, j) => ({
          id: JSON.stringify([ri, 'prep', ch.id]),
          roundIndex: ri,
          kind: 'prep' as const,
          index: j,
          qubits: [ch.id],
          alternatives: 3,
        })),
      );
      for (let i = 0; i <= round.gateOrder.length; i++) {
        locations.push(
          ...r.idleLocations
            .filter((x) => x.roundIndex === ri && x.beforeGateIndex === i)
            .map((idle) => ({
              id: JSON.stringify([ri, 'idle', idle.id]),
              roundIndex: ri,
              kind: 'idle' as const,
              index: i,
              qubits: [idle.dataId],
              alternatives: 3,
            })),
        );
        if (i < round.gateOrder.length) {
          const g = gates[ri]![i]!;
          locations.push({
            id: JSON.stringify([ri, 'gate', round.gateOrder[i]!.id]),
            roundIndex: ri,
            kind: 'gate',
            index: i,
            qubits: [g.control, g.target],
            alternatives: 15,
          });
        }
      }
      locations.push(
        ...checks.map((ch, j) => ({
          id: JSON.stringify([ri, 'measurement', ch.id]),
          roundIndex: ri,
          kind: 'measurement' as const,
          index: j,
          qubits: [ch.id],
          alternatives: 1,
        })),
      );
    }
    if (JSON.stringify(locations) !== JSON.stringify(c.locations))
      return mismatch('Original complete repeated fault location population differs');
    const L = locations.length,
      weight = Math.min(r.maximumFaultWeight, L),
      suffix: bigint[] = Array<bigint>(weight + 1).fill(0n);
    suffix[0] = 1n;
    for (let i = L - 1; i >= 0; i--)
      for (let j = weight; j >= 1; j--)
        suffix[j] = suffix[j]! + BigInt(locations[i]!.alternatives) * suffix[j - 1]!;
    const required = suffix.slice(1).reduce((s, v) => s + v, 0n),
      sumAlternatives = locations.reduce((s, v) => s + v.alternatives, 0),
      totalGates = r.rounds.reduce((s, x) => s + x.gateOrder.length, 0),
      work =
        required * BigInt(R * k * 2 + n + k + 20) +
        BigInt(sumAlternatives * (totalGates + R * k + L + 10)),
      independentWork =
        required * BigInt(L * 2 + totalGates * (n + k + 3) + R * k * 3 + n * k + k + 20);
    if (
      required > BigInt(r.maximumFaultCombinations) ||
      work > BigInt(r.maximumFaultWork) ||
      c.requiredCombinations !== String(required) ||
      c.requiredWork !== String(work)
    )
      return mismatch('Original complete weighted location population or work cap differs');
    if (independentWork > BigInt(maxIndependentWork))
      return { status: 'independent-repeated-CSS-fault-work-withheld' as const, certificate: null };
    const h = checks.map((x) => ({
        basis: x.basis,
        bits: data.map((d) => (x.dataIds.includes(d) ? 1 : 0)),
      })),
      span = (rows: typeof h) => {
        let s = new Set<string>([Array<number>(n).fill(0).join('')]);
        for (const x of rows)
          s = new Set([
            ...s,
            ...[...s].map((v) => x.bits.map((b, i) => b ^ Number(v[i]!)).join('')),
          ]);
        return s;
      },
      xs = span(h.filter((x) => x.basis === 'X')),
      zs = span(h.filter((x) => x.basis === 'Z'));
    const simulate = (selected: ReadonlyArray<{ index: number; code: number }>) => {
      const chosen = selected.map((x) => ({ location: locations[x.index]!, code: x.code })),
        px = Array<number>(all.length).fill(0),
        pz = Array<number>(all.length).fill(0),
        records: number[][] = [];
      const inject = (loc: (typeof locations)[number], code: number) => {
        for (const [i, id] of loc.qubits.entries()) {
          const j = all.indexOf(id);
          px[j] = px[j]! ^ ((code >> (2 * i)) & 1);
          pz[j] = pz[j]! ^ ((code >> (2 * i + 1)) & 1);
        }
      };
      for (let ri = 0; ri < R; ri++) {
        px.fill(0, n);
        pz.fill(0, n);
        for (const x of chosen)
          if (x.location.roundIndex === ri && x.location.kind === 'prep')
            inject(x.location, x.code);
        for (let i = 0; i <= gates[ri]!.length; i++) {
          for (const x of chosen)
            if (
              x.location.roundIndex === ri &&
              x.location.kind === 'idle' &&
              x.location.index === i
            )
              inject(x.location, x.code);
          if (i === gates[ri]!.length) continue;
          const g = gates[ri]![i]!,
            a = all.indexOf(g.control),
            b = all.indexOf(g.target);
          px[b] = px[b]! ^ px[a]!;
          pz[a] = pz[a]! ^ pz[b]!;
          for (const x of chosen)
            if (
              x.location.roundIndex === ri &&
              x.location.kind === 'gate' &&
              x.location.index === i
            )
              inject(x.location, x.code);
        }
        records.push(
          checks.map(
            (ch, j) =>
              (ch.basis === 'X' ? pz[n + j]! : px[n + j]!) ^
              (chosen.some(
                (x) =>
                  x.location.roundIndex === ri &&
                  x.location.kind === 'measurement' &&
                  x.location.index === j,
              )
                ? 1
                : 0),
          ),
        );
      }
      const dx = px.slice(0, n),
        dz = pz.slice(0, n),
        terminal = h.map(
          (row) =>
            row.bits.reduce<number>((s, b, i) => s + b * (row.basis === 'X' ? dz[i]! : dx[i]!), 0) %
            2,
        ),
        detectors = records.flatMap((row, i) =>
          row.map((v, j) => v ^ (i ? records[i - 1]![j]! : 0)),
        );
      detectors.push(...terminal.map((v, j) => v ^ records[R - 1]![j]!));
      return {
        dx: dx.join(''),
        dz: dz.join(''),
        records: records.flat().join(''),
        detectors: detectors.join(''),
      };
    };
    const rows = [],
      found: {
        witness: typeof c.witness;
        indices: Array<{ index: number; code: number }>;
        minimum: number | null;
      } = { witness: null, indices: [], minimum: null };
    const lex = (
      x: ReadonlyArray<{ index: number; code: number }>,
      y: ReadonlyArray<{ index: number; code: number }>,
    ) => {
      for (let i = 0; i < x.length; i++) {
        if (x[i]!.index !== y[i]!.index) return x[i]!.index - y[i]!.index;
        if (x[i]!.code !== y[i]!.code) return x[i]!.code - y[i]!.code;
      }
      return 0;
    };
    for (let w = 1; w <= weight; w++) {
      const counts = {
          weight: w,
          total: 0,
          detectorNonzero: 0,
          silentStabilizerResidual: 0,
          silentNontrivialLogical: 0,
        },
        loc = Array.from({ length: w }, (_, i) => i);
      for (;;) {
        const radices = loc.map((i) => locations[i]!.alternatives),
          population = radices.reduce((s, v) => s * v, 1);
        for (let value = 0; value < population; value++) {
          let v = value;
          const selected = loc.map((index, i) => {
              const code = (v % radices[i]!) + 1;
              v = Math.floor(v / radices[i]!);
              return { index, code };
            }),
            state = simulate(selected);
          counts.total++;
          if (state.detectors.includes('1')) counts.detectorNonzero++;
          else if (xs.has(state.dx) && zs.has(state.dz)) counts.silentStabilizerResidual++;
          else {
            counts.silentNontrivialLogical++;
            if (
              found.minimum === null ||
              (found.minimum === w && lex(selected, found.indices) < 0)
            ) {
              found.minimum = w;
              found.indices = selected;
              found.witness = {
                faults: selected.map((x) => ({
                  locationId: locations[x.index]!.id,
                  pauliCode: x.code,
                })),
                finalDataX: state.dx,
                finalDataZ: state.dz,
                measuredRoundFlips: state.records,
                detectors: state.detectors,
              };
            }
          }
        }
        let i = w - 1;
        while (i >= 0 && loc[i] === L - w + i) i--;
        if (i < 0) break;
        loc[i]!++;
        for (let j = i + 1; j < w; j++) loc[j] = loc[j - 1]! + 1;
      }
      if (BigInt(counts.total) !== suffix[w])
        return mismatch('Independent distinct weighted fault population incomplete');
      rows.push(counts);
    }
    const lower = found.minimum ?? weight + 1,
      digest = createHash('sha256')
        .update(
          JSON.stringify([r, c.orderProofs, locations, rows, found.witness, found.minimum, lower]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-repeated-abstract-CSS-fault-census') ||
      !Object.is(
        p.scope,
        'finite-repeated-abstract-CSS-Pauli-location-detector-silent-logical-census',
      ) ||
      JSON.stringify([
        c.rows,
        c.witness,
        c.minimumSilentLogicalFaultWeight,
        c.restrictedDetectorFaultWeightLowerBound,
        c.artifactDigest,
        c.idealTerminalSyndromeBoundaryIncluded,
        c.fullPhysicalCircuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([rows, found.witness, found.minimum, lower, digest, true, false, false])
    )
      return mismatch(
        'Original full repeated fault detector census or canonical logical witness differs',
      );
    return {
      status: 'verified-declared-repeated-abstract-CSS-fault-census' as const,
      certificate: {
        rows,
        minimumSilentLogicalFaultWeight: found.minimum,
        restrictedDetectorFaultWeightLowerBound: lower,
        artifactDigest: digest,
        fullPhysicalCircuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
