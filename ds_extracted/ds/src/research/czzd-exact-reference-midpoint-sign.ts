import { constructCzzdExactReferenceReflections } from './czzd-exact-reference-reflections.js';
import { censusCzzdBalancedOutputSigns } from './czzd-balanced-output-sign-census.js';
/** Reproducible nontrivial exact CZZD sign experiment at the X midpoint of
 * the output XZ circle. The reference is the paper's compact four-reflection
 * rational matrix; actual roots and unsquared signs are independently
 * certified, not copied from the modular residue table. */
export function certifyCzzdExactReferenceMidpointSign() {
  const reference = constructCzzdExactReferenceReflections(1024).certificate,
    f = (n: number) => ({ numerator: String(n), denominator: '1' }),
    r = {
      cubic: {
        exactUnitary: reference.matrix,
        outputBasis: { u: f(1), v: f(1) },
        maxRationalBits: 4096,
      },
      maxPolynomialProducts: 2_000_000,
      maxPointReplayEvaluations: 37,
      maxReductionSteps: 200,
      maxSignReplayRefinements: 512,
      initialIntervalBits: 12,
      maximumIntervalBits: 64,
      maxRefinements: 4,
      maxBisectionsPerCensus: 1000,
      sqrtPrecisionBits: 128,
      maxRootRationalBits: 4096,
    },
    p = censusCzzdBalancedOutputSigns(r);
  if (p.certificate === null || p.status !== 'certified-balanced-output-sign-product')
    return { status: 'reference-midpoint-sign-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    c.targetDigest !== reference.targetDigest ||
    c.rootIsolation.certificate.finiteDistinctRealRoots !== 1 ||
    c.signProduct !== -1 ||
    c.rootSignCertificates.some(
      (x) => x.method !== 'independently-replayed-exact-Sturm-Tarski-unsquared-branch',
    )
  )
    throw new Error('Exact reference midpoint sign regression');
  return {
    status: 'certified-exact-reference-midpoint-sign-product' as const,
    certificate: {
      outputBasis: 'X' as const,
      referenceDigest: reference.modelDigest,
      targetDigest: reference.targetDigest,
      signs: c.signs,
      product: c.signProduct,
      census: p,
      compatibleAxisCoordinatesRecovered: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
