import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import { verifyBinaryGrsMatrixProductEquality } from './binary-grs-matrix-product-equality-replay.js';
import { verifyBinaryExtensionHermitianDualContainment } from './binary-extension-hermitian-dual-containment-replay.js';
import type { certifyBinaryGrsMatrixProductQuantumBound } from './binary-grs-matrix-product-quantum-bound.js';
import type { BinaryGrsMatrixProductEqualityRequest } from './binary-grs-matrix-product-equality-criterion.js';
export type BinaryGrsMatrixProductQuantumBoundReport = ReturnType<
  typeof certifyBinaryGrsMatrixProductQuantumBound
>;
/** Replay exact GRS support equality criterion, Hermitian dual containment
 * and a concrete non-dual codeword that closes the quantum distance bracket. */
export function verifyBinaryGrsMatrixProductQuantumBound(
  input: BinaryGrsMatrixProductEqualityRequest,
  claimed: BinaryGrsMatrixProductQuantumBoundReport,
  maxHalfAssignmentEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createBinaryExtensionField(r.field);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    criterion = verifyBinaryGrsMatrixProductEquality(r, c.criterion, maxHalfAssignmentEvaluations);
  if (!criterion.certificate || Object.is(c.criterion.certificate, null))
    return { status: 'GRS-classical-criterion-replay-withheld' as const, certificate: null };
  const cl = c.criterion.certificate,
    dual = verifyBinaryExtensionHermitianDualContainment(
      { field: r.field, generator: cl.productGenerator },
      c.dualContainment,
    );
  if (
    !dual.certificate?.hermitianDualContaining ||
    dual.certificate.quantumDimension === null ||
    dual.certificate.quantumDimension <= 0
  )
    return {
      status: 'GRS-Hermitian-quantum-admission-replay-withheld' as const,
      certificate: null,
    };
  const candidates = [cl.equalityWitness?.product, cl.firstRowUpperWitness].filter(
      (v): v is number[] => v !== undefined,
    ),
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  let witness: number[] | null = null;
  for (const v of candidates)
    if (
      cl.productGenerator.some((g) => F.hermitianInnerProduct(v, g) !== 0) &&
      (witness === null || weight(v) < weight(witness))
    )
      witness = v;
  const lower = criterion.certificate.certifiedLowerBound,
    upper = witness === null ? null : weight(witness),
    exact = lower === upper ? lower : null,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          criterion.certificate.modelDigest,
          dual.certificate.modelDigest,
          witness,
        ]),
      )
      .digest('hex');
  if (
    (upper !== null && upper < lower) ||
    JSON.stringify([
      c.modelDigest,
      c.quantumAlphabet,
      c.length,
      c.quantumDimension,
      c.quantumDistanceLowerBound,
      c.quantumDistanceUpperBound,
      c.exactQuantumDistance,
      c.logicalWitness,
      c.pureToQuantumDistance,
      c.hardwareFaultRateEstablished,
    ]) !==
      JSON.stringify([
        digest,
        2 ** (r.field.degree / 2),
        cl.length,
        dual.certificate.quantumDimension,
        lower,
        upper,
        exact,
        witness,
        exact !== null && criterion.certificate.exactClassicalDistance === exact,
        false,
      ])
  )
    return mismatch('quantum distance bracket or logical witness differs');
  return {
    status: 'verified-GRS-Hermitian-matrix-product-quantum-distance-bound' as const,
    certificate: {
      modelDigest: digest,
      quantumDimension: dual.certificate.quantumDimension,
      quantumDistanceLowerBound: lower,
      quantumDistanceUpperBound: upper,
      exactQuantumDistance: exact,
      pureToQuantumDistance:
        exact !== null && criterion.certificate.exactClassicalDistance === exact,
      halfAssignmentEvaluations: criterion.certificate.halfAssignmentEvaluations,
    },
  };
}
