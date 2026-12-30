/** A finite, pre-fault binary specialization of QEDO Appendix A.2.
 * One declared regional subset, leaving the main mark's actual budget intact. */
import { createHash } from 'node:crypto';
import {
  prepareDecoderFoundMassAudit,
  type DecoderAuditModel,
  type DecoderAuditPlan,
} from './decoder-found-mass-audit.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { certifyDiscreteDecoderMarkerMass } from './discrete-decoder-marker-mass.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface RegionalBinaryDecoderAuditPlan extends DecoderAuditPlan {
  /** Group positions freely varied by the declared regional search. */
  readonly variedGroupIndices: readonly number[];
  /** Found configurations, grouped only by their fixed outside assignment. */
  readonly regionalFoundConfigurations: ReadonlyArray<readonly string[]>;
}
export function freezeRegionalBinaryDecoderAudit(
  model: DecoderAuditModel,
  plans: readonly RegionalBinaryDecoderAuditPlan[],
  maxConfigurations: number,
) {
  const m = structuredClone(model),
    p = structuredClone(plans);
  if (
    !Number.isSafeInteger(maxConfigurations) ||
    maxConfigurations < 0 ||
    maxConfigurations > 20000 ||
    p.length > 20000
  )
    throw new RangeError('Invalid bounded regional decoder audit');
  let count = 0;
  for (const row of p) {
    count += row.foundConfigurations.length + row.regionalFoundConfigurations.length;
    if (count > maxConfigurations)
      throw new RangeError('Regional decoder found configuration budget exceeded');
    const varied = new Set(row.variedGroupIndices);
    if (
      varied.size !== row.variedGroupIndices.length ||
      [...varied].some((i) => !Number.isSafeInteger(i) || i < 0 || i >= m.groups.length)
    )
      throw new RangeError('Invalid regional varied group indices');
  }
  const main = prepareDecoderFoundMassAudit(m, p, maxConfigurations);
  const regional = prepareDecoderFoundMassAudit(
    m,
    p.map((row) => ({
      syndrome: row.syndrome,
      prediction: row.prediction,
      foundConfigurations: row.regionalFoundConfigurations,
    })),
    maxConfigurations,
  );
  const bits = m.maxRationalBits,
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const mul = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  const min = (a: ExactProbability, b: ExactProbability) => (cmp(a, b) <= 0n ? a : b);
  const clipped = (n: bigint, d: bigint) => (n >= d ? one : exactProbability(n, d, bits));
  const groups = m.groups.map(
    (g) => new Map(g.outcomes.map((o) => [o.id, { ...o, p: parse(o.probability) }])),
  );
  function configuration(ids: readonly string[]) {
    if (ids.length !== groups.length)
      throw new RangeError('Invalid regional fault configuration length');
    let mass = one,
      logical = 0,
      syndrome = 0n;
    for (const [i, id] of ids.entries()) {
      const o = groups[i]!.get(id);
      if (!o) throw new RangeError('Unknown regional fault outcome');
      mass = mul(mass, o.p);
      logical ^= o.logical;
      syndrome ^= BigInt('0b' + (o.syndrome || '0'));
    }
    return {
      key: JSON.stringify(ids),
      mass,
      logical,
      syndrome: m.syndromeBits === 0 ? '' : syndrome.toString(2).padStart(m.syndromeBits, '0'),
    };
  }
  const mainRows = new Map(main.rows.map((x) => [x.syndrome, x]));
  const regionalRows = new Map(regional.rows.map((x) => [x.syndrome, x]));
  const bySyndrome = new Map<
    string,
    { prediction: 0 | 1; thresholds: Map<string, ExactProbability> }
  >();
  let total = zero,
    totalUnion = zero;
  const markerMassRows: Array<{ faultMass: Fraction; markThreshold: Fraction }> = [];
  const rows = [];
  for (const row of p) {
    const a = mainRows.get(row.syndrome)!,
      r = regionalRows.get(row.syndrome)!;
    const budget = parse(a.foundMass[row.prediction]),
      h = parse(a.expectedMarkedJointMass);
    const alpha =
      budget.p === 0n
        ? one
        : exactProbability(budget.p * h.q - h.p * budget.q, budget.p * h.q, bits);
    const threshold = parse(a.failureMarkProbability);
    const outside = new Set(row.variedGroupIndices);
    const mainMembers = new Set(a.configurations);
    const union = new Map<string, ReturnType<typeof configuration>>();
    const regionByKey = new Map<
      string,
      {
        mass: [ExactProbability, ExactProbability];
        members: Array<ReturnType<typeof configuration>>;
      }
    >();
    for (const key of a.configurations) {
      const ids = JSON.parse(key) as string[];
      union.set(key, configuration(ids));
    }
    for (const ids of row.regionalFoundConfigurations) {
      const f = configuration(ids),
        z = JSON.stringify(ids.filter((_, i) => !outside.has(i)));
      const group: {
        mass: [ExactProbability, ExactProbability];
        members: Array<ReturnType<typeof configuration>>;
      } = regionByKey.get(z) ?? { mass: [zero, zero], members: [] };
      group.members.push(f);
      group.mass[f.logical] = add(group.mass[f.logical]!, f.mass);
      regionByKey.set(z, group);
      union.set(f.key, f);
    }
    // Regional totals were separately validated by the original exact audit.
    if (r.configurations.length !== row.regionalFoundConfigurations.length)
      throw new Error('Regional configuration identity mismatch');
    const extra = new Map<string, ExactProbability>();
    for (const group of regionByKey.values()) {
      const af = group.mass[1 - row.prediction]!,
        bf = group.mass[row.prediction];
      const weight = af.p === 0n ? zero : clipped(alpha.p * bf.p * af.q, alpha.q * bf.q * af.p);
      for (const f of group.members) if (f.logical !== row.prediction) extra.set(f.key, weight);
    }
    const thresholds = new Map<string, ExactProbability>();
    let mark = zero;
    const masses: [ExactProbability, ExactProbability] = [zero, zero];
    for (const f of union.values()) {
      masses[f.logical] = add(masses[f.logical]!, f.mass);
      if (f.logical === row.prediction) continue;
      const mainWeight = mainMembers.has(f.key) ? threshold : zero,
        regionalWeight = extra.get(f.key) ?? zero;
      const v = clipped(
        mainWeight.p * regionalWeight.q + regionalWeight.p * mainWeight.q,
        mainWeight.q * regionalWeight.q,
      );
      thresholds.set(f.key, v);
      mark = add(mark, mul(f.mass, v));
      markerMassRows.push({
        faultMass: serializeExactProbability(f.mass),
        markThreshold: serializeExactProbability(v),
      });
    }
    const unionBound = min(masses[0], masses[1]);
    if (cmp(mark, unionBound) > 0n || cmp(mark, h) < 0n)
      throw new Error('Regional marking violates exact found-union budget');
    total = add(total, mark);
    totalUnion = add(totalUnion, unionBound);
    rows.push({
      syndrome: row.syndrome,
      mainMarkedMass: serializeExactProbability(h),
      regionalScale: serializeExactProbability(alpha),
      markedMass: serializeExactProbability(mark),
      foundUnionLossLower: serializeExactProbability(unionBound),
    });
    bySyndrome.set(row.syndrome, { prediction: row.prediction, thresholds });
  }
  const planDigest = createHash('sha256')
    .update(JSON.stringify([main.modelDigest, p]))
    .digest('hex');
  function mark(ids: readonly string[], prediction: 0 | 1, ticket: Fraction) {
    const checked: unknown = prediction;
    if (checked !== 0 && checked !== 1) throw new RangeError('Invalid regional prediction');
    const f = configuration(ids),
      row = bySyndrome.get(f.syndrome);
    if (f.mass.p === 0n) throw new RangeError('Impossible regional observation');
    if (row && row.prediction !== prediction)
      throw new RangeError('Prediction differs from frozen regional plan');
    const u = parseExactProbabilityFraction(ticket.numerator, ticket.denominator, 64);
    if (u.p === 0n) throw new RangeError('Positive independent ticket required');
    const failure = f.logical !== prediction;
    return {
      planDigest,
      syndrome: f.syndrome,
      failure,
      marked: failure && cmp(u, row?.thresholds.get(f.key) ?? zero) <= 0n,
    };
  }
  return {
    modelDigest: main.modelDigest,
    planDigest,
    rows,
    foundConfigurations: count,
    expectedMarkedMassLower: serializeExactProbability(total),
    foundUnionOptimalFailureLower: serializeExactProbability(totalUnion),
    mark,
    discreteTicketMass: (ticketBits: number) =>
      certifyDiscreteDecoderMarkerMass(markerMassRows, ticketBits, bits),
    scope: 'exact-binary-one-region-frozen-search-simulation-only' as const,
  };
}
