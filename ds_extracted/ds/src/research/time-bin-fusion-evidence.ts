import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability as P,
} from './exact-probability.js';
/** Two independent single-pair sources, two declared fusion modes and
 * explicitly incoherent false heralds. arXiv:2612.39941v1 Eq.5–7,S17–19.
 * This is not tomography, a multiphoton scattering calculation or an
 * experimental witness without calibrated input evidence. */
export interface FusionProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface TimeBinFusionMode {
  readonly firstBranchDelivery: FusionProbability;
  readonly secondBranchDelivery: FusionProbability;
  readonly coherenceRetention: FusionProbability;
  readonly otherTrialHeraldProbability: FusionProbability;
  readonly otherHeraldTargetPopulation: FusionProbability;
}
export interface TimeBinFusionRequest {
  readonly contextId: string;
  readonly twoSinglePairTrialProbability: FusionProbability;
  readonly sourceOneEarlyProbability: FusionProbability;
  readonly sourceTwoEarlyProbability: FusionProbability;
  readonly staticSwap: TimeBinFusionMode;
  readonly activeGhz: TimeBinFusionMode;
  readonly minimumHeraldProbability: FusionProbability;
  readonly sqrtPrecisionBits: number;
}
const ONE: P = { p: 1n, q: 1n },
  HALF: P = { p: 1n, q: 2n };
const f = (n: bigint, d: bigint) => exactProbability(n, d, 16384);
const mul = (a: P, b: P) => f(a.p * b.p, a.q * b.q);
const add = (a: P, b: P) => addExactProbability(a, b, 16384);
const not = (a: P) => f(a.q - a.p, a.q);
const cmp = (a: P, b: P) => a.p * b.q - b.p * a.q;
const s = serializeExactProbability;
function parse(p: FusionProbability) {
  const raw: unknown = p;
  if (
    raw === null ||
    typeof raw !== 'object' ||
    !Number.isSafeInteger(p.numerator) ||
    !Number.isSafeInteger(p.denominator)
  )
    throw new RangeError('Invalid fusion probability');
  return f(BigInt(p.numerator), BigInt(p.denominator));
}
function sqrtFloor(x: bigint) {
  if (x === 0n) return 0n;
  let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const z = (y + x / y) >> 1n;
    if (z >= y) return y;
    y = z;
  }
}
export function evaluateTimeBinFusionEvidence(r: TimeBinFusionRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Number.isSafeInteger(r.sqrtPrecisionBits) ||
    r.sqrtPrecisionBits < 16 ||
    r.sqrtPrecisionBits > 256
  )
    throw new RangeError('Invalid time-bin fusion evidence context or precision');
  const pair = parse(r.twoSinglePairTrialProbability),
    e1 = parse(r.sourceOneEarlyProbability),
    e2 = parse(r.sourceTwoEarlyProbability),
    minimum = parse(r.minimumHeraldProbability);
  const scale = 1n << BigInt(r.sqrtPrecisionBits);
  const evaluate = (
    mode: TimeBinFusionMode,
    u: P,
    v: P,
    proj: P,
    kind: 'swapped-bell' | 'active-ghz',
  ) => {
    const raw: unknown = mode;
    if (raw === null || typeof raw !== 'object') throw new RangeError('Missing fusion mode');
    const tu = parse(mode.firstBranchDelivery),
      tv = parse(mode.secondBranchDelivery),
      coh = parse(mode.coherenceRetention);
    const other = mul(not(pair), parse(mode.otherTrialHeraldProbability)),
      otherTarget = mul(other, parse(mode.otherHeraldTargetPopulation));
    const a = mul(mul(mul(pair, u), proj), tu),
      b = mul(mul(mul(pair, v), proj), tv);
    const trueHerald = add(a, b),
      herald = add(trueHerald, other);
    const target = add(trueHerald, otherTarget);
    const cohSquare = mul(mul(a, b), mul(coh, coh));
    if (herald.p === 0n)
      return {
        kind,
        heraldProbability: s(herald),
        trueHeraldProbability: s(trueHerald),
        falseHeraldProbability: s(other),
        conditionalFidelity: null,
        conditionalCoherenceSquared: null,
        strictHalfWitness: false,
        deliveryCertified: false,
      };
    const pop = conditionalExactProbability(target, herald, 16384)!;
    const cs = conditionalExactProbability(cohSquare, mul(herald, herald), 16384)!;
    const floor = sqrtFloor((cs.p * scale * scale) / cs.q),
      perfect = floor * floor * cs.q === cs.p * scale * scale;
    const lo = add(mul(pop, HALF), f(floor, scale));
    const upperN = pop.p * scale + 2n * (floor + (perfect ? 0n : 1n)) * pop.q,
      upperD = 2n * pop.q * scale;
    const hi = upperN > upperD ? ONE : f(upperN, upperD);
    // F>1/2 iff |coherence|>(1-target population)/2. Compare squares exactly.
    const threshold = mul(not(pop), HALF);
    const strict = cmp(cs, mul(threshold, threshold)) > 0n;
    return {
      kind,
      heraldProbability: s(herald),
      trueHeraldProbability: s(trueHerald),
      falseHeraldProbability: s(other),
      targetPopulation: s(pop),
      conditionalCoherenceSquared: s(cs),
      conditionalFidelity: { lower: s(lo), upper: s(hi) },
      strictHalfWitness: strict,
      deliveryCertified: cmp(herald, minimum) >= 0n,
    };
  };
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    swap: evaluate(r.staticSwap, mul(e1, not(e2)), mul(not(e1), e2), HALF, 'swapped-bell'),
    ghz: evaluate(r.activeGhz, mul(e1, e2), mul(not(e1), not(e2)), ONE, 'active-ghz'),
    scope: 'declared-postselected-two-branch-model' as const,
  };
}
