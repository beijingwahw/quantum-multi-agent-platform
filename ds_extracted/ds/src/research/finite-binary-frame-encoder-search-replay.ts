import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction, type ExactProbability } from './exact-probability.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import type {
  searchFiniteBinaryFrameEncoders,
  FiniteBinaryFrameEncoderSearchRequest,
} from './finite-binary-frame-encoder-search.js';
export type FiniteBinaryFrameEncoderSearchReport = ReturnType<
  typeof searchFiniteBinaryFrameEncoders
>;
/** Independently enumerate set partitions by choosing the complete block
 * containing the lowest remaining sender index, instead of restricted-growth
 * assignment recursion. Compare every exact risk and canonical tie selection. */
export function verifyFiniteBinaryFrameEncoderSearch(
  input: FiniteBinaryFrameEncoderSearchRequest,
  claimed: FiniteBinaryFrameEncoderSearchReport,
  maxSubsetBranches: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-subset-block-partition-enumeration-and-selective-risk-menu-replay' as const,
    n = r.law.senderRecords.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(n, 1, 12) ||
    !safe(r.bitBudget, 0, 4) ||
    !safe(r.maxEncoderEvaluations, 1, 4096) ||
    !safe(r.maxTotalPosteriorWork, 1, 2_000_000) ||
    !safe(maxSubsetBranches, 1, 2_000_000)
  )
    throw new RangeError('Invalid encoder search replay bounds');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    K = Math.min(n, 2 ** r.bitBudget),
    byKey = new Map<string, (typeof c.rows)[number]>();
  const lex = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return 0;
  };
  for (const [i, row] of c.rows.entries()) {
    const key = row.messages.join(',');
    if (
      row.messages.length !== n ||
      byKey.has(key) ||
      row.messages.some((x) => !safe(x, 0, K - 1)) ||
      (i > 0 && lex(c.rows[i - 1]!.messages, row.messages) >= 0)
    )
      return mismatch('invalid canonical partition row ordering');
    byKey.set(key, row);
  }
  if (
    c.rows.length > r.maxEncoderEvaluations ||
    c.rows.length * Math.max(1, r.law.atoms.length) > r.maxTotalPosteriorWork
  )
    return mismatch('encoder population violates declared reservation');
  const messages = Array<number>(n).fill(-1),
    state: {
      branches: number;
      seen: number;
      bad: boolean;
      exhausted: boolean;
      bestRisk: ExactProbability | null;
      bestMessages: number[] | null;
      best: ReturnType<typeof evaluateFiniteSelectiveBinaryFrameDecoder> | null;
    } = {
      branches: 0,
      seen: 0,
      bad: false,
      exhausted: false,
      bestRisk: null,
      bestMessages: null,
      best: null,
    };
  function partition(remaining: number, k: number) {
    if (state.bad || state.exhausted) return;
    if (remaining === 0) {
      state.seen++;
      if (state.seen > r.maxEncoderEvaluations) {
        state.exhausted = true;
        return;
      }
      const row = byKey.get(messages.join(',')),
        req = {
          law: r.law,
          bitBudget: r.bitBudget,
          coverage: r.coverage,
          encoder: r.law.senderRecords.map((sender, i) => ({ sender, message: messages[i]! })),
        },
        x = evaluateFiniteSelectiveBinaryFrameDecoder(req);
      if (
        verifyFiniteSelectiveBinaryFrameDecoder(req, x).certificate === null ||
        row?.modelDigest !== x.certificate.modelDigest ||
        JSON.stringify(row.risk) !== JSON.stringify(x.certificate.selectiveRisk)
      ) {
        state.bad = true;
        return;
      }
      const e = parseExactProbabilityFraction(
          row.risk.numerator,
          row.risk.denominator,
          r.law.maxIntegerBits,
        ),
        old = state.bestRisk;
      if (
        old === null ||
        e.p * old.q < old.p * e.q ||
        (e.p * old.q === old.p * e.q &&
          state.bestMessages !== null &&
          lex(messages, state.bestMessages) < 0)
      ) {
        state.bestRisk = e;
        state.bestMessages = [...messages];
        state.best = x;
      }
      return;
    }
    if (k === K) return;
    const pivot = remaining & -remaining,
      rest = remaining ^ pivot;
    for (let sub = rest; ; sub = (sub - 1) & rest) {
      if (state.branches === maxSubsetBranches) {
        state.exhausted = true;
        return;
      }
      state.branches++;
      const block = pivot | sub;
      if (k !== K - 1 || block === remaining) {
        for (let mask = block; mask; mask &= mask - 1) messages[31 - Math.clz32(mask & -mask)] = k;
        partition(remaining ^ block, k + 1);
      }
      if (sub === 0 || Array.of<boolean>(state.bad, state.exhausted).includes(true)) break;
    }
  }
  partition(2 ** n - 1, 0);
  if (state.exhausted)
    return { status: 'subset-branch-replay-budget-exhausted' as const, scope, certificate: null };
  if (
    state.bad ||
    state.seen !== c.rows.length ||
    state.best === null ||
    state.bestMessages === null ||
    c.completePartitions !== state.seen ||
    c.reservedPosteriorWork !== String(state.seen * Math.max(1, r.law.atoms.length)) ||
    JSON.stringify(c.selectedMessages) !== JSON.stringify(state.bestMessages) ||
    JSON.stringify(c.selectedRisk) !== JSON.stringify(state.best.certificate.selectiveRisk) ||
    JSON.stringify(c.selected) !== JSON.stringify(state.best) ||
    JSON.stringify([
      c.optimalOverDeterministicOneWayEncoders,
      c.randomizedEncoderMixtureOptimalityEstablished,
      c.interactiveProtocolOptimalityEstablished,
      c.asymptoticRateExponentEstablished,
    ]) !== JSON.stringify([true, false, false, false])
  )
    return mismatch('complete partition population or exact minimum differs');
  const digest = createHash('sha256')
    .update(JSON.stringify([r.law, r.bitBudget, r.coverage, c.rows]))
    .digest('hex');
  if (c.modelDigest !== digest) return mismatch('partition menu digest differs');
  return {
    status: 'verified-complete-deterministic-one-way-encoder-minimum' as const,
    scope,
    certificate: {
      modelDigest: digest,
      partitions: state.seen,
      subsetBranches: state.branches,
      selectedRisk: c.selectedRisk,
      randomizedEncoderMixtureOptimalityEstablished: false as const,
    },
  };
}
