/** QEDO-inspired exact found-mass lower bound for one binary logical observable.
 * arXiv:2612.45429v1, Eq. (3). Search membership is declared before actual
 * shots; the synthetic model does not certify independence or hardware. */
import { createHash } from 'node:crypto';
import {
  addExactProbability,
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';

type Fraction = { readonly numerator: string; readonly denominator: string };
export interface DecoderAuditOutcome {
  readonly id: string;
  readonly probability: Fraction;
  readonly syndrome: string;
  readonly logical: 0 | 1;
}
export interface DecoderAuditGroup {
  readonly id: string;
  readonly outcomes: readonly DecoderAuditOutcome[];
}
export interface DecoderAuditModel {
  readonly contextId: string;
  readonly syndromeBits: number;
  readonly groups: readonly DecoderAuditGroup[];
  readonly maxRationalBits: number;
}
export interface DecoderAuditPlan {
  /** One predeclared configuration list per syndrome; a config selects exactly one outcome/group. */
  readonly syndrome: string;
  readonly prediction: 0 | 1;
  readonly foundConfigurations: ReadonlyArray<readonly string[]>;
}
const ZERO: ExactProbability = { p: 0n, q: 1n };
const ONE: ExactProbability = { p: 1n, q: 1n };
const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
const min = (a: ExactProbability, b: ExactProbability) => (cmp(a, b) <= 0n ? a : b);
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function label(x: unknown) {
  if (typeof x !== 'string' || !x.trim() || x.length > 256)
    throw new RangeError('Invalid audit identity');
}
/** Recompute all found masses directly from the categorical model, reject
 * duplicate configurations and mismatched syndromes. For each syndrome, the
 * exact expected probability of a QEDO mark is min(found[0],found[1]).
 * Unsearched configurations/syndromes only weaken the bound. */
export function prepareDecoderFoundMassAudit(
  model: DecoderAuditModel,
  plans: readonly DecoderAuditPlan[],
  maxConfigurations: number,
) {
  label(model.contextId);
  const bits = model.maxRationalBits;
  const n = model.syndromeBits;
  if (
    !Number.isSafeInteger(n) ||
    n < 0 ||
    n > 64 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384 ||
    !Number.isSafeInteger(maxConfigurations) ||
    maxConfigurations < 0 ||
    maxConfigurations > 20000 ||
    model.groups.length > 64 ||
    plans.length > 20000
  )
    throw new RangeError('Invalid bounded decoder audit dimensions');
  const validSyndrome = (s: unknown): s is string =>
    typeof s === 'string' && s.length === n && !/[^01]/.test(s);
  const logical = (v: unknown): v is 0 | 1 => v === 0 || v === 1;
  const groupIds = new Set<string>();
  const groups = model.groups.map((group) => {
    label(group.id);
    if (groupIds.has(group.id) || group.outcomes.length === 0 || group.outcomes.length > 64)
      throw new RangeError('Invalid categorical audit group');
    groupIds.add(group.id);
    const outcomes = new Map<string, { p: ExactProbability; s: bigint; l: number }>();
    let total = ZERO;
    for (const o of group.outcomes) {
      label(o.id);
      if (outcomes.has(o.id) || !validSyndrome(o.syndrome) || !logical(o.logical))
        throw new RangeError('Invalid categorical audit outcome');
      const p = parseExactProbabilityFraction(
        o.probability.numerator,
        o.probability.denominator,
        bits,
      );
      total = addExactProbability(total, p, bits);
      outcomes.set(o.id, { p, s: BigInt('0b' + (o.syndrome || '0')), l: o.logical });
    }
    if (cmp(total, ONE) !== 0n)
      throw new RangeError('Categorical audit probabilities must sum to one');
    return outcomes;
  });
  const modelDigest = sha([
    'binary-logical-categorical-audit-v1',
    model.contextId,
    n,
    model.groups.map((g, i) => [
      g.id,
      [...groups[i]!.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([id, o]) => [id, serializeExactProbability(o.p), o.s.toString(), o.l]),
    ]),
  ]);
  const resultRows: Array<{
    syndrome: string;
    prediction: 0 | 1;
    foundMass: readonly [Fraction, Fraction];
    failureMarkProbability: Fraction;
    expectedMarkedJointMass: Fraction;
    configurations: readonly string[];
  }> = [];
  const seenSyndromes = new Set<string>();
  let total = ZERO,
    configurations = 0;
  for (const plan of plans) {
    if (
      !validSyndrome(plan.syndrome) ||
      !logical(plan.prediction) ||
      seenSyndromes.has(plan.syndrome)
    )
      throw new RangeError('Invalid or duplicate syndrome plan');
    seenSyndromes.add(plan.syndrome);
    if (plan.foundConfigurations.length > maxConfigurations - configurations)
      throw new RangeError('Decoder audit configuration budget exceeded');
    const seen = new Set<string>();
    const byLogical: [ExactProbability, ExactProbability] = [ZERO, ZERO];
    for (const config of plan.foundConfigurations) {
      if (config.length !== groups.length)
        throw new RangeError('Audit configuration must select one outcome per group');
      const key = JSON.stringify(config);
      if (seen.has(key)) throw new RangeError('Duplicate found fault configuration');
      seen.add(key);
      configurations++;
      let p = ONE,
        s = 0n,
        l = 0;
      for (const [i, id] of config.entries()) {
        const outcome = groups[i]!.get(id);
        if (!outcome) throw new RangeError('Unknown categorical outcome');
        p = exactProbability(p.p * outcome.p.p, p.q * outcome.p.q, bits);
        s ^= outcome.s;
        l ^= outcome.l;
      }
      if (s !== BigInt('0b' + (plan.syndrome || '0')))
        throw new RangeError('Found configuration has wrong syndrome');
      byLogical[l] = addExactProbability(byLogical[l]!, p, bits);
    }
    const predicted = byLogical[plan.prediction],
      incorrect = byLogical[(1 - plan.prediction) as 0 | 1];
    const threshold =
      incorrect.p === 0n
        ? ZERO
        : cmp(predicted, incorrect) >= 0n
          ? ONE
          : exactProbability(predicted.p * incorrect.q, predicted.q * incorrect.p, bits);
    const mass = min(predicted, incorrect);
    total = addExactProbability(total, mass, bits);
    resultRows.push({
      syndrome: plan.syndrome,
      prediction: plan.prediction,
      foundMass: [serializeExactProbability(byLogical[0]), serializeExactProbability(byLogical[1])],
      failureMarkProbability: serializeExactProbability(threshold),
      expectedMarkedJointMass: serializeExactProbability(mass),
      configurations: [...seen].sort(),
    });
  }
  resultRows.sort((a, b) => (a.syndrome < b.syndrome ? -1 : a.syndrome > b.syndrome ? 1 : 0));
  const planDigest = sha([modelDigest, resultRows]);
  return {
    modelDigest,
    planDigest,
    rows: resultRows,
    configurations,
    optimalLogicalFailureLowerBound: serializeExactProbability(total),
    scope: 'declared-independent-categorical-model-exact-found-mass' as const,
    empiricalHardwareClaimAllowed: false as const,
  };
}
