import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction, type ExactProbability } from './exact-probability.js';
import {
  evaluateFiniteSelectiveBinaryFrameDecoder,
  type FiniteBinaryFrameLaw,
} from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
export interface FiniteBinaryFrameEncoderSearchRequest {
  readonly law: FiniteBinaryFrameLaw;
  readonly bitBudget: number;
  readonly coverage: { readonly numerator: string; readonly denominator: string };
  readonly maxEncoderEvaluations: number;
  readonly maxTotalPosteriorWork: number;
}
/** Exhaust every unlabeled deterministic one-way partition (restricted-growth
 * strings). The exact Stirling census is reserved before enumeration; every
 * fixed encoder's selective Bayes result receives an independent replay. */
export function searchFiniteBinaryFrameEncoders(input: FiniteBinaryFrameEncoderSearchRequest) {
  const r = structuredClone(input),
    scope =
      'exact-complete-finite-deterministic-one-way-encoder-partition-search-not-random-mixtures' as const,
    n = r.law.senderRecords.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(n, 1, 12) ||
    !safe(r.bitBudget, 0, 4) ||
    !safe(r.maxEncoderEvaluations, 1, 4096) ||
    !safe(r.maxTotalPosteriorWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded finite encoder search');
  const K = Math.min(n, 2 ** r.bitBudget),
    S = Array.from({ length: n + 1 }, () => Array<bigint>(K + 1).fill(0n));
  S[0]![0] = 1n;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= K; j++) S[i]![j] = BigInt(j) * S[i - 1]![j]! + S[i - 1]![j - 1]!;
  const count = S[n]!.reduce((z, x) => z + x, 0n),
    reserved = count * BigInt(Math.max(1, r.law.atoms.length));
  if (count > BigInt(r.maxEncoderEvaluations) || reserved > BigInt(r.maxTotalPosteriorWork))
    return {
      status: 'encoder-partition-budget-exhausted' as const,
      scope,
      requiredPartitions: count.toString(),
      certificate: null,
    };
  const rows: Array<{
      messages: readonly number[];
      risk: { readonly numerator: string; readonly denominator: string };
      modelDigest: string;
    }> = [],
    assigned = Array<number>(n).fill(0);
  const state: {
    best: ReturnType<typeof evaluateFiniteSelectiveBinaryFrameDecoder> | null;
    bestMessages: number[] | null;
    bestRisk: ExactProbability | null;
    withheld: boolean;
  } = { best: null, bestMessages: null, bestRisk: null, withheld: false };
  function visit(i: number, maxUsed: number) {
    if (state.withheld) return;
    if (i < n) {
      for (let z = 0; z <= Math.min(K - 1, maxUsed + 1); z++) {
        assigned[i] = z;
        visit(i + 1, Math.max(maxUsed, z));
      }
      return;
    }
    const messages = [...assigned],
      q = {
        law: r.law,
        bitBudget: r.bitBudget,
        coverage: r.coverage,
        encoder: r.law.senderRecords.map((sender, j) => ({ sender, message: messages[j]! })),
      },
      p = evaluateFiniteSelectiveBinaryFrameDecoder(q),
      checked = verifyFiniteSelectiveBinaryFrameDecoder(q, p);
    if (checked.certificate === null) {
      state.withheld = true;
      return;
    }
    const x = p.certificate.selectiveRisk,
      e = parseExactProbabilityFraction(x.numerator, x.denominator, r.law.maxIntegerBits);
    rows.push({ messages, risk: x, modelDigest: p.certificate.modelDigest });
    if (state.bestRisk === null || e.p * state.bestRisk.q < state.bestRisk.p * e.q) {
      state.best = p;
      state.bestRisk = e;
      state.bestMessages = messages;
    }
  }
  visit(1, 0);
  if (state.withheld)
    return { status: 'encoder-proof-withheld' as const, scope, certificate: null };
  if (
    BigInt(rows.length) !== count ||
    state.best === null ||
    state.bestMessages === null ||
    state.bestRisk === null
  )
    throw new Error('Complete encoder partition enumeration invariant failed');
  const selected: ReturnType<typeof evaluateFiniteSelectiveBinaryFrameDecoder> = state.best;
  return {
    status: 'certified-deterministic-one-way-encoder-menu-minimum' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r.law, r.bitBudget, r.coverage, rows]))
        .digest('hex'),
      completePartitions: rows.length,
      reservedPosteriorWork: reserved.toString(),
      rows,
      selectedMessages: state.bestMessages,
      selectedRisk: selected.certificate.selectiveRisk,
      selected,
      optimalOverDeterministicOneWayEncoders: true as const,
      randomizedEncoderMixtureOptimalityEstablished: false as const,
      interactiveProtocolOptimalityEstablished: false as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
