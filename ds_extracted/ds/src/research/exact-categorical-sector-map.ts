import { createHash } from 'node:crypto';
import {
  freezeMultiSectorDecoderAudit,
  type MultiSectorAuditModel,
} from './multi-sector-decoder-audit.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';

export interface ExactCategoricalSectorMapRequest {
  readonly model: MultiSectorAuditModel;
  readonly predictions: ReadonlyArray<{ readonly syndrome: string; readonly sector: string }>;
  readonly maxStates: number;
  readonly maxTransitions: number;
}

/** Bounded exact XOR-convolution DP over the joint syndrome/logical sector
 * rather than enumerating every mutually exclusive configuration. */
export function certifyExactCategoricalSectorMap(input: ExactCategoricalSectorMapRequest) {
  const r = structuredClone(input),
    m = r.model;
  const valid = (v: number, lo: number, hi: number) =>
    Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !valid(m.syndromeBits, 0, 12) ||
    !valid(m.logicalBits, 1, 16) ||
    r.predictions.length !== 2 ** m.syndromeBits ||
    !valid(r.maxStates, 1, 200000) ||
    !valid(r.maxTransitions, 1, 2000000)
  )
    throw new RangeError('Invalid bounded categorical sector map');
  const frozen = freezeMultiSectorDecoderAudit(m, [], 0),
    bits = m.maxRationalBits;
  const mask = (x: string) => BigInt('0b' + (x || '0'));
  const word = (x: bigint, n: number) => (n === 0 ? '' : x.toString(2).padStart(n, '0'));
  const L = BigInt(m.logicalBits),
    logicalMask = (1n << L) - 1n;
  const predictions = new Map<bigint, bigint>();
  for (const p of r.predictions) {
    if (
      p.syndrome.length !== m.syndromeBits ||
      p.sector.length !== m.logicalBits ||
      /[^01]/.test(p.syndrome + p.sector) ||
      predictions.has(mask(p.syndrome))
    )
      throw new RangeError('Invalid or duplicate frozen sector prediction');
    predictions.set(mask(p.syndrome), mask(p.sector));
  }
  const modelDigest = frozen.modelDigest;
  const predictionDigest = createHash('sha256')
    .update(JSON.stringify([modelDigest, r.predictions]))
    .digest('hex');
  const zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const multiply = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  const scope = 'bounded-exact-declared-categorical-sector-map-not-device-calibration' as const;
  let frontier = new Map<bigint, ExactProbability>([[0n, one]]),
    transitions = 0,
    peakStates = 1;
  for (const g of m.groups) {
    const next = new Map<bigint, ExactProbability>();
    const outcomes = g.outcomes.map((o) => ({
      key: (mask(o.syndrome) << L) | mask(o.sector),
      p: parseExactProbabilityFraction(o.probability.numerator, o.probability.denominator, bits),
    }));
    for (const [key, mass] of frontier)
      for (const o of outcomes) {
        if (transitions === r.maxTransitions)
          return { status: 'transition-budget-exhausted' as const, scope, certificate: null };
        transitions++;
        if (o.p.p === 0n) continue;
        const k = key ^ o.key;
        if (!next.has(k) && next.size === r.maxStates)
          return { status: 'state-budget-exhausted' as const, scope, certificate: null };
        next.set(k, add(next.get(k) ?? zero, multiply(mass, o.p)));
      }
    frontier = next;
    peakStates = Math.max(peakStates, frontier.size);
  }
  const bySyndrome = new Map<
    bigint,
    { total: ExactProbability; best: ExactProbability; winner: bigint; chosen: ExactProbability }
  >();
  for (const [key, mass] of frontier) {
    const s = key >> L,
      l = key & logicalMask;
    const row = bySyndrome.get(s) ?? { total: zero, best: zero, winner: 0n, chosen: zero };
    row.total = add(row.total, mass);
    if (cmp(mass, row.best) > 0n || (cmp(mass, row.best) === 0n && l < row.winner)) {
      row.best = mass;
      row.winner = l;
    }
    if (l === predictions.get(s)) row.chosen = mass;
    bySyndrome.set(s, row);
  }
  let total = zero,
    best = zero,
    chosen = zero;
  const rows = [];
  for (const [s, row] of [...bySyndrome].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    total = add(total, row.total);
    best = add(best, row.best);
    chosen = add(chosen, row.chosen);
    rows.push({
      syndrome: word(s, m.syndromeBits),
      mapSector: word(row.winner, m.logicalBits),
      syndromeMass: serializeExactProbability(row.total),
      optimalSuccessMass: serializeExactProbability(row.best),
      decoderSuccessMass: serializeExactProbability(row.chosen),
    });
  }
  if (cmp(total, one) !== 0n || cmp(chosen, best) > 0n)
    throw new Error('Exact categorical sector DP mass invariant');
  const optimal = exactProbability(best.q - best.p, best.q, bits),
    decoder = exactProbability(chosen.q - chosen.p, chosen.q, bits),
    excess = exactProbability(best.p * chosen.q - chosen.p * best.q, best.q * chosen.q, bits);
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      modelDigest,
      predictionDigest,
      rows,
      transitions,
      peakStates,
      finalStates: frontier.size,
      exactOptimalLogicalFailure: serializeExactProbability(optimal),
      exactDecoderLogicalFailure: serializeExactProbability(decoder),
      exactAvoidableLogicalFailure: serializeExactProbability(excess),
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
