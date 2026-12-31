import { createHash } from 'node:crypto';
import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import { auditCzzdExactRationalSU8 } from './czzd-exact-rational-target.js';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
/** Reconstruct the actual four-reflection Gaussian-rational SU8 target
 * behind Eq. C.6. Verify both its exact SU8 identity and its scaled paired
 * finite-field embeddings. This gives a compact nontrivial exact fixture. */
export function constructCzzdExactReferenceReflections(maxRationalBits: number) {
  const a = boundedComplexRational(maxRationalBits),
    ref = certifyCzzdModularRegularityReference().certificate,
    scope = 'exact-rational-four-reflection-SU8-reference-and-modular-embedding-binding' as const,
    vectors = [
      ['-i', '-i', '1', 'i', '-i', '-i', 'i', '-i'],
      ['i', '-1', '-1', 'i', '-1', '1', 'i', '-1'],
      ['i', '1', '1', 'i', '-i', '1', 'i', '-i'],
      ['i', '-1', '-i', '-i', 'i', '1', '1', '1'],
    ];
  const root = (s: string): GaussianRational =>
      s === 'i'
        ? { re: a.f(0n), im: a.f(1n) }
        : s === '-i'
          ? { re: a.f(0n), im: a.f(-1n) }
          : { re: a.f(BigInt(s)), im: a.f(0n) },
    I = () =>
      Array.from({ length: 8 }, (_, i) =>
        Array.from({ length: 8 }, (_, j) => (i === j ? a.one : a.zero)),
      );
  let V = I();
  for (const vector of vectors) {
    const v = vector.map(root),
      norm = a.normV(v);
    if (norm.n !== 8n || norm.d !== 1n) throw new Error('Reference reflection norm differs');
    const old = V;
    V = old.map((row, i) =>
      row.map((x, j) =>
        a.cadd(
          x,
          a.cscale(
            a.cmul(
              v[i]!,
              v.reduce((z, w, k) => a.cadd(z, a.cmul(a.conj(w), old[k]![j]!)), a.zero),
            ),
            -1n,
            4n,
          ),
        ),
      ),
    );
  }
  const matrix = V.map((row) => row.map(a.serialize)),
    su = auditCzzdExactRationalSU8(matrix, maxRationalBits);
  if (su.status !== 'certified-exact-SU8')
    throw new Error('Reference reflection target is not exact SU8');
  const p = BigInt(ref.prime),
    iota = BigInt(ref.imaginaryRoot),
    mod = (x: bigint) => ((x % p) + p) % p,
    pow = (x: bigint, n: bigint) => {
      let z = 1n;
      for (; n > 0n; n >>= 1n) {
        if (n & 1n) z = mod(z * x);
        x = mod(x * x);
      }
      return z;
    };
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const x = V[i]![j]!,
        re = mod(x.re.n * pow(x.re.d, p - 2n)),
        im = mod(x.im.n * pow(x.im.d, p - 2n));
      if (
        mod(192n * (re + iota * im)) !== BigInt(ref.plusResidue[i]![j]!) ||
        mod(247n * (re - iota * im)) !== BigInt(ref.minusResidue[i]![j]!)
      )
        throw new Error('Exact reflection target differs from scaled paired modular reference');
    }
  return {
    status: 'constructed-exact-four-reflection-SU8-reference' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([ref.modelDigest, su.certificate.targetDigest]))
        .digest('hex'),
      matrix,
      targetDigest: su.certificate.targetDigest,
      modularReferenceDigest: ref.modelDigest,
      reflections: 4,
      exactSpecialUnitary: true as const,
      scaledPairedResiduesVerified: true as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
