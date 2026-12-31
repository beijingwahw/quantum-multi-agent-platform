import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import {
  evaluateFiniteSelectiveBinaryFrameDecoder,
  type FiniteBinaryFrameLaw,
} from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
export interface FiniteBinaryFrameOneBitSupportingLineRequest {
  readonly law: FiniteBinaryFrameLaw;
  readonly coverage: { readonly numerator: string; readonly denominator: string };
  readonly slope: { readonly numerator: string; readonly denominator: string };
  readonly maxMasks: number;
  readonly maxCellEvaluations: number;
  readonly maxAttainmentChecks: number;
}
/** Complete binary encoder dual certificate via Gray enumeration. For each
 * sender bipartition, min over every receiver accept/reject/MAP action of
 * e-s*c is the sum of negative cell contributions. Complement symmetry
 * fixes sender row zero to message zero. A universal supporting line also
 * bounds public mixtures. */
export function certifyFiniteBinaryFrameOneBitSupportingLine(
  input: FiniteBinaryFrameOneBitSupportingLineRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-finite-one-bit-encoder-supporting-line-public-mixture-risk-converse' as const,
    l = r.law,
    n = l.senderRecords.length,
    m = l.receiverRecords.length,
    bits = l.maxIntegerBits,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(n, 1, 20) ||
    !safe(m, 1, 64) ||
    new Set(l.senderRecords).size !== n ||
    new Set(l.receiverRecords).size !== m ||
    [...l.senderRecords, ...l.receiverRecords].some((x) => typeof x !== 'string' || !x.trim()) ||
    !safe(l.atoms.length, 1, 8192) ||
    !safe(bits, 1, 65536) ||
    !safe(r.maxMasks, 1, 524288) ||
    !safe(r.maxCellEvaluations, 1, 10_000_000) ||
    !safe(r.maxAttainmentChecks, 1, 4096)
  )
    throw new RangeError('Invalid one-bit supporting-line request');
  const slope = parseExactProbabilityFraction(r.slope.numerator, r.slope.denominator, bits),
    alpha = parseExactProbabilityFraction(r.coverage.numerator, r.coverage.denominator, bits);
  if (alpha.p === 0n || 2n * slope.p > slope.q)
    throw new RangeError('Positive coverage and slope <=1/2 required');
  const masks = 2 ** (n - 1),
    work = masks * 2 * m;
  if (masks > r.maxMasks || work > r.maxCellEvaluations)
    return {
      status: 'one-bit-supporting-line-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const integer = (s: string) => {
      if (
        typeof s !== 'string' ||
        s.length > Math.ceil(bits / 3) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(s)
      )
        throw new RangeError('Invalid finite law mass');
      const z = BigInt(s);
      if (z.toString(2).length > bits) throw new RangeError('Integer mass exceeds bound');
      return z;
    },
    D = integer(l.denominator);
  if (D === 0n) throw new RangeError('Zero law denominator');
  const S = new Map(l.senderRecords.map((x, i) => [x, i])),
    R = new Map(l.receiverRecords.map((x, i) => [x, i])),
    mass = Array.from({ length: n }, () => Array.from({ length: m }, () => [0n, 0n])),
    seen = new Set<string>();
  let sum = 0n;
  for (const x of l.atoms) {
    const i = S.get(x.sender),
      j = R.get(x.receiver);
    if (i === undefined || j === undefined || ![0, 1].includes(x.hiddenBit))
      throw new RangeError('Invalid law atom');
    const key = `${i}:${j}:${x.hiddenBit}`;
    if (seen.has(key)) throw new RangeError('Duplicate law atom');
    seen.add(key);
    const v = integer(x.numerator);
    mass[i]![j]![x.hiddenBit] = v;
    sum += v;
  }
  if (sum !== D) throw new RangeError('Law not normalized');
  const groups = [
    Array.from({ length: m }, (_, j) => [
      mass.reduce((z, row) => z + row[j]![0]!, 0n),
      mass.reduce((z, row) => z + row[j]![1]!, 0n),
    ]),
    Array.from({ length: m }, () => [0n, 0n]),
  ];
  let old = 0,
    minimum: bigint | null = null,
    bestMasks: number[] = [],
    tieCount = 0;
  for (let i = 0; i < masks; i++) {
    const gray = i ^ (i >> 1);
    if (i > 0) {
      const changed = gray ^ old,
        k = 31 - Math.clz32(changed) + 1,
        to = (gray & changed) === 0 ? 0 : 1,
        from = 1 - to;
      for (let j = 0; j < m; j++)
        for (let b = 0; b < 2; b++) {
          const v = mass[k]![j]![b]!;
          groups[from]![j]![b] = groups[from]![j]![b]! - v;
          groups[to]![j]![b] = groups[to]![j]![b]! + v;
        }
    }
    old = gray;
    let dual = 0n;
    for (const group of groups)
      for (const [v0, v1] of group) {
        const total = v0! + v1!,
          wrong = v0! < v1! ? v0! : v1!,
          term = wrong * slope.q - slope.p * total;
        if (term < 0n) dual += term;
      }
    if (minimum === null || dual < minimum) {
      minimum = dual;
      bestMasks = [gray << 1];
      tieCount = 1;
    } else if (dual === minimum) {
      tieCount++;
      if (bestMasks.length < r.maxAttainmentChecks) bestMasks.push(gray << 1);
    }
  }
  if (minimum === null) throw new Error('One-bit encoder census empty');
  const lowerN = minimum * alpha.q + slope.p * alpha.p * D,
    lowerD = D * slope.q * alpha.p,
    lower = exactProbability(lowerN < 0n ? 0n : lowerN, lowerD, bits);
  let attained: ReturnType<typeof evaluateFiniteSelectiveBinaryFrameDecoder> | null = null,
    attainedMask: number | null = null;
  for (const mask of bestMasks) {
    const req = {
        law: l,
        coverage: r.coverage,
        bitBudget: 1,
        encoder: l.senderRecords.map((sender, i) => ({ sender, message: (mask >> i) & 1 })),
      },
      p = evaluateFiniteSelectiveBinaryFrameDecoder(req);
    if (verifyFiniteSelectiveBinaryFrameDecoder(req, p).certificate === null) continue;
    const v = parseExactProbabilityFraction(
      p.certificate.selectiveRisk.numerator,
      p.certificate.selectiveRisk.denominator,
      bits,
    );
    if (v.p * lower.q === lower.p * v.q) {
      attained = p;
      attainedMask = mask;
      break;
    }
  }
  return {
    status:
      attained === null
        ? ('certified-one-bit-public-mixture-risk-lower-bound' as const)
        : ('certified-exact-one-bit-public-mixture-optimum' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r.law, r.coverage, r.slope, masks, minimum.toString()]))
        .digest('hex'),
      masksEnumerated: masks,
      posteriorCellEvaluations: work,
      minimumDualNumerator: minimum.toString(),
      minimumDualDenominator: (D * slope.q).toString(),
      minimizingMaskCount: tieCount,
      attainmentChecksAvailable: bestMasks.length,
      riskLowerBound: serializeExactProbability(lower),
      attainingMask: attainedMask,
      attainingDecoder: attained,
      publicCoinMixturesBounded: true as const,
      interactiveProtocolsBounded: false as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
