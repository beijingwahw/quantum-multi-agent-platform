import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type { FiniteBinaryFrameLaw } from './finite-selective-binary-frame-decoder.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteHeterogeneousParityFrameLawRequest {
  readonly aliceDataFlip: Fraction;
  readonly bobDataFlip: Fraction;
  /** First entries belong to Alice and the remaining entries to Bob. */
  readonly parityReadFlips: readonly Fraction[];
  readonly aliceReadCount: number;
  readonly maxIntegerBits: number;
  readonly maxWordEvaluations: number;
}
/** Finite repeated parity observation model with heterogeneous independent
 * noise and a declared one-way split. Factor over each measured word
 * conditional on the hidden parity. No latent fault enumeration is needed. */
export function compileFiniteHeterogeneousParityFrameLaw(
  input: FiniteHeterogeneousParityFrameLawRequest,
) {
  const r = structuredClone(input),
    n = r.parityReadFlips.length,
    a = r.aliceReadCount,
    b = n - a,
    validInt = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !validInt(a, 1, 6) ||
    !validInt(b, 1, 6) ||
    !validInt(r.maxIntegerBits, 1, 4096) ||
    !validInt(r.maxWordEvaluations, 1, 4096)
  )
    throw new RangeError('Invalid bounded heterogeneous parity model');
  if (2 ** n > r.maxWordEvaluations)
    return { status: 'heterogeneous-parity-word-budget-exhausted' as const, certificate: null };
  const p = (x: Fraction) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, r.maxIntegerBits),
    pa = p(r.aliceDataFlip),
    pb = p(r.bobDataFlip),
    pr = r.parityReadFlips.map(p),
    D = pa.q * pb.q * pr.reduce((d, x) => d * x.q, 1n);
  if (D.toString(2).length > r.maxIntegerBits)
    return { status: 'heterogeneous-parity-integer-budget-exhausted' as const, certificate: null };
  const words = (m: number) =>
      Array.from({ length: 2 ** m }, (_, i) => i.toString(2).padStart(m, '0')),
    senderRecords = words(a),
    receiverRecords = words(b),
    atoms: Array<FiniteBinaryFrameLaw['atoms'][number]> = [];
  for (const sender of senderRecords)
    for (const receiver of receiverRecords) {
      const word = sender + receiver;
      let even = 1n,
        odd = 1n;
      for (let i = 0; i < n; i++) {
        const prob = pr[i]!;
        if (word[i] === '0') {
          even *= prob.q - prob.p;
          odd *= prob.p;
        } else {
          even *= prob.p;
          odd *= prob.q - prob.p;
        }
      }
      atoms.push(
        {
          sender,
          receiver,
          hiddenBit: 0,
          numerator: ((pb.q - pb.p) * ((pa.q - pa.p) * even + pa.p * odd)).toString(),
        },
        {
          sender,
          receiver,
          hiddenBit: 1,
          numerator: (pb.p * ((pa.q - pa.p) * odd + pa.p * even)).toString(),
        },
      );
    }
  if (atoms.reduce((s, x) => s + BigInt(x.numerator), 0n) !== D)
    throw new Error('Parity law mass mismatch');
  const law: FiniteBinaryFrameLaw = {
    senderRecords,
    receiverRecords,
    denominator: D.toString(),
    atoms,
    maxIntegerBits: r.maxIntegerBits,
  };
  return {
    status: 'certified-finite-heterogeneous-parity-frame-law' as const,
    certificate: {
      law,
      wordEvaluations: 2 ** n,
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, law]))
        .digest('hex'),
      independentNoiseModel: true as const,
      actualHardwareModelEstablished: false as const,
    },
  };
}
