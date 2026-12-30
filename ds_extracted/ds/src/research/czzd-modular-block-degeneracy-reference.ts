import { createHash } from 'node:crypto';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
import { verifyCzzdModularRegularityReference } from './czzd-modular-reference-replay.js';
/** Reproduce Delta_K in Lemma C.4 via Eq. C.14 quartics, interpolated
 * maximal minors and their declared degree-nine Sylvester resultant, in
 * both prime-1009 embeddings. Does not verify Delta_P or full regularity. */
export function certifyCzzdModularBlockDegeneracyReference(maxReferenceTransitions: number) {
  const ref = certifyCzzdModularRegularityReference(),
    scope = 'fixed-CZZD-modular-rotated-block-quartic-degeneracy-resultant-reference' as const,
    checked = verifyCzzdModularRegularityReference(ref, maxReferenceTransitions);
  if (checked.certificate === null)
    return { status: 'modular-reference-replay-withheld' as const, scope, certificate: null };
  const p = 1009,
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
      return pow(mod(x), p - 2);
    };
  function det(input: number[][]) {
    const A = input.map((row) => [...row]);
    let z = 1;
    for (let k = 0; k < A.length; k++) {
      const i = A.findIndex((row, j) => j >= k && row[k] !== 0);
      if (i < 0) return 0;
      if (i !== k) {
        [A[k], A[i]] = [A[i]!, A[k]!];
        z = mod(-z);
      }
      const d = A[k]![k]!,
        di = inv(d);
      z = mod(z * d);
      for (let j = k + 1; j < A.length; j++) {
        const f = mod(A[j]![k]! * di);
        for (let t = k; t < A.length; t++) A[j]![t] = mod(A[j]![t]! - f * A[k]![t]!);
      }
    }
    return z;
  }
  function interpolate(values: number[]) {
    const n = values.length,
      out = Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let b = [1],
        den = 1;
      for (let j = 0; j < n; j++)
        if (j !== i) {
          const q = Array<number>(b.length + 1).fill(0);
          for (const [k, x] of b.entries()) {
            q[k] = mod(q[k]! - j * x);
            q[k + 1] = mod(q[k + 1]! + x);
          }
          b = q;
          den = mod(den * (i - j));
        }
      const s = mod(values[i]! * inv(den));
      for (const [j, x] of b.entries()) out[j] = mod(out[j]! + s * x);
    }
    return out;
  }
  const evalPoly = (x: number[], z: number) => x.reduceRight((s, a) => mod(s * z + a), 0);
  function component(G: number[][]) {
    const f = (t: number, chi: number) =>
        det(
          Array.from({ length: 4 }, (_, i) =>
            Array.from({ length: 4 }, (_, j) =>
              mod(
                G[i]![j]! + chi * G[i]![j + 4]! + t * G[i + 4]![j]! + t * chi * G[i + 4]![j + 4]!,
              ),
            ),
          ),
        ),
      byT = Array.from({ length: 5 }, (_, t) =>
        interpolate(Array.from({ length: 5 }, (_, chi) => f(t, chi))),
      ),
      F = Array.from({ length: 5 }, (_, j) => interpolate(byT.map((row) => row[j]!)));
    const reconstructed = (t: number, chi: number) =>
      evalPoly(
        F.map((c) => evalPoly(c, t)),
        chi,
      );
    if (reconstructed(5, 6) !== f(5, 6))
      throw new Error('Bivariate block determinant interpolation failed');
    function minors(z: number) {
      const S = F.map((c) => mod((c[0]! + c[4]!) * (z * z + 2) + (c[3]! - c[1]!) * z + 2 * c[2]!)),
        D = F.map((c) => mod((c[4]! - c[0]!) * z + c[1]! + c[3]!)),
        M = Array.from({ length: 6 }, (_, i) =>
          Array.from({ length: 7 }, (_, j) => (i < 3 ? (S[j - i] ?? 0) : (D[j - (i - 3)] ?? 0))),
        );
      return [det(M.map((row) => row.slice(1))), det(M.map((row) => row.slice(0, 6)))];
    }
    const rows = Array.from({ length: 10 }, (_, z) => minors(z)),
      M0 = interpolate(rows.map((x) => x[0]!)),
      M6 = interpolate(rows.map((x) => x[1]!)),
      check = minors(10);
    if (evalPoly(M0, 10) !== check[0] || evalPoly(M6, 10) !== check[1])
      throw new Error('Degree-nine maximal-minor interpolation failed');
    const sylvester = Array.from({ length: 18 }, (_, i) =>
      Array.from({ length: 18 }, (_, j) => (i < 9 ? (M0[j - i] ?? 0) : (M6[j - (i - 9)] ?? 0))),
    );
    return {
      blockDeterminantCoefficientsByChiThenT: F,
      minor0: M0,
      minor6: M6,
      resultant: det(sylvester),
    };
  }
  const plus = component(ref.certificate.plusResidue),
    minus = component(ref.certificate.minusResidue);
  if (plus.resultant !== 26 || minus.resultant !== 983)
    throw new Error('Delta_K residue differs from CZZD Lemma C.4');
  return {
    status: 'reproduced-DeltaK-residues' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([ref.certificate.modelDigest, plus, minus]))
        .digest('hex'),
      referenceDigest: ref.certificate.modelDigest,
      plus,
      minus,
      declaredMinorDegree: 9,
      sylvesterOrder: 18,
      deltaKNonzeroBothEmbeddings: true as const,
      deltaPEstablished: false as const,
      fullBasisRegularityEstablished: false as const,
    },
  };
}
