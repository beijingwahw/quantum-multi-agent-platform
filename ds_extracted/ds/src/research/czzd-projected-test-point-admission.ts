import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  admitCzzdProjectedBasisConditions,
  type CzzdProjectedBasisAdmissionRequest,
} from './czzd-projected-basis-admission.js';
import {
  certifyCzzdDyadicModularTestPoint,
  type CzzdDyadicModularTestPointRequest,
} from './czzd-dyadic-modular-test-point.js';
import { certifyCzzdModularTestPointRegularityReference } from './czzd-modular-test-point-regularity-reference.js';
export interface CzzdProjectedTestPointAdmissionRequest {
  readonly basis: CzzdProjectedBasisAdmissionRequest;
  readonly testPoint: CzzdDyadicModularTestPointRequest;
}
/** Bind the published C.2.2 dyadic regularity condition to a specific exact
 * projected SU8 matrix, a complete fixed modular table and a verified
 * in-domain test point. Nonzero finite-field resultants lift to nonzero
 * rational resultants for the matching polynomial inputs. */
export function admitCzzdProjectedTestPoint(input: CzzdProjectedTestPointAdmissionRequest) {
  const r = structuredClone(input),
    scope =
      'exact-projected-SU8-C22-modular-test-point-premise-admission-not-sign-evaluation' as const,
    b = admitCzzdProjectedBasisConditions(r.basis);
  if (b.certificate === null)
    return { status: 'basis-admission-withheld' as const, scope, certificate: null };
  const point = certifyCzzdDyadicModularTestPoint(r.testPoint);
  if (point.status !== 'certified-in-domain-modular-test-point')
    return { status: 'test-point-outside-domain' as const, scope, certificate: null };
  const table = certifyCzzdModularTestPointRegularityReference(r.basis.maxReferenceTransitions);
  if (table.certificate === null)
    return { status: 'test-point-reference-withheld' as const, scope, certificate: null };
  if (table.certificate.referenceDigest !== b.certificate.referenceDigest)
    throw new Error('Mismatched projected and test-point reference identities');
  const a = boundedComplexRational(r.testPoint.maxRationalBits),
    eta = a.pc({
      realNumerator: point.certificate.eta.numerator,
      imaginaryNumerator: '0',
      denominator: point.certificate.eta.denominator,
    }).re,
    u = a.sub(a.f(1n), eta),
    v = a.add(a.f(1n), eta),
    prime = 1009n,
    mod = (x: bigint) => ((x % prime) + prime) % prime;
  if (mod(u.n - 2n * u.d) !== 0n || mod(v.n) !== 0n || mod(u.d) === 0n || mod(v.d) === 0n)
    throw new Error('Dyadic point residue output chart invariant failed');
  return {
    status: 'projected-C22-test-point-modular-premise-admitted' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            b.certificate.modelDigest,
            point.certificate.modelDigest,
            table.certificate.modelDigest,
          ]),
        )
        .digest('hex'),
      projectedMatrixDigest: b.certificate.projectedMatrixDigest,
      referenceDigest: b.certificate.referenceDigest,
      projectedMatrix: b.certificate.projectedMatrix,
      outputBasis: { u: serializeSignedRational(u), v: serializeSignedRational(v) },
      basis: b,
      testPoint: point,
      table,
      matchingProjectionAndTestPointResiduesEstablished: true as const,
      allTwelveTestPointResiduesNonzero: true as const,
      regularityPremiseOfPublishedC22Established: true as const,
      realRootSignsEvaluated: false as const,
      compatibleAxesFound: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
