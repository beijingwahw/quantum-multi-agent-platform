import { createBinaryExtensionField } from './binary-extension-field.js';
import { verifyBinaryExtensionHermitianSupportCode } from './binary-extension-hermitian-support-code-replay.js';
import type { certifyMatrixProductPaperG1QuantumCode } from './matrix-product-paper-g1-quantum-code.js';
export type MatrixProductPaperG1QuantumCodeReport = ReturnType<
  typeof certifyMatrixProductPaperG1QuantumCode
>;
/** Independent Eq. (5.1) reconstruction using successive Vandermonde
 * column powers, followed by shortened-code dimension distance proof. */
export function verifyMatrixProductPaperG1QuantumCode(
  claimed: MatrixProductPaperG1QuantumCodeReport,
  maxSupportTests: number,
  maxReplaySupportTests: number,
) {
  const p = structuredClone(claimed),
    F = createBinaryExtensionField(p.field),
    q = F.size;
  if (p.field.degree !== 4 || q !== 16 || !F.primitive(2))
    throw new RangeError('Invalid published GF(16) primitive field');
  const powers = Array<number>(15).fill(1);
  for (let i = 1; i < 15; i++) powers[i] = F.multiply(powers[i - 1]!, 2);
  const points = [0, 1, 2, 3, 4, 5, 13, 10].map((i) => powers[i]!),
    multipliers = [0, 2, 0, 14, 6, 6, 14, 2].map((i) => powers[i]!),
    generator = Array.from({ length: 10 }, () => Array<number>(16).fill(0));
  for (let j = 0; j < 8; j++) {
    let v = 1;
    for (let i = 0; i < 6; i++) {
      generator[i]![j] = v;
      generator[i]![8 + j] = F.multiply(v, powers[3]!);
      v = F.multiply(v, points[j]!);
    }
    const a = F.conjugate(points[j]!);
    v = multipliers[j]!;
    for (let i = 6; i < 10; i++) {
      generator[i]![j] = v;
      generator[i]![8 + j] = F.multiply(v, powers[6]!);
      v = F.multiply(v, a);
    }
  }
  if (
    JSON.stringify([
      p.source,
      p.evaluationPoints,
      p.columnMultipliers,
      p.generator,
      p.claimedRecordIndependentlyEstablished,
    ]) !==
    JSON.stringify(['arXiv:2612.47182v1 Appendix Eq. (5.1)', points, multipliers, generator, false])
  )
    return { status: 'paper-G1-reconstruction-mismatch' as const, certificate: null };
  const replay = verifyBinaryExtensionHermitianSupportCode(
    { field: p.field, generator, maxSupportTests },
    p.proof,
    maxReplaySupportTests,
  );
  if (!replay.certificate)
    return { status: 'paper-G1-distance-replay-withheld' as const, certificate: null };
  return {
    status: 'verified-published-matrix-product-G1-quantum-code' as const,
    certificate: {
      quantumAlphabet: 4,
      length: 16,
      quantumDimension: replay.certificate.quantumDimension,
      exactClassicalDistance: replay.certificate.exactClassicalDistance,
      exactQuantumDistance: replay.certificate.exactQuantumDistance,
      pureToQuantumDistance: replay.certificate.pureToQuantumDistance,
      supportTests: replay.certificate.supportTests,
      claimedRecordIndependentlyEstablished: false as const,
    },
  };
}
