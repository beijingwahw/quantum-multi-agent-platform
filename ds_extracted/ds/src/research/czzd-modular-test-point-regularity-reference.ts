import { createHash } from 'node:crypto';
import { buildCzzdModularEndpointPolynomials } from './czzd-modular-output-symmetry-reference.js';
import { certifyCzzdHomogeneousModularResultant } from './czzd-homogeneous-modular-resultant.js';
/** Reproduce the C.2.2 modular table for each coordinate chart a0, with
 * x=e+xi*(a0×T_Z). Derivative, q and degree-72 symmetry resultants are
 * computed from actual paired matrix samples. */
export function certifyCzzdModularTestPointRegularityReference(maxReferenceTransitions: number) {
  const scope = 'fixed-CZZD-C22-modular-test-point-leading-and-three-resultant-table' as const,
    p = 1009,
    mod = (x: number) => ((x % p) + p) % p,
    pow = (x: number, n: number) => {
      let z = 1;
      for (; n > 0; n = Math.floor(n / 2)) {
        if (n % 2) z = mod(z * x);
        x = mod(x * x);
      }
      return z;
    },
    inv = (x: number) => {
      if (mod(x) === 0) throw new Error('Zero modular inverse');
      return pow(x, p - 2);
    };
  const rows = [];
  let referenceDigest: string | null = null;
  for (const axis of [0, 1, 2] as const) {
    const point = buildCzzdModularEndpointPolynomials(maxReferenceTransitions, axis, false);
    if (point === null)
      return { status: 'basis-reference-withheld' as const, scope, certificate: null };
    if (referenceDigest !== null && referenceDigest !== point.referenceDigest)
      throw new Error('Mismatched modular chart reference');
    referenceDigest = point.referenceDigest;
    const { B, Q, Z } = point,
      leading = B[3]!,
      derivative = B.slice(1).map((x, i) => mod((i + 1) * x)),
      derivativeResultant = certifyCzzdHomogeneousModularResultant({ first: B, second: derivative })
        .certificate.resultant,
      qResultant = certifyCzzdHomogeneousModularResultant({ first: B, second: Q }).certificate
        .resultant;
    const rem = [...Z];
    while (rem.length > 3) {
      const j = rem.length - 4,
        f = mod(rem.at(-1)! * inv(leading));
      for (let k = 0; k < 4; k++) rem[j + k] = mod(rem[j + k]! - f * B[k]!);
      rem.pop();
    }
    const reduced = certifyCzzdHomogeneousModularResultant({ first: B, second: rem }).certificate
        .resultant,
      symmetryResultant = mod(pow(leading, 70) * reduced);
    rows.push({
      axis: ['X', 'Y', 'Z'][axis]!,
      leading,
      derivativeResultant,
      qResultant,
      symmetryResultant,
      balancedCubic: B,
      qPolynomial: Q,
      symmetryRemainder: rem,
    });
  }
  const numbers = rows.map((x) => [
    x.leading,
    x.derivativeResultant,
    x.qResultant,
    x.symmetryResultant,
  ]);
  if (
    JSON.stringify(numbers) !==
    JSON.stringify([
      [475, 28, 396, 467],
      [676, 83, 119, 649],
      [211, 241, 275, 542],
    ])
  )
    throw new Error('Modular test-point table differs from Appendix C.2.2');
  return {
    status: 'reproduced-all-three-C22-test-point-regularity-rows' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([referenceDigest, rows]))
        .digest('hex'),
      referenceDigest,
      rows,
      allTwelveNumericalResiduesNonzero: true as const,
      matchingProjectedInputRequired: true as const,
      outputTestPointCongruenceRequired: true as const,
      fullBasisSearchEstablished: false as const,
    },
  };
}
