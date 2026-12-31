import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface FiniteBinaryFrameLaw {
  readonly senderRecords: readonly string[];
  readonly receiverRecords: readonly string[];
  readonly denominator: string;
  readonly atoms: ReadonlyArray<{
    readonly sender: string;
    readonly receiver: string;
    readonly hiddenBit: 0 | 1;
    readonly numerator: string;
  }>;
  readonly maxIntegerBits: number;
}
export interface FiniteSelectiveBinaryFrameDecoderRequest {
  readonly law: FiniteBinaryFrameLaw;
  readonly encoder: ReadonlyArray<{ readonly sender: string; readonly message: number }>;
  readonly bitBudget: number;
  readonly coverage: { readonly numerator: string; readonly denominator: string };
}
/** Exact finite selective Bayes decoder for a declared one-way deterministic
 * encoder. Inspired by arXiv:2612.08578 Sec. II.1: aggregate the joint law,
 * choose MAP decisions, accept in increasing posterior error order and use
 * an exact independent coin at the last coverage boundary. */
export function evaluateFiniteSelectiveBinaryFrameDecoder(
  input: FiniteSelectiveBinaryFrameDecoderRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-finite-one-way-fixed-encoder-selective-bayes-risk-not-asymptotic-area-law' as const,
    l = r.law,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(l.senderRecords.length, 1, 64) ||
    !safe(l.receiverRecords.length, 1, 64) ||
    !safe(l.maxIntegerBits, 1, 65536) ||
    !safe(l.atoms.length, 1, 8192) ||
    !safe(r.bitBudget, 0, 6) ||
    r.encoder.length !== l.senderRecords.length ||
    new Set(l.senderRecords).size !== l.senderRecords.length ||
    new Set(l.receiverRecords).size !== l.receiverRecords.length ||
    [...l.senderRecords, ...l.receiverRecords].some((x) => !label(x))
  )
    throw new RangeError('Invalid bounded binary frame law or encoder');
  const integer = (s: string) => {
      if (
        typeof s !== 'string' ||
        s.length > Math.ceil(l.maxIntegerBits / 3) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(s)
      )
        throw new RangeError('Invalid binary frame integer mass');
      const n = BigInt(s);
      if (n.toString(2).length > l.maxIntegerBits)
        throw new RangeError('Binary frame integer mass budget exceeded');
      return n;
    },
    D = integer(l.denominator);
  if (D === 0n) throw new RangeError('Zero joint frame law denominator');
  const alpha = parseExactProbabilityFraction(
    r.coverage.numerator,
    r.coverage.denominator,
    l.maxIntegerBits,
  );
  if (alpha.p === 0n) throw new RangeError('Selective coverage must be positive');
  const S = new Set(l.senderRecords),
    R = new Set(l.receiverRecords),
    encoder = new Map<string, number>();
  for (const x of r.encoder) {
    if (!S.has(x.sender) || encoder.has(x.sender) || !safe(x.message, 0, 2 ** r.bitBudget - 1))
      throw new RangeError('Invalid or incomplete fixed encoder');
    encoder.set(x.sender, x.message);
  }
  const groups = new Map<string, { message: number; receiver: string; m0: bigint; m1: bigint }>(),
    seen = new Set<string>();
  let total = 0n;
  for (const x of l.atoms) {
    if (!S.has(x.sender) || !R.has(x.receiver) || ![0, 1].includes(x.hiddenBit))
      throw new RangeError('Unknown binary frame atom');
    const id = JSON.stringify([x.sender, x.receiver, x.hiddenBit]);
    if (seen.has(id)) throw new RangeError('Duplicate binary frame atom');
    seen.add(id);
    const n = integer(x.numerator);
    total += n;
    if (n === 0n) continue;
    const message = encoder.get(x.sender)!,
      key = JSON.stringify([message, x.receiver]),
      g = groups.get(key) ?? { message, receiver: x.receiver, m0: 0n, m1: 0n };
    if (x.hiddenBit === 0) g.m0 += n;
    else g.m1 += n;
    groups.set(key, g);
  }
  if (total !== D) throw new RangeError('Binary frame law mass is not normalized');
  const sorted = [...groups.values()]
    .map((g) => ({
      ...g,
      total: g.m0 + g.m1,
      wrong: g.m0 < g.m1 ? g.m0 : g.m1,
      decision: g.m0 >= g.m1 ? (0 as const) : (1 as const),
    }))
    .sort((a, b) => {
      const z = a.wrong * b.total - b.wrong * a.total;
      return z < 0n
        ? -1
        : z > 0n
          ? 1
          : a.message - b.message ||
            l.receiverRecords.indexOf(a.receiver) - l.receiverRecords.indexOf(b.receiver);
    });
  let remaining = D * alpha.p,
    fullWrong = 0n,
    partialWrong: ExactProbability = exactProbability(0n, 1n, l.maxIntegerBits);
  const rows = sorted.map((g) => {
    const mass = g.total * alpha.q,
      take = remaining < mass ? remaining : mass;
    remaining -= take;
    if (take === mass) fullWrong += g.wrong;
    else if (take > 0n) partialWrong = exactProbability(g.wrong * take, D * mass, l.maxIntegerBits);
    return {
      message: g.message,
      receiver: g.receiver,
      zeroMass: g.m0.toString(),
      oneMass: g.m1.toString(),
      decision: g.decision,
      posteriorError: serializeExactProbability(
        exactProbability(g.wrong, g.total, l.maxIntegerBits),
      ),
      acceptance: serializeExactProbability(exactProbability(take, mass, l.maxIntegerBits)),
    };
  });
  if (remaining !== 0n) throw new Error('Selective coverage accounting failed');
  const error = exactProbability(
      fullWrong * partialWrong.q + partialWrong.p * D,
      D * partialWrong.q,
      l.maxIntegerBits,
    ),
    risk = exactProbability(error.p * alpha.q, error.q * alpha.p, l.maxIntegerBits),
    advantage = exactProbability(
      alpha.p * error.q - 2n * error.p * alpha.q,
      alpha.q * error.q,
      l.maxIntegerBits,
    );
  return {
    status: 'evaluated-exact-fixed-encoder-selective-risk' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            l.senderRecords,
            l.receiverRecords,
            l.denominator,
            l.atoms,
            r.encoder,
            r.bitBudget,
            r.coverage,
          ]),
        )
        .digest('hex'),
      bitBudget: r.bitBudget,
      usedMessages: new Set(encoder.values()).size,
      coverage: serializeExactProbability(alpha),
      wrongAcceptedMass: serializeExactProbability(error),
      selectiveRisk: serializeExactProbability(risk),
      signedAdvantage: serializeExactProbability(advantage),
      rows,
      optimalForDeclaredFixedEncoder: true as const,
      optimalOverEncoderFamilyEstablished: false as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
