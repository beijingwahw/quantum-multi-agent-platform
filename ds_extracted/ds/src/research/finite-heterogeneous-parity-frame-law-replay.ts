import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type { FiniteBinaryFrameLaw } from './finite-selective-binary-frame-decoder.js';
import type {
  compileFiniteHeterogeneousParityFrameLaw,
  FiniteHeterogeneousParityFrameLawRequest,
} from './finite-heterogeneous-parity-frame-law.js';
export type FiniteHeterogeneousParityFrameLawReport = ReturnType<
  typeof compileFiniteHeterogeneousParityFrameLaw
>;

/** Independent exhaustive latent fault-pattern replay. The producer factors
 * observation-conditioned masses; here each configuration is pushed forward
 * to its measured record. Exact per-cell comparisons prevent digest-only trust. */
export function verifyFiniteHeterogeneousParityFrameLaw(
  input: FiniteHeterogeneousParityFrameLawRequest,
  claimed: FiniteHeterogeneousParityFrameLawReport,
  maxFaultPatterns: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.parityReadFlips.length,
    a = r.aliceReadCount,
    b = n - a,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(a, 1, 6) ||
    !safe(b, 1, 6) ||
    !safe(r.maxIntegerBits, 1, 4096) ||
    !safe(r.maxWordEvaluations, 1, 4096) ||
    !safe(maxFaultPatterns, 1, 16384)
  )
    throw new RangeError('Invalid heterogeneous parity replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (2 ** n > r.maxWordEvaluations || 2 ** (n + 2) > maxFaultPatterns)
    return { status: 'heterogeneous-parity-replay-budget-exhausted' as const, certificate: null };
  const v = [r.aliceDataFlip, r.bobDataFlip, ...r.parityReadFlips].map((q) =>
      parseExactProbabilityFraction(q.numerator, q.denominator, r.maxIntegerBits),
    ),
    D = v.reduce((d, x) => d * x.q, 1n);
  if (D.toString(2).length > r.maxIntegerBits)
    return { status: 'heterogeneous-parity-integer-budget-exhausted' as const, certificate: null };
  const bucket = Array<bigint>(2 ** (n + 1)).fill(0n);
  for (let mask = 0; mask < 2 ** (n + 2); mask++) {
    const alice = mask & 1,
      bob = (mask >> 1) & 1,
      parity = alice ^ bob;
    let m = 1n,
      word = 0;
    for (let i = 0; i < n + 2; i++) {
      const flip = (mask >> i) & 1,
        q = v[i]!;
      m *= flip === 1 ? q.p : q.q - q.p;
      if (i >= 2) word = 2 * word + (flip ^ parity);
    }
    const j = word * 2 + bob;
    bucket[j] = bucket[j]! + m;
  }
  const words = (k: number) =>
      Array.from({ length: 2 ** k }, (_, i) => i.toString(2).padStart(k, '0')),
    senderRecords = words(a),
    receiverRecords = words(b),
    atoms: Array<FiniteBinaryFrameLaw['atoms'][number]> = [];
  let j = 0;
  for (const sender of senderRecords)
    for (const receiver of receiverRecords)
      for (const hiddenBit of [0, 1] as const)
        atoms.push({ sender, receiver, hiddenBit, numerator: bucket[j++]!.toString() });
  const law: FiniteBinaryFrameLaw = {
      senderRecords,
      receiverRecords,
      denominator: D.toString(),
      atoms,
      maxIntegerBits: r.maxIntegerBits,
    },
    digest = createHash('sha256')
      .update(JSON.stringify([r, law]))
      .digest('hex'),
    c = p.certificate;
  if (
    bucket.reduce((s, x) => s + x, 0n) !== D ||
    JSON.stringify(c.law) !== JSON.stringify(law) ||
    c.modelDigest !== digest ||
    c.wordEvaluations !== 2 ** n ||
    JSON.stringify([c.independentNoiseModel, c.actualHardwareModelEstablished]) !==
      JSON.stringify([true, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-finite-heterogeneous-parity-frame-law' as const,
    certificate: { modelDigest: digest, latentFaultPatterns: 2 ** (n + 2), law },
  };
}
