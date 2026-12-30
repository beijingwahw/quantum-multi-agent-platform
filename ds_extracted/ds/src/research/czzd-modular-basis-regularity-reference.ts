import { createHash } from 'node:crypto';
import { certifyCzzdModularBasisTraceReference } from './czzd-modular-basis-trace-reference.js';
import { certifyCzzdModularBlockDegeneracyReference } from './czzd-modular-block-degeneracy-reference.js';
import { certifyCzzdModularOutputSymmetryReference } from './czzd-modular-output-symmetry-reference.js';
/** Reproduce all four fixed finite-field numerical values of Lemma C.4
 * from their originating paired matrix calculations, not hard-coded witness
 * coefficients. This is the lemma's residue test, not universal synthesis. */
export function certifyCzzdModularBasisRegularityReference(maxReferenceTransitions: number) {
  const scope =
      'fixed-Lemma-C4-four-nonzero-residue-certificate-not-complete-basis-search' as const,
    t = certifyCzzdModularBasisTraceReference(maxReferenceTransitions),
    k = certifyCzzdModularBlockDegeneracyReference(maxReferenceTransitions),
    p = certifyCzzdModularOutputSymmetryReference(maxReferenceTransitions);
  if (t.certificate === null || k.certificate === null || p.certificate === null)
    return { status: 'basis-residue-reference-withheld' as const, scope, certificate: null };
  const a = t.certificate,
    b = k.certificate,
    c = p.certificate;
  if (
    a.referenceDigest !== b.referenceDigest ||
    a.referenceDigest !== c.referenceDigest ||
    a.modelDigest !== c.basisTraceDigest
  )
    throw new Error('Nonmatching CZZD modular reference identities');
  const residues = {
    deltaT: a.deltaT,
    deltaK: b.plus.resultant,
    deltaB: a.deltaB,
    deltaP: c.deltaP,
  };
  if (Object.values(residues).some((x) => x === 0))
    throw new Error('Unexpected zero fixed Lemma C4 residue');
  return {
    status: 'reproduced-all-four-Lemma-C4-residues' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            a.referenceDigest,
            a.modelDigest,
            b.modelDigest,
            c.modelDigest,
            residues,
          ]),
        )
        .digest('hex'),
      referenceDigest: a.referenceDigest,
      residues,
      basisTrace: t,
      blockDegeneracy: k,
      outputSymmetry: p,
      allFourFixedResiduesNonzero: true as const,
      matchingProjectedInputRequired: true as const,
      fullBasisSearchEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
