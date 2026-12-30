import {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './quadratic-finite-field.js';
import {
  certifyQuadraticGrsMatrixProductEquality,
  type QuadraticGrsMatrixProductEqualityRequest,
} from './quadratic-grs-matrix-product-equality-criterion.js';
import { certifyQuadraticHermitianDualContainment } from './quadratic-hermitian-dual-containment.js';
/** Reconstruct the published GF(25) G4 generator (Eq. 5.4).
 * The paper names a primitive u but not its polynomial representation;
 * enumerate all quadratic primitive representations and retain the first
 * independently checked Hermitian-dual-containing realization. */
export function certifyMatrixProductPaperG4QuantumBracket(
  maxMinimumSupports: number,
  maxHalfAssignments: number,
) {
  const scope = 'published-G4-exact-field-realization-and-finite-GRS-quantum-bracket' as const;
  type Candidate = {
    request: QuadraticGrsMatrixProductEqualityRequest;
    dual: ReturnType<typeof certifyQuadraticHermitianDualContainment>;
  };
  let candidate: Candidate | null = null,
    primitiveRepresentations = 0;
  const realizations: Array<{
    field: QuadraticFiniteFieldRequest;
    hermitianDualContaining: boolean;
    quantumDimension: number | null;
  }> = [];
  for (let linear = 0; linear < 5; linear++)
    for (let constant = 1; constant < 5; constant++) {
      const field: QuadraticFiniteFieldRequest = { prime: 5, linear, constant };
      let F: ReturnType<typeof createQuadraticFiniteField>;
      try {
        F = createQuadraticFiniteField(field);
      } catch (e) {
        if (e instanceof RangeError && e.message.includes('reducible')) continue;
        throw e;
      }
      const u = 5;
      if (F.power(u, 24) !== 1 || F.power(u, 12) === 1 || F.power(u, 8) === 1) continue;
      primitiveRepresentations++;
      const points = [
          ...Array.from({ length: 15 }, (_, i) => F.power(u, i)),
          F.power(u, 17),
          F.power(u, 18),
        ],
        multipliers = [0, 20, 5, 2, 19, 5, 19, 15, 7, 13, 11, 4, 16, 22, 7, 14]
          .map((e) => F.power(u, e))
          .concat(3),
        second = points.map(F.conjugate),
        A = [
          [1, F.power(u, 2)],
          [1, F.power(u, 10)],
        ],
        G1 = Array.from({ length: 12 }, (_, i) => points.map((x) => F.power(x, i))),
        G2 = Array.from({ length: 8 }, (_, i) =>
          second.map((x, j) => F.multiply(F.power(x, i), multipliers[j]!)),
        ),
        generator = [
          ...G1.map((row) => A[0]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
          ...G2.map((row) => A[1]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
        ],
        dual = certifyQuadraticHermitianDualContainment({ field, generator });
      realizations.push({
        field,
        hermitianDualContaining: dual.certificate.hermitianDualContaining,
        quantumDimension: dual.certificate.quantumDimension,
      });
      if (candidate === null && dual.certificate.hermitianDualContaining) {
        const request = {
          field,
          first: {
            evaluationPoints: points,
            multipliers: Array<number>(17).fill(1),
            dimension: 12,
          },
          second: { evaluationPoints: second, multipliers, dimension: 8 },
          definingMatrix: A,
          maxMinimumSupports,
          maxHalfAssignments,
        };
        candidate = { request, dual };
      }
    }
  if (candidate === null)
    return { status: 'paper-G4-primitive-realization-withheld' as const, scope, certificate: null };
  const criterion = certifyQuadraticGrsMatrixProductEquality(candidate.request);
  if (!criterion.certificate)
    return { status: 'paper-G4-distance-criterion-withheld' as const, scope, certificate: null };
  const c = criterion.certificate,
    d = candidate.dual.certificate,
    F = createQuadraticFiniteField(candidate.request.field),
    witnesses = [c.equalityWitness?.product, c.firstRowUpperWitness].filter(
      (x): x is number[] => x !== undefined,
    ),
    weight = (x: readonly number[]) => x.filter((v) => v !== 0).length;
  let logical: number[] | null = null;
  for (const v of witnesses)
    if (
      c.productGenerator.some((g) => F.hermitianInnerProduct(v, g) !== 0) &&
      (logical === null || weight(v) < weight(logical))
    )
      logical = v;
  const lower = c.certifiedLowerBound,
    upper = logical === null ? null : weight(logical);
  if (upper !== null && upper < lower) throw new Error('G4 quantum bracket invalid');
  return {
    status: 'certified-published-G4-quantum-distance-bracket' as const,
    scope,
    certificate: {
      source: 'arXiv:2612.47182v1 Eq. (5.4)',
      primitiveRepresentations,
      realizations,
      request: candidate.request,
      criterion,
      dualContainment: candidate.dual,
      quantumAlphabet: 5,
      length: d.length,
      quantumDimension: d.quantumDimension,
      quantumDistanceLowerBound: lower,
      quantumDistanceUpperBound: upper,
      exactQuantumDistance: lower === upper ? lower : null,
      logicalWitness: logical,
      claimedCurrentDatabaseRecordEstablished: false as const,
    },
  };
}
