import { createBinaryExtensionField } from './binary-extension-field.js';
import { certifyBinaryExtensionHermitianSupportCode } from './binary-extension-hermitian-support-code.js';
/** Reconstruct the explicit 10x16 GF(16) generator in arXiv:2612.47182
 * Appendix Eq. (5.1), with a declared primitive polynomial for u.
 * The finite support search proves the actual distances; it does not
 * trust the table's claimed distance or assert a current database record. */
export function certifyMatrixProductPaperG1QuantumCode(
  maxSupportTests: number,
  primitiveModulus = 0b10011,
) {
  const field = { degree: 4, modulus: primitiveModulus },
    F = createBinaryExtensionField(field),
    u = 2;
  if (!F.primitive(u)) throw new RangeError('Declared GF(16) polynomial does not make u primitive');
  const a = [0, 1, 2, 3, 4, 5, 13, 10].map((e) => F.power(u, e)),
    v = [0, 2, 0, 14, 6, 6, 14, 2].map((e) => F.power(u, e)),
    G11 = Array.from({ length: 6 }, (_, i) => a.map((x) => F.power(x, i))),
    G12 = Array.from({ length: 4 }, (_, i) =>
      a.map((x, j) => F.multiply(F.power(x, 4 * i), v[j]!)),
    ),
    generator = [
      ...G11.map((row) => [...row, ...row.map((x) => F.multiply(F.power(u, 3), x))]),
      ...G12.map((row) => [...row, ...row.map((x) => F.multiply(F.power(u, 6), x))]),
    ],
    result = certifyBinaryExtensionHermitianSupportCode({ field, generator, maxSupportTests });
  return {
    source: 'arXiv:2612.47182v1 Appendix Eq. (5.1)',
    field,
    evaluationPoints: a,
    columnMultipliers: v,
    generator,
    proof: result,
    claimedRecordIndependentlyEstablished: false as const,
  };
}
