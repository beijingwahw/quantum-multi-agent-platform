import { createHash } from 'node:crypto';
import { verifyPackedSpinRailSyndromeObservables } from './packed-spin-rail-syndrome-observables-replay.js';
import type {
  PackedSpinRailDeclaredPauliFaultCensusRequest,
  censusPackedSpinRailDeclaredPauliFaults,
} from './packed-spin-rail-declared-pauli-fault-census.js';
export type PackedSpinRailDeclaredPauliFaultCensusReport = ReturnType<
  typeof censusPackedSpinRailDeclaredPauliFaults
>;
/** Independent forward simulation of each original selected fault tuple
 * through the whole directed gate order, instead of XORing propagated
 * single-fault responses. */
export function verifyPackedSpinRailDeclaredPauliFaultCensus(
  input: PackedSpinRailDeclaredPauliFaultCensusRequest,
  claimed: PackedSpinRailDeclaredPauliFaultCensusReport,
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
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentObservableWork, 1, 10000000) ||
      !safe(r.maximumFaultWeight, 1, 3) ||
      !safe(r.maximumFaultCombinations, 1, 1000000) ||
      !safe(r.maximumWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original bounded declared Pauli fault census work invalid');
    const replay = verifyPackedSpinRailSyndromeObservables(
      r.observable,
      c.observableProof,
      r.maximumIndependentObservableWork,
    );
    if (
      !replay.certificate ||
      !replay.certificate.allIdealMeasurementObservablesMatch ||
      Object.is(c.observableProof.certificate, null) ||
      JSON.stringify(replay) !== JSON.stringify(c.observableReplay)
    )
      return mismatch('Original syndrome observable proof not established');
    const o = c.observableProof.certificate,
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
    const required = Array.from(
        { length: weight },
        (_, i) => choose(L, i + 1) * 15n ** BigInt(i + 1),
      ).reduce((s, x) => s + x, 0n),
      work = required * BigInt(n + checks.length + 12) + BigInt(15 * L * L * 2),
      independentWork = required * BigInt(L * all.length + checks.length * n + n + 16);
    if (
      required > BigInt(r.maximumFaultCombinations) ||
      work > BigInt(r.maximumWork) ||
      c.requiredCombinations !== String(required) ||
      c.requiredWork !== String(work)
    )
      return mismatch('Original complete declared fault census cap differs');
    if (independentWork > BigInt(maxIndependentWork))
      return { status: 'independent-packed-spin-fault-work-withheld' as const, certificate: null };
    const basis = new Map(t.checkOrders.map((x) => [x.checkId, x.basis])),
      h = checks.map((id) => ({
        basis: basis.get(id)!,
        bits: data.map((d) =>
          placement.interactions.some((e) => e.checkId === id && e.dataId === d) ? 1 : 0,
        ),
      }));
    const span = (rows: ReadonlyArray<(typeof h)[number]>) => {
        let s = new Set<string>([Array<number>(n).fill(0).join('')]);
        for (const row of rows)
          s = new Set([
            ...s,
            ...[...s].map((x) => row.bits.map((b, i) => b ^ Number(x[i]!)).join('')),
          ]);
        return s;
      },
      xs = span(h.filter((x) => x.basis === 'X')),
      zs = span(h.filter((x) => x.basis === 'Z'));
    const rows = [];
    let witness: typeof c.witness = null,
      minimum: number | null = null;
    for (let w = 1; w <= weight; w++) {
      const counts = {
        weight: w,
        total: 0,
        measurementDetected: 0,
        residualCssSyndromeNonzero: 0,
        silentStabilizerResidual: 0,
        silentNontrivialLogical: 0,
      };
      const loc = Array.from({ length: w }, (_, i) => i);
      for (;;) {
        for (let j = 0; j < 15 ** w; j++) {
          let code = j;
          const faults = loc.map((gateIndex) => {
            const pauliCode = (code % 15) + 1;
            code = Math.floor(code / 15);
            return { gateId: o.gates[gateIndex]!.id, gateIndex, pauliCode };
          });
          const byLocation = new Map(faults.map((x) => [x.gateIndex, x.pauliCode])),
            px = Array<number>(all.length).fill(0),
            pz = Array<number>(all.length).fill(0);
          for (const [i, g] of o.gates.entries()) {
            const control = all.indexOf(g.control),
              target = all.indexOf(g.target);
            px[target] = px[target]! ^ px[control]!;
            pz[control] = pz[control]! ^ pz[target]!;
            const f = byLocation.get(i);
            if (f !== undefined) {
              px[control] = px[control]! ^ (f & 1);
              pz[control] = pz[control] ^ ((f >> 1) & 1);
              px[target] = px[target] ^ ((f >> 2) & 1);
              pz[target] = pz[target]! ^ ((f >> 3) & 1);
            }
          }
          counts.total++;
          const flips = checks.map((id) =>
              basis.get(id) === 'X' ? pz[all.indexOf(id)]! : px[all.indexOf(id)]!,
            ),
            dx = px.slice(0, n),
            dz = pz.slice(0, n),
            syndrome = h.map(
              (row) =>
                row.bits.reduce<number>(
                  (s, v, i) => s + v * (row.basis === 'X' ? dz[i]! : dx[i]!),
                  0,
                ) % 2,
            );
          if (flips.some((x) => x === 1)) counts.measurementDetected++;
          else if (syndrome.some((x) => x === 1)) counts.residualCssSyndromeNonzero++;
          else if (xs.has(dx.join('')) && zs.has(dz.join(''))) counts.silentStabilizerResidual++;
          else {
            counts.silentNontrivialLogical++;
            const lexBefore = (a: typeof faults, b: typeof faults) => {
              for (let i = 0; i < a.length; i++) {
                if (a[i]!.gateIndex !== b[i]!.gateIndex) return a[i]!.gateIndex < b[i]!.gateIndex;
                if (a[i]!.pauliCode !== b[i]!.pauliCode) return a[i]!.pauliCode < b[i]!.pauliCode;
              }
              return false;
            };
            if (
              minimum === null ||
              (minimum === w && witness && lexBefore(faults, witness.faults))
            ) {
              minimum = w;
              witness = {
                faults,
                dataX: dx.join(''),
                dataZ: dz.join(''),
                measurementFlips: flips.join(''),
                residualCssSyndrome: syndrome.join(''),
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
      if (BigInt(counts.total) !== choose(L, w) * 15n ** BigInt(w))
        return mismatch('Independent distinct fault location enumeration incomplete');
      rows.push(counts);
    }
    const lower = minimum ?? weight + 1,
      digest = createHash('sha256')
        .update(
          JSON.stringify([r, replay.certificate.artifactDigest, rows, witness, minimum, lower]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-one-round-Pauli-fault-census') ||
      !Object.is(p.scope, 'finite-one-round-after-CNOT-Pauli-fault-silent-CSS-logical-census') ||
      JSON.stringify([
        c.rows,
        c.witness,
        c.minimumSilentLogicalFaultWeight,
        c.restrictedSilentLogicalFaultWeightLowerBound,
        c.artifactDigest,
        c.fullCircuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([rows, witness, minimum, lower, digest, false, false])
    )
      return mismatch(
        'Original complete declared fault census and canonical silent witness differ',
      );
    return {
      status: 'verified-declared-one-round-Pauli-fault-census' as const,
      certificate: {
        rows,
        minimumSilentLogicalFaultWeight: minimum,
        restrictedSilentLogicalFaultWeightLowerBound: lower,
        artifactDigest: digest,
        fullCircuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
