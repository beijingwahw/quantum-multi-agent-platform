import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import { certifyMatrixProductPaperG10QuantumBracket } from './matrix-product-paper-g10-quantum-bracket.js';
import { verifyBinaryGrsMatrixProductQuantumBound } from './binary-grs-matrix-product-quantum-bound-replay.js';
import { searchBinaryGrsProjectedOneDefectWitness } from './binary-grs-projected-one-defect-search.js';
import { verifyBinaryGrsProjectedOneDefectWitness } from './binary-grs-projected-one-defect-replay.js';
/** Close the published G10 bracket using complete independent GRS
 * lower-bound replay plus a concrete interpolated projected one-defect
 * logical witness. Sampled upper-witness discovery does not justify the
 * lower bound; the separate exhaustive support replay does. */
export function certifyMatrixProductPaperG10ProjectedQuantumDistance(
  maxMinimumSupports: number,
  maxHalfAssignmentEvaluations: number,
  maxDistinctWitnessSupports: number,
  sampleSeed: number,
) {
  const p = certifyMatrixProductPaperG10QuantumBracket(maxMinimumSupports),
    scope = 'published-G10-exact-quantum-distance-with-independent-lower-and-upper-proofs' as const;
  if (!p.certificate)
    return { status: 'paper-G10-bracket-withheld' as const, scope, certificate: null };
  const r = p.certificate.request,
    lower = verifyBinaryGrsMatrixProductQuantumBound(
      r,
      p.certificate.proof,
      maxHalfAssignmentEvaluations,
    );
  if (!lower.certificate)
    return {
      status: 'paper-G10-independent-lower-replay-withheld' as const,
      scope,
      certificate: null,
    };
  const request = { code: r, maxDistinctSupports: maxDistinctWitnessSupports, sampleSeed },
    upper = searchBinaryGrsProjectedOneDefectWitness(request),
    verified = verifyBinaryGrsProjectedOneDefectWitness(request, upper),
    cl = p.certificate.proof.certificate?.criterion.certificate;
  if (!verified.certificate || !cl)
    return {
      status: 'paper-G10-projected-upper-replay-withheld' as const,
      scope,
      certificate: null,
    };
  const F = createBinaryExtensionField(r.field),
    word = verified.certificate.productWitness,
    nondual = cl.productGenerator.some((g) => F.hermitianInnerProduct(word, g) !== 0);
  if (!nondual)
    return { status: 'paper-G10-upper-witness-in-dual' as const, scope, certificate: null };
  const distance = verified.certificate.classicalDistanceUpperBound;
  if (distance !== lower.certificate.quantumDistanceLowerBound)
    return { status: 'paper-G10-distance-bracket-not-closed' as const, scope, certificate: null };
  return {
    status: 'certified-exact-published-G10-quantum-code-distance' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r,
            lower.certificate.modelDigest,
            verified.certificate.modelDigest,
            word,
          ]),
        )
        .digest('hex'),
      quantumAlphabet: 8,
      length: cl.length,
      quantumDimension: lower.certificate.quantumDimension,
      exactClassicalDistance: distance,
      exactQuantumDistance: distance,
      pureToQuantumDistance: true as const,
      logicalWitness: word,
      independentLowerReplay: lower,
      projectedUpperWitness: upper,
      independentUpperReplay: verified,
      claimedCurrentDatabaseRecordEstablished: false as const,
    },
  };
}
