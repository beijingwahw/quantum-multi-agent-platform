import { createHash } from 'node:crypto';
import {
  optimizeQecAdaptiveAbort,
  type QecAdaptiveAbortRequest,
} from './qec-adaptive-abort-reference.js';
export interface QecAbortHeldoutEvidenceRequest {
  readonly reference: QecAdaptiveAbortRequest;
  readonly assumption: 'declared-iid-complete-heldout-shots';
  readonly confidenceFailureNumerator: number;
  readonly confidenceFailureDenominator: number;
}
const S = 1000000000n;
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
function sqrtUp(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function rational(a: bigint, b: bigint) {
  const g = gcd(a, b);
  return { numerator: (a / g).toString(), denominator: (b / g).toString() };
}
/** Matched complete heldout trajectories under a frozen prefix policy.
 * Correct-per-tick comparison uses simultaneous confidence bounds on
 * success, normalized cost, and false-abort rate; no independence between
 * candidate and baseline responses within each declared iid shot needed. */
export function evaluateQecAbortHeldoutEvidence(input: QecAbortHeldoutEvidenceRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption;
  if (
    assumption !== 'declared-iid-complete-heldout-shots' ||
    !pos(r.confidenceFailureNumerator) ||
    !pos(r.confidenceFailureDenominator) ||
    r.confidenceFailureNumerator >= r.confidenceFailureDenominator
  )
    throw new RangeError('Invalid matched abort confidence model');
  const reference = optimizeQecAdaptiveAbort(r.reference),
    a = reference.heldout,
    b = reference.heldoutFixedDepth,
    n = BigInt(a.rawShots),
    maxCost =
      BigInt(r.reference.setupTicks) +
      r.reference.measurementTicks.reduce((x, y) => x + BigInt(y), 0n) +
      BigInt(r.reference.decodeTicks);
  if (b.rawShots !== a.rawShots || BigInt(b.totalTicks) !== n * maxCost)
    throw new Error('Unmatched complete heldout population');
  let k = 0n;
  while (
    8n * BigInt(r.confidenceFailureDenominator) >
    BigInt(r.confidenceFailureNumerator) * (1n << k)
  )
    k++;
  const eps = sqrtUp(ceil(7n * k * S * S, 20n * n));
  function interval(p: bigint, q: bigint) {
    if (p < 0n || p > q) throw new Error('Invalid heldout moment');
    return { lo: max(0n, (p * S) / q - eps), hi: min(S, ceil(p * S, q) + eps) };
  }
  const candidate = interval(BigInt(a.correct), n),
    baseline = interval(BigInt(b.correct), n),
    cost = interval(BigInt(a.totalTicks), n * maxCost),
    falseAbort = interval(BigInt(a.wouldHaveBeenCorrectIfFullyDecoded), n);
  // The per-attempt cost cannot be below the mandatory setup cost.
  const costLo = max(cost.lo, (BigInt(r.reference.setupTicks) * S) / maxCost);
  // If the outward grid rounds the positive lower cost to zero, use the
  // exact mandatory setup-time bound instead of a division by zero.
  const aLo = rational(candidate.lo, cost.hi * maxCost),
    aHi =
      costLo > 0n
        ? rational(candidate.hi, costLo * maxCost)
        : rational(candidate.hi, S * BigInt(r.reference.setupTicks)),
    bLo = rational(baseline.lo, S * maxCost),
    bHi = rational(baseline.hi, S * maxCost);
  const greater = (a: ReturnType<typeof rational>, b: ReturnType<typeof rational>) =>
    BigInt(a.numerator) * BigInt(b.denominator) > BigInt(b.numerator) * BigInt(a.denominator);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    policyDigest: reference.policyDigest,
    candidateCorrectPerTick: { lower: aLo, upper: aHi },
    baselineCorrectPerTick: { lower: bLo, upper: bHi },
    wouldBeCorrectFalseAbortProbability: {
      lower: rational(falseAbort.lo, S),
      upper: rational(falseAbort.hi, S),
    },
    verdict: greater(aLo, bHi)
      ? ('candidate-efficiency-improvement-certified' as const)
      : greater(bLo, aHi)
        ? ('baseline-efficiency-improvement-certified' as const)
        : ('unresolved' as const),
    rawMatchedShots: n.toString(),
    simultaneousTailCount: 8,
    dyadicExponent: k.toString(),
    confidenceRadius: rational(eps, S),
    reference,
    hardwareOrCausalCounterfactualProved: false as const,
  };
}
