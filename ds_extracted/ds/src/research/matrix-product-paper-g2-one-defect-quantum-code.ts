import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import { certifyMatrixProductPaperGrsQuantumParameters } from './matrix-product-paper-grs-quantum-parameters.js';
import { findBinaryGrsMatrixProductOneDefectWitness } from './binary-grs-matrix-product-one-defect-witness.js';
import { verifyBinaryGrsMatrixProductOneDefectWitness } from './binary-grs-matrix-product-one-defect-replay.js';
import { verifyBinaryExtensionHermitianDualContainment } from './binary-extension-hermitian-dual-containment-replay.js';
/** Close Eq. (5.2)'s +1 quantum distance bound using an independently
 * validated weight-nine codeword outside the Hermitian dual. */
export function certifyMatrixProductPaperG2OneDefectQuantumCode(
  maxMinimumSupports: number,
  maxDefectTrials: number,
  maxHalfAssignmentEvaluations: number,
) {
  const p = certifyMatrixProductPaperGrsQuantumParameters('G2', maxMinimumSupports),
    r = p.request,
    scope = 'published-G2-Hermitian-one-defect-exact-quantum-distance' as const;
  if (!p.proof.certificate)
    return { status: 'paper-G2-algebraic-bound-withheld' as const, scope, certificate: null };
  const upper = findBinaryGrsMatrixProductOneDefectWitness(r, maxDefectTrials),
    checked = verifyBinaryGrsMatrixProductOneDefectWitness(
      r,
      upper,
      maxHalfAssignmentEvaluations,
      maxDefectTrials,
    );
  if (!checked.certificate)
    return { status: 'paper-G2-one-defect-replay-withheld' as const, scope, certificate: null };
  const c = p.proof.certificate,
    cl = c.criterion.certificate;
  if (Object.is(cl, null))
    return { status: 'paper-G2-classical-criterion-withheld' as const, scope, certificate: null };
  const dual = verifyBinaryExtensionHermitianDualContainment(
      { field: r.field, generator: cl.productGenerator },
      c.dualContainment,
    ),
    F = createBinaryExtensionField(r.field),
    word = checked.certificate.productWitness;
  if (
    !dual.certificate?.hermitianDualContaining ||
    dual.certificate.quantumDimension === null ||
    dual.certificate.quantumDimension <= 0
  )
    return { status: 'paper-G2-Hermitian-replay-withheld' as const, scope, certificate: null };
  if (!cl.productGenerator.some((g) => F.hermitianInnerProduct(word, g) !== 0))
    return {
      status: 'paper-G2-one-defect-witness-in-Hermitian-dual' as const,
      scope,
      certificate: null,
    };
  const distance = checked.certificate.exactClassicalDistance;
  if (distance !== c.quantumDistanceLowerBound)
    throw new Error('G2 distance bracket contradiction');
  return {
    status: 'certified-exact-published-G2-quantum-code-distance' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([r, checked.certificate.modelDigest, dual.certificate.modelDigest, word]),
        )
        .digest('hex'),
      quantumAlphabet: 4,
      length: cl.length,
      quantumDimension: dual.certificate.quantumDimension,
      exactClassicalDistance: distance,
      exactQuantumDistance: distance,
      pureToQuantumDistance: true as const,
      logicalWitness: word,
      oneDefectProof: upper,
      independentOneDefectReplay: checked,
      dualContainmentReplay: dual,
      claimedCurrentDatabaseRecordEstablished: false as const,
    },
  };
}
