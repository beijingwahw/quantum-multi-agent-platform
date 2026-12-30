import { createHash } from 'node:crypto';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
import { verifyCzzdModularRegularityReference } from './czzd-modular-reference-replay.js';
/** Reproduce the first-qubit Pauli transfer matrix and two of the four
 * residue checks of Lemma C.4: Delta_T and Delta_B (C.10–C.11).
 * Interpolate the homogeneous cubic's two endpoint polynomials without
 * dropping their declared degrees 6 and 12. */
export function certifyCzzdModularBasisTraceReference(maxReferenceTransitions: number) {
  const scope =
      'fixed-CZZD-modular-Pauli-transfer-and-balanced-cubic-endpoint-resultant-certificate' as const,
    ref = certifyCzzdModularRegularityReference(),
    checked = verifyCzzdModularRegularityReference(ref, maxReferenceTransitions);
  if (checked.certificate === null)
    return { status: 'modular-reference-replay-withheld' as const, scope, certificate: null };
  const p = 1009,
    iota = 469,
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
      if (mod(x) === 0) throw new Error('Zero basis field inverse');
      return pow(mod(x), p - 2);
    };
  type M = number[][];
  const mul = (A: M, B: M) =>
      A.map((row) =>
        Array.from({ length: B[0]!.length }, (_, j) =>
          row.reduce((z, x, k) => mod(z + x * B[k]![j]!), 0),
        ),
      ),
    tr = (A: M) => A.reduce((z, row, j) => mod(z + row[j]!), 0),
    transpose = (A: M) => Array.from({ length: A[0]!.length }, (_, j) => A.map((row) => row[j]!)),
    embed = (A: M) =>
      Array.from({ length: 8 }, (_, i) =>
        Array.from({ length: 8 }, (_, j) => ((i & 3) === (j & 3) ? A[i >> 2]![j >> 2]! : 0)),
      ),
    P = [
      embed([
        [0, 1],
        [1, 0],
      ]),
      embed([
        [0, mod(-iota)],
        [iota, 0],
      ]),
      embed([
        [1, 0],
        [0, p - 1],
      ]),
    ],
    G = ref.certificate.plusResidue,
    GH = transpose(ref.certificate.minusResidue),
    mapped = P.map((x) => mul(mul(G, x), GH));
  const T = mapped.map((A) => P.map((B) => mod(inv(8) * tr(mul(B, A))))),
    Tx = T.map((row) => row[0]!),
    Tz = T.map((row) => row[2]!),
    cross = (x: number[], y: number[]) => [
      mod(x[1]! * y[2]! - x[2]! * y[1]!),
      mod(x[2]! * y[0]! - x[0]! * y[2]!),
      mod(x[0]! * y[1]! - x[1]! * y[0]!),
    ],
    e = cross(Tx, Tz),
    deltaT = mod(T[0]![0]! * T[2]![2]! - T[0]![2]! * T[2]![0]!);
  function B(a: number, b: number, u: number, v: number) {
    const tau = Tx.map((x, j) => mod(2 * u * v * x + (u * u - v * v) * Tz[j]!)),
      h = [tau[2]!, 0, mod(-tau[0]!)],
      x = e.map((z, j) => mod(a * z + b * h[j]!)),
      O = mapped[0]!.map((row, k) =>
        row.map((z, l) => mod(x[0]! * z + x[1]! * mapped[1]![k]![l]! + x[2]! * mapped[2]![k]![l]!)),
      ),
      R = embed([
        [mod(u), mod(v)],
        [mod(-v), mod(u)],
      ]),
      rotated = mul(mul(R, O), transpose(R)),
      H = rotated.slice(0, 4).map((row) => row.slice(0, 4));
    return tr(mul(mul(H, H), H));
  }
  function interpolate(vals: number[]) {
    const n = vals.length,
      out = Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let poly = [1],
        den = 1;
      for (let j = 0; j < n; j++)
        if (i !== j) {
          const next = Array<number>(poly.length + 1).fill(0);
          for (const [k, x] of poly.entries()) {
            next[k] = mod(next[k]! - j * x);
            next[k + 1] = mod(next[k + 1]! + x);
          }
          poly = next;
          den = mod(den * (i - j));
        }
      const scale = mod(vals[i]! * inv(den));
      poly.forEach((x, j) => {
        out[j] = mod(out[j]! + scale * x);
      });
    }
    return out;
  }
  const first = interpolate(Array.from({ length: 7 }, (_, t) => B(1, 0, 1, t))),
    second = interpolate(Array.from({ length: 13 }, (_, t) => B(0, 1, 1, t)));
  const evaluate = (c: number[], t: number) => c.reduceRight((z, x) => mod(z * t + x), 0);
  if (
    evaluate(first, 13) !== B(1, 0, 1, 13) ||
    evaluate(second, 13) !== B(0, 1, 1, 13) ||
    first[6] !== B(1, 0, 0, 1) ||
    second[12] !== B(0, 1, 0, 1)
  )
    throw new Error('Balanced cubic endpoint interpolation invariant failed');
  const A = Array.from({ length: 18 }, (_, i) =>
    Array.from({ length: 18 }, (_, j) =>
      i < 12 ? (first[j - i] ?? 0) : (second[j - (i - 12)] ?? 0),
    ),
  );
  let deltaB = 1;
  for (let k = 0; k < 18; k++) {
    const z = A.findIndex((row, j) => j >= k && row[k] !== 0);
    if (z < 0) {
      deltaB = 0;
      break;
    }
    if (z !== k) {
      [A[k], A[z]] = [A[z]!, A[k]!];
      deltaB = mod(-deltaB);
    }
    const q = A[k]![k]!;
    deltaB = mod(deltaB * q);
    const qi = inv(q);
    for (let i = k + 1; i < 18; i++) {
      const f = mod(A[i]![k]! * qi);
      for (let j = k; j < 18; j++) A[i]![j] = mod(A[i]![j]! - f * A[k]![j]!);
    }
  }
  if (
    JSON.stringify(T) !==
      JSON.stringify([
        [418, 265, 199],
        [607, 281, 798],
        [820, 410, 0],
      ]) ||
    deltaT !== 278 ||
    deltaB !== 994
  )
    throw new Error('Modular basis trace reference differs from Lemma C.4');
  return {
    status: 'reproduced-DeltaT-and-DeltaB-residues' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([ref.certificate.modelDigest, T, e, first, second, deltaT, deltaB]))
        .digest('hex'),
      referenceDigest: ref.certificate.modelDigest,
      pauliTransfer: T,
      inputPlaneCross: e,
      firstEndpointDegree: 6,
      secondEndpointDegree: 12,
      firstEndpointCoefficients: first,
      secondEndpointCoefficients: second,
      deltaT,
      deltaB,
      firstQubitInputPlaneNondegenerate: true as const,
      balancedCubicEndpointResultantNonzero: true as const,
      deltaKEstablished: false as const,
      deltaPEstablished: false as const,
      fullBasisRegularityEstablished: false as const,
    },
  };
}
