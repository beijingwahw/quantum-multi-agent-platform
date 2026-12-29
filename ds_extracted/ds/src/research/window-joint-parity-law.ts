/** Exact joint parity law; overlapping decoder contexts do not imply independent errors. */
import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  xorExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';

export interface WindowJointParityLawRequest {
  readonly contextId: string;
  readonly planDigest: string;
  readonly orderedWindowIds: readonly string[];
  readonly logicalOrder: readonly string[];
  /** Mutually exclusive complete joint error outcomes, including all-zero. */
  readonly outcomes: ReadonlyArray<{
    readonly errorWords: readonly string[];
    readonly probability: {
      readonly numerator: number | string;
      readonly denominator: number | string;
    };
  }>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
const zero: ExactProbability = { p: 0n, q: 1n };
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const valid = (n: number, a: number, b: number) => Number.isSafeInteger(n) && n >= a && n <= b;
const absolute = (x: bigint) => (x < 0n ? -x : x);
/** Compare the exact observed-declaration joint terminal XOR law with a
 * counterfactual independent-window marginal proxy. It is exact only under
 * the declared joint categorical model; no independence is inferred. */
export function evaluateWindowJointParityLaw(input: WindowJointParityLawRequest) {
  const r = structuredClone(input),
    w = r.orderedWindowIds.length,
    l = r.logicalOrder.length,
    bits = r.maxRationalBits;
  if (
    !id(r.contextId) ||
    !id(r.planDigest) ||
    !valid(w, 1, 1024) ||
    !valid(l, 1, 128) ||
    !r.orderedWindowIds.every(id) ||
    !r.logicalOrder.every(id) ||
    new Set(r.orderedWindowIds).size !== w ||
    new Set(r.logicalOrder).size !== l ||
    !valid(r.outcomes.length, 1, 100000) ||
    !valid(bits, 1, 16384) ||
    !valid(r.maxWork, 1, 2_000_000) ||
    (r.outcomes.length + 1) * w * l > r.maxWork
  )
    throw new RangeError('Invalid bounded joint window parity law');
  const marginals = Array.from({ length: w }, () => Array<ExactProbability>(l).fill(zero)),
    globalByBit = Array<ExactProbability>(l).fill(zero),
    globalWords = new Map<string, ExactProbability>(),
    seen = new Set<string>();
  let total = zero,
    any = zero;
  for (const o of r.outcomes) {
    if (
      o.errorWords.length !== w ||
      o.errorWords.some((s) => typeof s !== 'string' || s.length !== l || /[^01]/.test(s))
    )
      throw new RangeError('Malformed complete joint window error word');
    const key = JSON.stringify(o.errorWords);
    if (seen.has(key)) throw new RangeError('Duplicate joint window error outcome');
    seen.add(key);
    const p = parseExactProbabilityFraction(
      o.probability.numerator,
      o.probability.denominator,
      bits,
    );
    total = addExactProbability(total, p, bits);
    const parity = new Array<boolean>(l).fill(false);
    for (let j = 0; j < w; j++)
      for (let k = 0; k < l; k++)
        if (o.errorWords[j]![k] === '1') {
          marginals[j]![k] = addExactProbability(marginals[j]![k]!, p, bits);
          parity[k] = !parity[k];
        }
    const global = parity.map((v) => (v ? '1' : '0')).join('');
    globalWords.set(global, addExactProbability(globalWords.get(global) ?? zero, p, bits));
    if (parity.some(Boolean)) any = addExactProbability(any, p, bits);
    for (let k = 0; k < l; k++)
      if (parity[k]) globalByBit[k] = addExactProbability(globalByBit[k]!, p, bits);
  }
  if (total.p !== total.q) throw new RangeError('Joint window error probabilities must sum to one');
  const serial = serializeExactProbability;
  const comparison = r.logicalOrder.map((logicalId, k) => {
    const observed = globalByBit[k]!;
    const proxy = marginals.reduce((acc, row) => xorExactProbability(acc, row[k]!, bits), zero);
    return {
      logicalId,
      windowMarginalErrors: marginals.map((row) => serial(row[k]!)),
      exactTerminalError: serial(observed),
      hypotheticalIndependentWindowTerminalError: serial(proxy),
      absoluteProxyDifference: serial(
        exactProbability(
          absolute(observed.p * proxy.q - proxy.p * observed.q),
          observed.q * proxy.q,
          bits,
        ),
      ),
    };
  });
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    comparison,
    exactTerminalWordLaw: [...globalWords]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([word, probability]) => ({ word, probability: serial(probability) })),
    exactAnyTerminalLogicalError: serial(any),
    jointMassConserved: true as const,
    independentProxyIsCounterfactual: true as const,
    crossLogicalBitIndependenceAssumed: false as const,
    hardwareLogicalErrorCertified: false as const,
  };
}
