import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import type {
  certifyFiniteBinaryFrameOneBitSupportingLine,
  FiniteBinaryFrameOneBitSupportingLineRequest,
} from './finite-binary-frame-one-bit-supporting-line.js';
export type FiniteBinaryFrameOneBitSupportingLineReport = ReturnType<
  typeof certifyFiniteBinaryFrameOneBitSupportingLine
>;
/** Independent complete one-bit converse replay via per-receiver binary
 * subset sum dynamic programming, rather than Gray-code updates. Recompute
 * the global dual minimum and prove any attaining fixed decoder. */
export function verifyFiniteBinaryFrameOneBitSupportingLine(
  input: FiniteBinaryFrameOneBitSupportingLineRequest,
  claimed: FiniteBinaryFrameOneBitSupportingLineReport,
  maxReplayCellEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-subset-sum-DP-complete-one-bit-public-mixture-converse-replay' as const,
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
    !safe(r.maxAttainmentChecks, 1, 4096) ||
    !safe(maxReplayCellEvaluations, 1, 10_000_000)
  )
    throw new RangeError('Invalid one-bit converse replay request');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    masks = 2 ** (n - 1),
    work = masks * 2 * m;
  if (masks > r.maxMasks || work > r.maxCellEvaluations || work > maxReplayCellEvaluations)
    return { status: 'converse-replay-budget-exhausted' as const, scope, certificate: null };
  const slope = parseExactProbabilityFraction(r.slope.numerator, r.slope.denominator, bits),
    alpha = parseExactProbabilityFraction(r.coverage.numerator, r.coverage.denominator, bits);
  if (alpha.p === 0n || 2n * slope.p > slope.q) throw new RangeError('Invalid slope or coverage');
  const integer = (s: string) => {
      if (
        typeof s !== 'string' ||
        s.length > Math.ceil(bits / 3) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(s)
      )
        throw new RangeError('Invalid law mass');
      const z = BigInt(s);
      if (z.toString(2).length > bits) throw new RangeError('Mass exceeds bit budget');
      return z;
    },
    D = integer(l.denominator),
    S = new Map(l.senderRecords.map((x, i) => [x, i])),
    R = new Map(l.receiverRecords.map((x, i) => [x, i])),
    mass = Array.from({ length: n }, () => Array.from({ length: m }, () => [0n, 0n])),
    seen = new Set<string>();
  let total = 0n;
  for (const x of l.atoms) {
    const i = S.get(x.sender),
      j = R.get(x.receiver);
    if (i === undefined || j === undefined || ![0, 1].includes(x.hiddenBit))
      throw new RangeError('Invalid law atom');
    const k = `${i},${j},${x.hiddenBit}`;
    if (seen.has(k)) throw new RangeError('Duplicate atom');
    seen.add(k);
    const z = integer(x.numerator);
    mass[i]![j]![x.hiddenBit] = z;
    total += z;
  }
  if (D === 0n || total !== D) throw new RangeError('Law not normalized');
  const duals = Array<bigint>(masks).fill(0n),
    term = (x: bigint, y: bigint) => {
      const v = (x < y ? x : y) * slope.q - (x + y) * slope.p;
      return v < 0n ? v : 0n;
    };
  for (let j = 0; j < m; j++) {
    const total0 = mass.reduce((z, row) => z + row[j]![0]!, 0n),
      total1 = mass.reduce((z, row) => z + row[j]![1]!, 0n),
      a = Array<bigint>(masks).fill(0n),
      b = Array<bigint>(masks).fill(0n);
    for (let mask = 0; mask < masks; mask++) {
      if (mask > 0) {
        const bit = mask & -mask,
          k = 31 - Math.clz32(bit) + 1,
          previous = mask ^ bit;
        a[mask] = a[previous]! + mass[k]![j]![0]!;
        b[mask] = b[previous]! + mass[k]![j]![1]!;
      }
      duals[mask] =
        duals[mask]! + term(a[mask]!, b[mask]!) + term(total0 - a[mask]!, total1 - b[mask]!);
    }
  }
  const min = duals.reduce((z, x) => (x < z ? x : z), 0n),
    ties = duals.filter((x) => x === min).length,
    num = min * alpha.q + slope.p * alpha.p * D,
    den = D * slope.q * alpha.p,
    lower = exactProbability(num < 0n ? 0n : num, den, bits),
    digest = createHash('sha256')
      .update(JSON.stringify([r.law, r.coverage, r.slope, masks, min.toString()]))
      .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.masksEnumerated !== masks ||
    c.posteriorCellEvaluations !== work ||
    c.minimumDualNumerator !== min.toString() ||
    c.minimumDualDenominator !== (D * slope.q).toString() ||
    c.minimizingMaskCount !== ties ||
    c.attainmentChecksAvailable !== Math.min(ties, r.maxAttainmentChecks) ||
    JSON.stringify(c.riskLowerBound) !== JSON.stringify(serializeExactProbability(lower)) ||
    JSON.stringify([
      c.publicCoinMixturesBounded,
      c.interactiveProtocolsBounded,
      c.asymptoticRateExponentEstablished,
    ]) !== JSON.stringify([true, false, false])
  )
    return mismatch('one-bit dual minimum or scope differs');
  if (c.attainingMask !== null) {
    const mask = c.attainingMask;
    if (
      !safe(mask, 0, 2 ** n - 1) ||
      (mask & 1) !== 0 ||
      duals[mask >> 1] !== min ||
      c.attainingDecoder === null ||
      p.status !== 'certified-exact-one-bit-public-mixture-optimum'
    )
      return mismatch('attaining encoder is not a minimizing mask');
    const req = {
      law: l,
      coverage: r.coverage,
      bitBudget: 1,
      encoder: l.senderRecords.map((sender, i) => ({ sender, message: (mask >> i) & 1 })),
    };
    if (
      verifyFiniteSelectiveBinaryFrameDecoder(req, c.attainingDecoder).certificate === null ||
      JSON.stringify(c.attainingDecoder.certificate.selectiveRisk) !==
        JSON.stringify(serializeExactProbability(lower))
    )
      return mismatch('attaining decoder does not meet exact public-mixture lower bound');
  } else if (
    c.attainingDecoder !== null ||
    p.status !== 'certified-one-bit-public-mixture-risk-lower-bound'
  )
    return mismatch('invalid attaining decoder state');
  return {
    status: 'verified-complete-one-bit-public-mixture-converse' as const,
    scope,
    certificate: {
      modelDigest: digest,
      masks,
      membershipCellEvaluations: work,
      riskLowerBound: serializeExactProbability(lower),
      attainmentVerified: c.attainingMask !== null,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
