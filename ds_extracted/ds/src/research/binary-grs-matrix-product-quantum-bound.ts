import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import {
  certifyBinaryGrsMatrixProductEquality,
  type BinaryGrsMatrixProductEqualityRequest,
} from './binary-grs-matrix-product-equality-criterion.js';
import { certifyBinaryExtensionHermitianDualContainment } from './binary-extension-hermitian-dual-containment.js';
/** Combine exact classical GRS matrix-product criterion with algebraic
 * Hermitian dual containment. A concrete non-dual codeword can close the
 * quantum distance bracket without a full ambient or support census. */
export function certifyBinaryGrsMatrixProductQuantumBound(
  input: BinaryGrsMatrixProductEqualityRequest,
) {
  const r = structuredClone(input),
    criterion = certifyBinaryGrsMatrixProductEquality(r),
    scope = 'algebraic-two-GRS-Hermitian-matrix-product-quantum-distance-bracket' as const;
  if (!criterion.certificate)
    return {
      status: 'GRS-quantum-classical-criterion-withheld' as const,
      scope,
      certificate: null,
    };
  const c = criterion.certificate,
    F = createBinaryExtensionField(r.field),
    dual = certifyBinaryExtensionHermitianDualContainment({
      field: r.field,
      generator: c.productGenerator,
    }),
    d = dual.certificate;
  if (!d.hermitianDualContaining || d.quantumDimension === null || d.quantumDimension <= 0)
    return { status: 'GRS-quantum-code-admission-withheld' as const, scope, certificate: null };
  const candidates = [c.equalityWitness?.product, c.firstRowUpperWitness].filter(
      (v): v is number[] => v !== undefined,
    ),
    weight = (word: readonly number[]) => word.filter((x) => x !== 0).length;
  let witness: number[] | null = null;
  for (const v of candidates)
    if (
      c.productGenerator.some((g) => F.hermitianInnerProduct(v, g) !== 0) &&
      (witness === null || weight(v) < weight(witness))
    )
      witness = v;
  const lower = c.certifiedLowerBound,
    upper = witness === null ? null : weight(witness);
  if (upper !== null && upper < lower)
    throw new Error('GRS quantum distance bracket contradiction');
  const exact = upper === lower ? lower : null;
  return {
    status:
      exact === null
        ? ('certified-GRS-quantum-distance-lower-bound' as const)
        : ('certified-exact-GRS-quantum-distance' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, c.modelDigest, d.modelDigest, witness]))
        .digest('hex'),
      criterion,
      dualContainment: dual,
      quantumAlphabet: d.quantumAlphabet,
      length: d.length,
      quantumDimension: d.quantumDimension,
      quantumDistanceLowerBound: lower,
      quantumDistanceUpperBound: upper,
      exactQuantumDistance: exact,
      logicalWitness: witness,
      pureToQuantumDistance: exact !== null && c.exactClassicalDistance === exact,
      hardwareFaultRateEstablished: false as const,
    },
  };
}
