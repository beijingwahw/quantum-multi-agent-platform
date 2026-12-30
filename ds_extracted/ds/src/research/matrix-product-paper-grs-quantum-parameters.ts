import { createBinaryExtensionField } from './binary-extension-field.js';
import { certifyBinaryGrsMatrixProductQuantumBound } from './binary-grs-matrix-product-quantum-bound.js';
/** Reconstruct arXiv:2612.47182 Eq. (5.1), (5.2), or (5.3) in GF(16)
 * and use GRS support/affine-syndrome criterion instead of exponential
 * ambient codeword enumeration. */
export function certifyMatrixProductPaperGrsQuantumParameters(
  example: 'G1' | 'G2' | 'G3',
  maxMinimumSupports: number,
) {
  const field = { degree: 4, modulus: 0b10011 },
    F = createBinaryExtensionField(field),
    u = 2;
  if (!['G1', 'G2', 'G3'].includes(example)) throw new RangeError('Unknown published GRS example');
  let points: number[], v1: number[], v2: number[], k1: number, k2: number;
  if (example === 'G1') {
    points = [0, 1, 2, 3, 4, 5, 13, 10].map((i) => F.power(u, i));
    v1 = Array<number>(8).fill(1);
    v2 = [0, 2, 0, 14, 6, 6, 14, 2].map((i) => F.power(u, i));
    k1 = 6;
    k2 = 4;
  } else if (example === 'G2') {
    points = Array.from({ length: 13 }, (_, i) => F.power(u, i));
    v1 = [1, 2, 2, 1, ...Array<number>(9).fill(0)].map((i) => F.power(u, i));
    v2 = [11, 6, 12, 4, 0, 0, 5, 1, 2, 11, 9, 4, 6].map((i) => F.power(u, i));
    k1 = 9;
    k2 = 6;
  } else {
    points = [...Array.from({ length: 15 }, (_, i) => F.power(u, i)), 0];
    v1 = Array<number>(16).fill(1);
    v2 = Array<number>(16).fill(1);
    k1 = 12;
    k2 = 8;
  }
  const request = {
      field,
      first: { evaluationPoints: points, multipliers: v1, dimension: k1 },
      second: { evaluationPoints: points.map(F.conjugate), multipliers: v2, dimension: k2 },
      definingMatrix: [
        [1, F.power(u, 3)],
        [1, F.power(u, 6)],
      ],
      maxMinimumSupports,
    },
    proof = certifyBinaryGrsMatrixProductQuantumBound(request);
  return {
    source: 'arXiv:2612.47182v1 Appendix',
    example,
    request,
    proof,
    claimedCurrentDatabaseRecordEstablished: false as const,
  };
}
