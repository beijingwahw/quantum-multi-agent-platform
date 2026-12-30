/** Finite independent-fault reference for the multi-bridge limitation of
 * arXiv:2612.01694v1 Sec. III.2. The original faults are independent; their
 * posterior after a witness parity generally is not. We compute exact
 * witness-only marginals before feeding a primary syndrome to either model.
 */
export interface ExtrinsicSectorFoldingRequest {
  readonly denominator: number;
  readonly witnessBits: number;
  readonly primaryBits: number;
  readonly logicalBits: number;
  readonly observedWitness: number;
  readonly observedPrimary: number;
  readonly events: ReadonlyArray<{
    readonly id: string;
    readonly probabilityNumerator: number;
    readonly witnessMask: number;
    readonly primaryMask: number;
    readonly logicalMask: number;
  }>;
  readonly maxWork: number;
}
const int = (n: number, lo: number, hi: number) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const frac = (n: bigint, d: bigint) => ({ numerator: n.toString(), denominator: d.toString() });
const add = (m: Map<number, bigint>, k: number, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v);
class Exhausted extends Error {}
export function auditExtrinsicSectorFolding(r: ExtrinsicSectorFoldingRequest) {
  const { denominator: d, witnessBits: w, primaryBits: p, logicalBits: l, events } = r;
  if (
    !int(d, 1, 1000000) ||
    !int(w, 0, 16) ||
    !int(p, 0, 12) ||
    !int(l, 1, 8) ||
    !int(events.length, 1, 20) ||
    !int(r.observedWitness, 0, 2 ** w - 1) ||
    !int(r.observedPrimary, 0, 2 ** p - 1) ||
    !int(r.maxWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid finite sector audit');
  const ids = new Set<string>(),
    groups = new Map<number, number[]>();
  for (const [i, e] of events.entries()) {
    if (
      !e.id ||
      ids.has(e.id) ||
      !int(e.probabilityNumerator, 0, d) ||
      !int(e.witnessMask, 0, 2 ** w - 1) ||
      !int(e.primaryMask, 0, 2 ** p - 1) ||
      !int(e.logicalMask, 0, 2 ** l - 1)
    )
      throw new RangeError('Invalid sector fault event');
    ids.add(e.id);
    const sig = (e.primaryMask << l) | e.logicalMask;
    const g = groups.get(sig) ?? [];
    g.push(i);
    groups.set(sig, g);
  }
  const D = BigInt(d),
    den = D ** BigInt(events.length),
    mask = (1 << l) - 1;
  const marginal = Array<bigint>(events.length).fill(0n),
    exact = new Map<number, bigint>(),
    column = new Map<number, bigint>();
  let witnessMass = 0n,
    work = 0;
  const spend = () => {
    if (work >= r.maxWork) throw new Exhausted();
    work++;
  };
  function census(i: number, ws: number, ps: number, active: number, mass: bigint) {
    spend();
    if (mass === 0n) return;
    if (i === events.length) {
      if (ws !== r.observedWitness) return;
      witnessMass += mass;
      add(exact, ps, mass);
      for (let j = 0; j < events.length; j++) {
        spend();
        if (active & (1 << j)) marginal[j] = marginal[j]! + mass;
      }
      for (const [signature, indices] of groups) {
        let odd = 0;
        for (const j of indices) {
          spend();
          odd ^= (active >> j) & 1;
        }
        if (odd) add(column, signature, mass);
      }
      return;
    }
    const e = events[i]!,
      prob = BigInt(e.probabilityNumerator);
    census(i + 1, ws, ps, active, mass * (D - prob));
    census(
      i + 1,
      ws ^ e.witnessMask,
      ps ^ ((e.primaryMask << l) | e.logicalMask),
      active | (1 << i),
      mass * prob,
    );
  }
  function select(m: Map<number, bigint>) {
    const out = Array<bigint>(1 << l).fill(0n);
    for (const [s, v] of m) if (s >> l === r.observedPrimary) out[s & mask] = out[s & mask]! + v;
    const total = out.reduce((a, b) => a + b, 0n);
    let winner = 0;
    for (let i = 1; i < out.length; i++) if (out[i]! > out[winner]!) winner = i;
    return { out, total, winner };
  }
  try {
    census(0, 0, 0, 0, 1n);
    if (witnessMass === 0n) return { status: 'impossible-witness' as const, work, report: null };
    const conditioned = select(exact);
    if (conditioned.total === 0n)
      return { status: 'impossible-primary' as const, work, report: null };
    // Independently fold the exact individual posterior marginals. This is
    // intentionally a reference approximation, not a BP implementation.
    let approx = new Map<number, bigint>([[0, 1n]]);
    for (const [i, e] of events.entries()) {
      const next = new Map<number, bigint>(),
        pr = marginal[i]!,
        sig = (e.primaryMask << l) | e.logicalMask;
      for (const [s, m] of approx) {
        spend();
        if (m * (witnessMass - pr) > 0n) add(next, s, m * (witnessMass - pr));
        if (m * pr > 0n) add(next, s ^ sig, m * pr);
      }
      approx = next;
    }
    const independent = select(approx);
    const columns = [...groups].map(([signature, indices]) => {
      let odd = 0n,
        total = 1n;
      for (const i of indices) {
        spend();
        const m = marginal[i]!;
        odd = odd * (witnessMass - m) + (total - odd) * m;
        total *= witnessMass;
      }
      return {
        primaryMask: signature >> l,
        logicalMask: signature & mask,
        eventIds: indices.map((i) => events[i]!.id),
        exactColumnParity: frac(column.get(signature) ?? 0n, witnessMass),
        independentFoldedParity: frac(odd, total),
      };
    });
    const asPosterior = (x: ReturnType<typeof select>) =>
      x.out.map((m, logical) => ({ logical, probability: frac(m, x.total) }));
    return {
      status: 'evaluated' as const,
      work,
      report: {
        witnessProbability: frac(witnessMass, den),
        primaryGivenWitness: frac(conditioned.total, witnessMass),
        // No primary observation was used to calculate these scalars.
        extrinsicEventMarginals: events.map((e, i) => ({
          id: e.id,
          probability: frac(marginal[i]!, witnessMass),
        })),
        columns,
        exactPosterior: asPosterior(conditioned),
        exactMapLogical: conditioned.winner,
        exactMapRisk: frac(
          conditioned.total - conditioned.out[conditioned.winner]!,
          conditioned.total,
        ),
        independentlyFoldedPosterior: independent.total === 0n ? null : asPosterior(independent),
        independentlyFoldedMapLogical: independent.total === 0n ? null : independent.winner,
        independentMapTrueRisk:
          independent.total === 0n
            ? null
            : frac(conditioned.total - conditioned.out[independent.winner]!, conditioned.total),
        excessTrueRisk:
          independent.total === 0n
            ? null
            : frac(
                conditioned.out[conditioned.winner]! - conditioned.out[independent.winner]!,
                conditioned.total,
              ),
        scope:
          'exact-declared-small-fault-model-and-independent-posterior-folding-approximation' as const,
      },
    };
  } catch (e) {
    if (!(e instanceof Exhausted)) throw e;
    return { status: 'budget-exhausted' as const, work, report: null };
  }
}
