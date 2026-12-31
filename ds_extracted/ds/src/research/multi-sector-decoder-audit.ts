/** Exact multi-logical QEDO main-search marking (arXiv:2612.45429v1
 * Appendix A.1, two directions, no regional search). All found sets and
 * masses freeze before actual simulated faults are revealed. */
import { createHash } from 'node:crypto';
import { certifyDiscreteDecoderMarkerMass } from './discrete-decoder-marker-mass.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface MultiSectorAuditOutcome {
  readonly id: string;
  readonly probability: Fraction;
  readonly syndrome: string;
  readonly sector: string;
}
export interface MultiSectorAuditModel {
  readonly contextId: string;
  readonly syndromeBits: number;
  readonly logicalBits: number;
  readonly groups: ReadonlyArray<{
    readonly id: string;
    readonly outcomes: readonly MultiSectorAuditOutcome[];
  }>;
  readonly maxRationalBits: number;
}
export interface MultiSectorAuditPlan {
  readonly syndrome: string;
  readonly prediction: string;
  /** One or two syndrome-only search directions. Each config chooses one outcome per group. */
  readonly directions: ReadonlyArray<ReadonlyArray<readonly string[]>>;
}
const ZERO: ExactProbability = { p: 0n, q: 1n },
  ONE: ExactProbability = { p: 1n, q: 1n };
