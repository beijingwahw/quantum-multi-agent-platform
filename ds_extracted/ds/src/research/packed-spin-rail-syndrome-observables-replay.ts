import { createHash } from 'node:crypto';
import { verifyPackedSpinRailTiming } from './packed-spin-rail-timing-replay.js';
import type {
  PackedSpinRailSyndromeObservableRequest,
  auditPackedSpinRailSyndromeObservables,
} from './packed-spin-rail-syndrome-observables.js';
export type PackedSpinRailSyndromeObservableReport = ReturnType<
  typeof auditPackedSpinRailSyndromeObservables
>;
export function verifyPackedSpinRailSyndromeObservables(
  input: PackedSpinRailSyndromeObservableRequest,
  claimed: PackedSpinRailSyndromeObservableReport,
  maxIndependentObservableWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    t = r.timing,
    placement = t.readout.placement,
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
      !safe(r.maximumObservableWork, 1, 10000000) ||
      !safe(maxIndependentObservableWork, 1, 10000000)
    )
      return mismatch('Original syndrome observable work invalid');
    const timing = verifyPackedSpinRailTiming(t, c.timingProof, r.maximumIndependentTimingWork);
    if (!timing.certificate || JSON.stringify(timing) !== JSON.stringify(c.timingReplay))
      return mismatch('Original actual packed timing replay differs');
    const data = placement.dataIds,
      checks = placement.conveyorRails[0]!.checkIds,
      all = [...data, ...checks],
      n = data.length,
      basis = new Map(t.checkOrders.map((x) => [x.checkId, x.basis]));
    const gates = timing.certificate.timing.gateStops.flatMap((stop) =>
      stop.interactionIds.map((id) => {
        const e = placement.interactions.find((x) => x.id === id)!;
        return {
          id,
          control: basis.get(e.checkId) === 'X' ? e.checkId : e.dataId,
          target: basis.get(e.checkId) === 'X' ? e.dataId : e.checkId,
        };
      }),
    );
    const supports = checks.map((checkId) => ({
        checkId,
        basis: basis.get(checkId)!,
        bits: data.map((d) =>
          placement.interactions.some((e) => e.checkId === checkId && e.dataId === d) ? 1 : 0,
        ),
      })),
      x = supports.filter((v) => v.basis === 'X'),
      z = supports.filter((v) => v.basis === 'Z');
    const work = checks.length * (gates.length + checks.length + n) + x.length * z.length,
      independentWork =
        checks.length * (gates.length * all.length + n * checks.length) +
        2 ** checks.length * checks.length * n +
        x.length * z.length * n;
    if (c.requiredObservableWork !== work || work > r.maximumObservableWork)
      return mismatch('Original observable work scope differs');
    if (independentWork > maxIndependentObservableWork)
      return {
        status: 'independent-packed-spin-observable-work-withheld' as const,
        certificate: null,
      };
    const commutes = x.every((a) =>
      z.every((b) => a.bits.reduce<number>((s, v, i) => s + v * b.bits[i]!, 0) % 2 === 0),
    );
    const rank = (rows: ReadonlyArray<(typeof supports)[number]>) => {
      let span = new Set<string>([Array<number>(n).fill(0).join('')]);
      for (const row of rows) {
        const more = [...span].map((v) => row.bits.map((b, i) => b ^ Number(v[i]!)).join(''));
        span = new Set([...span, ...more]);
      }
      return Math.log2(span.size);
    };
    const rankX = rank(x),
      rankZ = rank(z);
    const rows = supports.map((h) => {
      const px = all.map<number>((id) => (h.basis === 'X' && id === h.checkId ? 1 : 0)),
        pz = all.map<number>((id) => (h.basis === 'Z' && id === h.checkId ? 1 : 0));
      for (let i = gates.length - 1; i >= 0; i--) {
        const g = gates[i]!,
          control = all.indexOf(g.control),
          target = all.indexOf(g.target);
        px[target] = px[target]! ^ px[control]!;
        pz[control] = pz[control]! ^ pz[target]!;
      }
      const incompatibleAncillas = checks.filter((id) =>
          basis.get(id) === 'X' ? pz[all.indexOf(id)] !== 0 : px[all.indexOf(id)] !== 0,
        ),
        expectedDataX = (h.basis === 'X' ? h.bits : Array<number>(n).fill(0)).join(''),
        expectedDataZ = (h.basis === 'Z' ? h.bits : Array<number>(n).fill(0)).join('');
      return {
        checkId: h.checkId,
        basis: h.basis,
        propagatedX: px.join(''),
        propagatedZ: pz.join(''),
        expectedDataX,
        expectedDataZ,
        incompatibleAncillas,
        observableMatches:
          px.slice(0, n).join('') === expectedDataX &&
          pz.slice(0, n).join('') === expectedDataZ &&
          incompatibleAncillas.length === 0,
      };
    });
    const allMatch = commutes && rows.every((x) => x.observableMatches),
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            timing.certificate.artifactDigest,
            all,
            gates,
            rows,
            commutes,
            rankX,
            rankZ,
          ]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'audited-packed-spin-rail-syndrome-observables') ||
      !Object.is(p.scope, 'finite-packed-spin-rail-abstract-CSS-syndrome-Heisenberg-observables') ||
      JSON.stringify([
        c.qubitOrder,
        c.gates,
        c.rows,
        c.cssChecksCommute,
        c.rankX,
        c.rankZ,
        c.logicalQubitsIfCss,
        c.allIdealMeasurementObservablesMatch,
        c.artifactDigest,
        c.fullMeasurementInstrumentEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          all,
          gates,
          rows,
          commutes,
          rankX,
          rankZ,
          commutes ? n - rankX - rankZ : null,
          allMatch,
          digest,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original backward syndrome observable, CSS rank, or scope differs');
    return {
      status: 'verified-packed-spin-rail-syndrome-observables' as const,
      certificate: {
        allIdealMeasurementObservablesMatch: allMatch,
        cssChecksCommute: commutes,
        rankX,
        rankZ,
        logicalQubitsIfCss: commutes ? n - rankX - rankZ : null,
        artifactDigest: digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
