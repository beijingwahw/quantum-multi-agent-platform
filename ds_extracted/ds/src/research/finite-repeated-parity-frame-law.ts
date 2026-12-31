import { createHash } from 'node:crypto';
import type { FiniteBinaryFrameLaw } from './finite-selective-binary-frame-decoder.js';

/** Appendix B.1 of arXiv:2612.08578: two independent data flips followed by
 * three independently corrupted parity measurements. Alice owns the first
 * two outcomes, Bob the third; Bob's data error is the hidden frame bit.
 * This exactly enumerates the finite classical law, not a hardware channel. */
export function compileFiniteRepeatedParityFrameLaw() {
  const senderRecords = ['00', '01', '10', '11'],
    receiverRecords = ['0', '1'],
    mass = new Map<string, bigint>(),
    denominator = 400n * 12n * 8n ** 3n;
  for (let mask = 0; mask < 32; mask++) {
    const a = mask & 1,
      b = (mask >> 1) & 1,
      parity = a ^ b,
      noise = [(mask >> 2) & 1, (mask >> 3) & 1, (mask >> 4) & 1],
      read = noise.map((e) => parity ^ e);
    const sender = String(read[0]!) + String(read[1]!),
      receiver = String(read[2]!),
      key = JSON.stringify([sender, receiver, b]),
      weight =
        (a === 1 ? 1n : 399n) *
        (b === 1 ? 1n : 11n) *
        noise.reduce((p, e) => p * (e === 1 ? 1n : 7n), 1n);
    mass.set(key, (mass.get(key) ?? 0n) + weight);
  }
  const atoms: Array<FiniteBinaryFrameLaw['atoms'][number]> = [];
  for (const sender of senderRecords)
    for (const receiver of receiverRecords)
      for (const hiddenBit of [0, 1] as const)
        atoms.push({
          sender,
          receiver,
          hiddenBit,
          numerator: (mass.get(JSON.stringify([sender, receiver, hiddenBit])) ?? 0n).toString(),
        });
  if (atoms.reduce((s, a) => s + BigInt(a.numerator), 0n) !== denominator)
    throw new Error('Repeated parity frame mass is not normalized');
  const law: FiniteBinaryFrameLaw = {
    senderRecords,
    receiverRecords,
    denominator: denominator.toString(),
    atoms,
    maxIntegerBits: 128,
  };
  return {
    status: 'certified-finite-repeated-parity-frame-law' as const,
    certificate: {
      law,
      latentConfigurations: 32,
      modelDigest: createHash('sha256').update(JSON.stringify(law)).digest('hex'),
      actualHardwareModelEstablished: false as const,
    },
  };
}
