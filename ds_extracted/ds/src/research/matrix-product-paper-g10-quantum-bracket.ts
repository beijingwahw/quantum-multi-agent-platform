import {
  createBinaryExtensionField,
  type BinaryExtensionFieldRequest,
} from './binary-extension-field.js';
import { certifyBinaryExtensionHermitianDualContainment } from './binary-extension-hermitian-dual-containment.js';
import { certifyBinaryGrsMatrixProductQuantumBound } from './binary-grs-matrix-product-quantum-bound.js';
import type { BinaryGrsMatrixProductEqualityRequest } from './binary-grs-matrix-product-equality-criterion.js';
/** Construct published Eq. (5.10) over GF(64). Check all degree-six
 * primitive binary polynomial realizations of the unspecified primitive
 * element u, then obtain an actual GRS quantum distance bracket for the
 * first dual-containing realization. */
export function certifyMatrixProductPaperG10QuantumBracket(maxMinimumSupports: number) {
  const scope = 'published-G10-binary-extension-primitive-realization-and-quantum-bracket' as const;
  const realizations: Array<{
    field: BinaryExtensionFieldRequest;
    contained: boolean;
    quantumDimension: number | null;
  }> = [];
  let request: BinaryGrsMatrixProductEqualityRequest | null = null;
  for (let modulus = 65; modulus < 128; modulus += 2) {
    const field = { degree: 6, modulus };
    let F: ReturnType<typeof createBinaryExtensionField>;
    try {
      F = createBinaryExtensionField(field);
    } catch (e) {
      if (e instanceof RangeError && e.message.includes('reducible')) continue;
      throw e;
    }
    if (!F.primitive(2)) continue;
    const u = 2,
      points = [
        ...Array.from({ length: 21 }, (_, i) => F.power(u, i)),
        F.power(u, 22),
        F.power(u, 23),
      ],
      multipliers = [
        0, 33, 29, 31, 6, 3, 7, 54, 20, 49, 62, 47, 18, 9, 53, 22, 13, 17, 26, 20, 10, 38, 27,
      ].map((i) => F.power(u, i)),
      sec = points.map(F.conjugate),
      A = [
        [1, F.power(u, 7)],
        [1, F.power(u, 21)],
      ],
      first = Array.from({ length: 18 }, (_, i) => points.map((x) => F.power(x, i))),
      second = Array.from({ length: 14 }, (_, i) =>
        sec.map((x, j) => F.multiply(F.power(x, i), multipliers[j]!)),
      ),
      G = [
        ...first.map((row) => A[0]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
        ...second.map((row) => A[1]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
      ],
      dual = certifyBinaryExtensionHermitianDualContainment({ field, generator: G });
    realizations.push({
      field,
      contained: dual.certificate.hermitianDualContaining,
      quantumDimension: dual.certificate.quantumDimension,
    });
    if (request === null && dual.certificate.hermitianDualContaining)
      request = {
        field,
        first: { evaluationPoints: points, multipliers: Array<number>(23).fill(1), dimension: 18 },
        second: { evaluationPoints: sec, multipliers, dimension: 14 },
        definingMatrix: A,
        maxMinimumSupports,
      };
  }
  if (request === null)
    return {
      status: 'paper-G10-Hermitian-realization-withheld' as const,
      scope,
      certificate: null,
    };
  const proof = certifyBinaryGrsMatrixProductQuantumBound(request);
  if (!proof.certificate)
    return { status: 'paper-G10-distance-bracket-withheld' as const, scope, certificate: null };
  return {
    status: 'certified-published-G10-quantum-distance-bracket' as const,
    scope,
    certificate: {
      source: 'arXiv:2612.47182v1 Eq. (5.10)',
      realizations,
      request,
      proof,
      quantumAlphabet: 8,
      length: proof.certificate.length,
      quantumDimension: proof.certificate.quantumDimension,
      quantumDistanceLowerBound: proof.certificate.quantumDistanceLowerBound,
      quantumDistanceUpperBound: proof.certificate.quantumDistanceUpperBound,
      exactQuantumDistance: proof.certificate.exactQuantumDistance,
      claimedCurrentDatabaseRecordEstablished: false as const,
    },
  };
}
