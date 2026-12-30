import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  addExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  evaluateFiniteSelectiveBinaryFrameDecoder,
  FiniteSelectiveBinaryFrameDecoderRequest,
} from './finite-selective-binary-frame-decoder.js';
export type FiniteSelectiveBinaryFrameDecoderReport = ReturnType<
  typeof evaluateFiniteSelectiveBinaryFrameDecoder
>;
/** Independently verify fixed-encoder selective Bayes optimality by the
 * fractional-knapsack exchange condition: no positive acceptance at a
 * strictly worse posterior while a better posterior is not fully accepted.
 * This verifies any exact optimal tie allocation, not the producer's sort. */
export function verifyFiniteSelectiveBinaryFrameDecoder(
  input: FiniteSelectiveBinaryFrameDecoderRequest,
  claimed: FiniteSelectiveBinaryFrameDecoderReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    scope =
      'independent-finite-fixed-encoder-Bayes-decision-and-exchange-optimality-replay' as const,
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
    throw new RangeError('Invalid bounded frame replay');
  const compare = (x: ExactProbability, y: ExactProbability) => x.p * y.q - y.p * x.q,
    bits = l.maxIntegerBits,
    parse = (x: { readonly numerator: string; readonly denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, bits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const integer = (s: string) => {
    if (typeof s !== 'string' || s.length > Math.ceil(bits / 3) + 1 || !/^(0|[1-9][0-9]*)$/.test(s))
      throw new RangeError('Invalid frame mass');
    const n = BigInt(s);
    if (n.toString(2).length > bits) throw new RangeError('Frame mass budget exceeded');
    return n;
  };
  const D = integer(l.denominator),
    alpha = parse(r.coverage);
  if (D === 0n || alpha.p === 0n) throw new RangeError('Invalid normalized frame/coverage');
  const senderIndex = new Map(l.senderRecords.map((x, i) => [x, i])),
    receiverIndex = new Map(l.receiverRecords.map((x, i) => [x, i])),
    enc = Array<number>(l.senderRecords.length).fill(-1);
  for (const x of r.encoder) {
    const i = senderIndex.get(x.sender);
    if (i === undefined || enc[i] !== -1 || !safe(x.message, 0, 2 ** r.bitBudget - 1))
      throw new RangeError('Invalid fixed encoder');
    enc[i] = x.message;
  }
  const table = Array.from({ length: 2 ** r.bitBudget }, () =>
      Array.from({ length: l.receiverRecords.length }, () => [0n, 0n]),
    ),
    seen = new Set<string>();
  let sum = 0n;
  for (const x of l.atoms) {
    const i = senderIndex.get(x.sender),
      j = receiverIndex.get(x.receiver);
    if (i === undefined || j === undefined || ![0, 1].includes(x.hiddenBit))
      throw new RangeError('Invalid frame atom');
    const key = `${i}:${j}:${x.hiddenBit}`;
    if (seen.has(key)) throw new RangeError('Duplicate atom');
    seen.add(key);
    const n = integer(x.numerator);
    const cell = table[enc[i]!]![j]!;
    cell[x.hiddenBit] = cell[x.hiddenBit]! + n;
    sum += n;
  }
  if (sum !== D) throw new RangeError('Joint law not normalized');
  const rowIds = new Set<string>();
  let accepted = exactProbability(0n, 1n, bits),
    wrong = accepted,
    worstAccepted: ExactProbability | null = null,
    bestRejected: ExactProbability | null = null;
  for (const row of c.rows) {
    const j = receiverIndex.get(row.receiver);
    if (j === undefined || !safe(row.message, 0, table.length - 1))
      return mismatch('unknown posterior cell');
    const key = `${row.message}:${j}`;
    if (rowIds.has(key)) return mismatch('duplicate posterior cell');
    rowIds.add(key);
    const [m0, m1] = table[row.message]![j]!,
      total = m0! + m1!,
      err = m0! < m1! ? m0! : m1!;
    if (
      total === 0n ||
      row.zeroMass !== m0!.toString() ||
      row.oneMass !== m1!.toString() ||
      ![0, 1].includes(row.decision) ||
      (row.decision === 0 && m0! < m1!) ||
      (row.decision === 1 && m1! < m0!)
    )
      return mismatch('wrong posterior mass or MAP decision');
    const prob = exactProbability(err, total, bits),
      accept = parse(row.acceptance);
    if (compare(parse(row.posteriorError), prob) !== 0n) return mismatch('posterior error differs');
    accepted = addExactProbability(
      accepted,
      exactProbability(total * accept.p, D * accept.q, bits),
      bits,
    );
    wrong = addExactProbability(wrong, exactProbability(err * accept.p, D * accept.q, bits), bits);
    if (accept.p > 0n && (worstAccepted === null || compare(prob, worstAccepted) > 0n))
      worstAccepted = prob;
    if (accept.p < accept.q && (bestRejected === null || compare(prob, bestRejected) < 0n))
      bestRejected = prob;
  }
  const populated = table.reduce((z, row) => z + row.filter((x) => x[0]! + x[1]! > 0n).length, 0);
  if (
    rowIds.size !== populated ||
    compare(accepted, alpha) !== 0n ||
    worstAccepted === null ||
    (bestRejected !== null && compare(worstAccepted, bestRejected) > 0n)
  )
    return mismatch('incomplete cells, exact coverage or posterior exchange optimality fails');
  const risk = exactProbability(wrong.p * alpha.q, wrong.q * alpha.p, bits),
    adv = exactProbability(alpha.p * wrong.q - 2n * wrong.p * alpha.q, alpha.q * wrong.q, bits),
    digest = createHash('sha256')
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
      .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.bitBudget !== r.bitBudget ||
    c.usedMessages !== new Set(enc).size ||
    JSON.stringify([
      c.coverage,
      c.wrongAcceptedMass,
      c.selectiveRisk,
      c.signedAdvantage,
      c.optimalForDeclaredFixedEncoder,
      c.optimalOverEncoderFamilyEstablished,
      c.asymptoticRateExponentEstablished,
    ]) !==
      JSON.stringify([
        serializeExactProbability(alpha),
        serializeExactProbability(wrong),
        serializeExactProbability(risk),
        serializeExactProbability(adv),
        true,
        false,
        false,
      ])
  )
    return mismatch('selective risk or scope summary differs');
  return {
    status: 'verified-fixed-encoder-selective-Bayes-risk' as const,
    scope,
    certificate: {
      modelDigest: digest,
      coverage: c.coverage,
      selectiveRisk: c.selectiveRisk,
      populatedPosteriorCells: populated,
      exchangeOptimalityVerified: true as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