const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
const lesser = (a: ExactProbability, b: ExactProbability) => (cmp(a, b) <= 0n ? a : b);
const greater = (a: ExactProbability, b: ExactProbability) => (cmp(a, b) >= 0n ? a : b);
const label = (x: string) => typeof x === 'string' && !!x.trim() && x.length <= 256;
const word = (x: string, n: number) => typeof x === 'string' && x.length === n && !/[^01]/.test(x);
const asMask = (x: string) => BigInt('0b' + (x || '0'));
const asWord = (x: bigint, n: number) => (n === 0 ? '' : x.toString(2).padStart(n, '0'));
export function freezeMultiSectorDecoderAudit(
  model: MultiSectorAuditModel,
  plans: readonly MultiSectorAuditPlan[],
  maxFoundConfigurations: number,
) {
  const m = structuredClone(model),
    frozen = structuredClone(plans),
    bits = m.maxRationalBits;
  if (
    !label(m.contextId) ||
    !Number.isSafeInteger(m.syndromeBits) ||
    m.syndromeBits < 0 ||
    m.syndromeBits > 64 ||
    !Number.isSafeInteger(m.logicalBits) ||
    m.logicalBits < 1 ||
    m.logicalBits > 16 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384 ||
    m.groups.length > 64 ||
    !Number.isSafeInteger(maxFoundConfigurations) ||
    maxFoundConfigurations < 0 ||
    maxFoundConfigurations > 20000 ||
    frozen.length > 20000
  )
    throw new RangeError('Invalid bounded multi-sector audit');
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const sub = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, bits);
  const mul = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const ratio = (n: ExactProbability, d: ExactProbability) =>
    d.p === 0n ? ZERO : cmp(n, d) >= 0n ? ONE : exactProbability(n.p * d.q, n.q * d.p, bits);
  const groupIds = new Set<string>();
  const groups = m.groups.map((g) => {
    if (!label(g.id) || groupIds.has(g.id) || g.outcomes.length < 1 || g.outcomes.length > 64)
      throw new RangeError('Invalid multi-sector categorical group');
    groupIds.add(g.id);
    const outcomes = new Map<string, { prob: ExactProbability; s: bigint; l: bigint }>();
    let total = ZERO;
    for (const o of g.outcomes) {
      if (
        !label(o.id) ||
        outcomes.has(o.id) ||
        !word(o.syndrome, m.syndromeBits) ||
        !word(o.sector, m.logicalBits)
      )
        throw new RangeError('Invalid multi-sector outcome');
      const prob = parseExactProbabilityFraction(
        o.probability.numerator,
        o.probability.denominator,
        bits,
      );
      total = add(total, prob);
      outcomes.set(o.id, { prob, s: asMask(o.syndrome), l: asMask(o.sector) });
    }
    if (cmp(total, ONE) !== 0n) throw new RangeError('Categorical probabilities must sum to one');
    return outcomes;
  });
  function config(ids: readonly string[]) {
    if (ids.length !== groups.length)
      throw new RangeError('Configuration must choose one outcome per group');
    let mass = ONE,
      s = 0n,
      l = 0n;
    for (const [i, id] of ids.entries()) {
      const o = groups[i]!.get(id);
      if (!o) throw new RangeError('Unknown categorical outcome');
      mass = mul(mass, o.prob);
      s ^= o.s;
      l ^= o.l;
    }
    return {
      key: JSON.stringify(ids),
      mass,
      syndrome: asWord(s, m.syndromeBits),
      sector: asWord(l, m.logicalBits),
    };
  }
  const modelDigest = createHash('sha256').update(JSON.stringify(m)).digest('hex');
  const planDigest = createHash('sha256')
    .update(JSON.stringify([modelDigest, frozen]))
    .digest('hex');
  const rows: Array<{
    syndrome: string;
    prediction: string;
    leader: string;
    expectedMarked: Fraction;
    foundUnionMapLoss: Fraction;
  }> = [];
  const bySyndrome = new Map<
    string,
    { prediction: string; thresholds: Map<string, ExactProbability> }
  >();
  const markerMassRows: Array<{ faultMass: Fraction; markThreshold: Fraction }> = [];
  let work = 0,
    totalMark = ZERO,
    totalUnion = ZERO;
  type Found = ReturnType<typeof config>;
  for (const plan of frozen) {
    if (
      !word(plan.syndrome, m.syndromeBits) ||
      !word(plan.prediction, m.logicalBits) ||
      bySyndrome.has(plan.syndrome) ||
      plan.directions.length < 1 ||
      plan.directions.length > 2
    )
      throw new RangeError('Invalid or duplicate syndrome plan');
    const union = new Map<string, Found>();
    const directions = plan.directions.map((d) => {
      const own = new Set<string>(),
        bySector = new Map<string, { found: Found[]; mass: ExactProbability }>();
      for (const ids of d) {
        if (work === maxFoundConfigurations)
          throw new RangeError('Multi-sector found configuration budget exceeded');
        work++;
        const f = config(ids);
        if (f.syndrome !== plan.syndrome || own.has(f.key))
          throw new RangeError('Wrong syndrome or duplicated direction configuration');
        own.add(f.key);
        union.set(f.key, f);
        const row = bySector.get(f.sector) ?? { found: [], mass: ZERO };
        row.found.push(f);
        row.mass = add(row.mass, f.mass);
        bySector.set(f.sector, row);
      }
      return bySector;
    });
    const sectors = [
      ...new Set([plan.prediction, ...[...union.values()].map((f) => f.sector)]),
    ].sort();
    const mass = new Map(
      sectors.map((s) => [
        s,
        directions.reduce((best, d) => greater(best, d.get(s)?.mass ?? ZERO), ZERO),
      ]),
    );
    let leader = sectors[0]!;
    for (const s of sectors) if (cmp(mass.get(s)!, mass.get(leader)!) > 0n) leader = s;
    const thresholds = new Map<string, ExactProbability>();
    for (const sector of sectors) {
      if (sector === plan.prediction) continue;
      const competitor = sector === leader ? plan.prediction : leader;
      let remaining = mass.get(competitor)!;
      const selected = directions
        .flatMap((d) => (d.get(sector) ? [d.get(sector)!] : []))
        .sort((a, b) => (cmp(a.mass, b.mass) > 0n ? -1 : cmp(a.mass, b.mass) < 0n ? 1 : 0));
      for (const set of selected) {
        const w = ratio(remaining, set.mass),
          spent = lesser(remaining, set.mass);
        remaining = sub(remaining, spent);
        // Overlapping configurations receive MAX threshold, never sum, so
        // the competitor's budget is not reused across directions.
        for (const f of set.found) thresholds.set(f.key, greater(thresholds.get(f.key) ?? ZERO, w));
      }
    }
    let mark = ZERO,
      sum = ZERO,
      best = ZERO;
    const unionSectors = new Map<string, ExactProbability>();
    for (const f of union.values()) {
      const threshold = thresholds.get(f.key) ?? ZERO;
      mark = add(mark, mul(f.mass, threshold));
      markerMassRows.push({
        faultMass: serializeExactProbability(f.mass),
        markThreshold: serializeExactProbability(threshold),
      });
      sum = add(sum, f.mass);
      const v = add(unionSectors.get(f.sector) ?? ZERO, f.mass);
      unionSectors.set(f.sector, v);
      best = greater(best, v);
    }
    const mapLoss = sub(sum, best);
    if (cmp(mark, mapLoss) > 0n)
      throw new Error('Multi-sector marking violates distinct-sector payment bound');
    totalMark = add(totalMark, mark);
    totalUnion = add(totalUnion, mapLoss);
    rows.push({
      syndrome: plan.syndrome,
      prediction: plan.prediction,
      leader,
      expectedMarked: serializeExactProbability(mark),
      foundUnionMapLoss: serializeExactProbability(mapLoss),
    });
    bySyndrome.set(plan.syndrome, { prediction: plan.prediction, thresholds });
  }
  function mark(actual: readonly string[], prediction: string, ticket: Fraction) {
    if (!word(prediction, m.logicalBits)) throw new RangeError('Invalid multi-sector prediction');
    const f = config(actual),
      row = bySyndrome.get(f.syndrome);
    if (f.mass.p === 0n) throw new RangeError('Impossible simulated fault');
    if (row && row.prediction !== prediction)
      throw new RangeError('Prediction differs from frozen plan');
    const u = parseExactProbabilityFraction(ticket.numerator, ticket.denominator, 64);
    if (u.p === 0n) throw new RangeError('Positive independent ticket required');
    const failure = f.sector !== prediction,
      theta = row?.thresholds.get(f.key) ?? ZERO;
    return {
      planDigest,
      syndrome: f.syndrome,
      sector: f.sector,
      failure,
      marked: failure && cmp(u, theta) <= 0n,
    };
  }
  return {
    modelDigest,
    planDigest,
    rows,
    foundConfigurations: work,
    expectedMarkedLowerBound: serializeExactProbability(totalMark),
    foundUnionMapLossLowerBound: serializeExactProbability(totalUnion),
    mark,
    discreteTicketMass: (ticketBits: number) =>
      certifyDiscreteDecoderMarkerMass(markerMassRows, ticketBits, bits),
    scope: 'exact-categorical-multi-sector-frozen-search-simulation-only' as const,
  };
}
