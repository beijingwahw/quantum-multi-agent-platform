import { createHash } from 'node:crypto';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
import { certifyCzzdModularBasisTraceReference } from './czzd-modular-basis-trace-reference.js';
import { certifyCzzdHomogeneousModularResultant } from './czzd-homogeneous-modular-resultant.js';
/** Reproduce Delta_P of Lemma C.4 from actual paired residue matrix
 * evaluations of N(T), F(T), the balanced H cubic and the squared output
 * symmetry condition Z*. Polynomial degrees remain explicit. */
export function buildCzzdModularEndpointPolynomials(
  maxReferenceTransitions: number,
  axis: 0 | 1 | 2,
  lambdaOnE: boolean,
) {
  if (![0, 1, 2].includes(axis) || typeof lambdaOnE !== 'boolean')
    throw new RangeError('Invalid endpoint input chart');
  const ref = certifyCzzdModularRegularityReference(),
    basis = certifyCzzdModularBasisTraceReference(maxReferenceTransitions);
  if (basis.certificate === null) return null;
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
  type M = number[][];
  const mul = (A: M, B: M) =>
      A.map((row) =>
        Array.from({ length: B[0]!.length }, (_, j) =>
          row.reduce((z, x, k) => mod(z + x * B[k]![j]!), 0),
        ),
      ),
    trans = (A: M) => Array.from({ length: A[0]!.length }, (_, j) => A.map((row) => row[j]!)),
    tr = (A: M) => A.reduce((z, row, j) => mod(z + row[j]!), 0),
    tensor = (A: M, B: M) =>
      A.flatMap((row) => B.map((b) => row.flatMap((x) => b.map((y) => mod(x * y))))),
    eye = (n: number) =>
      Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))),
    scale = (A: M, s: number) => A.map((row) => row.map((x) => mod(x * s))),
    subtract = (A: M, B: M) => A.map((row, i) => row.map((x, j) => mod(x - B[i]![j]!))),
    combine = (A: M, B: M) => A.map((row, i) => row.map((x, j) => mod(x + B[i]![j]!))),
    det3 = (A: M) =>
      mod(
        A[0]![0]! * (A[1]![1]! * A[2]![2]! - A[1]![2]! * A[2]![1]!) -
          A[0]![1]! * (A[1]![0]! * A[2]![2]! - A[1]![2]! * A[2]![0]!) +
          A[0]![2]! * (A[1]![0]! * A[2]![1]! - A[1]![1]! * A[2]![0]!),
      );
  const pauli = (i: number) => [
      [
        [0, 1],
        [1, 0],
      ],
      [
        [0, mod(-i)],
        [mod(i), 0],
      ],
      [
        [1, 0],
        [0, p - 1],
      ],
    ],
    sigmaP = pauli(469),
    sigmaM = pauli(-469),
    Ep = sigmaP.map((s) => scale(mul(tensor(sigmaP[1]!, sigmaP[1]!), tensor(eye(2), s)), 469)),
    Em = sigmaM.map((s) => scale(mul(tensor(sigmaM[1]!, sigmaM[1]!), tensor(eye(2), s)), -469));
  const Gp = ref.certificate.plusResidue,
    Gm = ref.certificate.minusResidue;
  const mapped = (G: M, H: M, sigma: M[]) =>
      sigma.map((s) => mul(mul(G, tensor(s, eye(4))), trans(H))),
    Mp = mapped(Gp, Gm, sigmaP),
    Mm = mapped(Gm, Gp, sigmaM),
    e = basis.certificate.inputPlaneCross,
    T = basis.certificate.pauliTransfer,
    tau = T.map((row) => row[2]!),
    axes = Array.from({ length: 3 }, (_, j) => (j === axis ? 1 : 0)),
    h = [
      mod(axes[1]! * tau[2]! - axes[2]! * tau[1]!),
      mod(axes[2]! * tau[0]! - axes[0]! * tau[2]!),
      mod(axes[0]! * tau[1]! - axes[1]! * tau[0]!),
    ];
  function interpolation(values: number[]) {
    const n = values.length,
      out = Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let q = [1],
        den = 1;
      for (let j = 0; j < n; j++)
        if (i !== j) {
          const z = Array<number>(q.length + 1).fill(0);
          for (const [k, x] of q.entries()) {
            z[k] = mod(z[k]! - j * x);
            z[k + 1] = mod(z[k + 1]! + x);
          }
          q = z;
          den = mod(den * (i - j));
        }
      const s = mod(values[i]! * inv(den));
      q.forEach((x, j) => {
        out[j] = mod(out[j]! + s * x);
      });
    }
    return out;
  }
  const evalPoly = (x: number[], t: number) => x.reduceRight((z, v) => mod(z * t + v), 0);
  function N(A: M, E: M[], Ec: M[]) {
    return E.map((B) => {
      const W = mul(mul(trans(A), B), A);
      return Ec.map((C) => mod(inv(4) * tr(mul(trans(C), W))));
    });
  }
  function F(A: M, B: M) {
    const np = N(A, Ep, Em),
      nm = N(B, Em, Ep),
      dplus = subtract(mul(np, trans(nm)), mul(trans(nm), np)),
      dminus = subtract(mul(nm, trans(np)), mul(trans(np), nm));
    return det3(scale(combine(dplus, dminus), inv(2)));
  }
  function point(lambda: number) {
    const x = e.map((z, j) => mod(lambdaOnE ? lambda * z + h[j]! : z + lambda * h[j]!)),
      O = (M: M[]) =>
        M[0]!.map((row, i) =>
          row.map((z, j) => mod(x[0]! * z + x[1]! * M[1]![i]![j]! + x[2]! * M[2]![i]![j]!)),
        ),
      op = O(Mp),
      om = O(Mm),
      H = op.slice(0, 4).map((row) => row.slice(0, 4)),
      Kp = op.slice(4).map((row) => row.slice(0, 4)),
      Km = om.slice(4).map((row) => row.slice(0, 4)),
      Dp = mul(trans(Km), Kp),
      Dm = mul(trans(Kp), Km),
      s = mod(inv(2) * tr(Dp)),
      q = mod(inv(2) * s * s - inv(4) * tr(mul(Dp, Dp))),
      B = tr(mul(mul(H, H), H));
    if (s !== mod(inv(2) * tr(Dm)) || q !== mod(inv(2) * s * s - inv(4) * tr(mul(Dm, Dm))))
      throw new Error('Conjugation-paired real invariant mismatch');
    const f = (r: number) =>
        F(
          mul(Kp, subtract(scale(eye(4), mod(s + r)), Dp)),
          mul(Km, subtract(scale(eye(4), mod(s + r)), Dm)),
        ),
      coeff = interpolation(Array.from({ length: 13 }, (_, r) => f(r)));
    if (evalPoly(coeff, 13) !== f(13))
      throw new Error('Degree-12 F polynomial interpolation failed');
    let P0 = 0,
      P1 = 0;
    for (const [j, c] of coeff.entries()) {
      const z = mod(c * pow(q, Math.floor(j / 2)));
      if (j % 2 === 0) P0 = mod(P0 + z);
      else P1 = mod(P1 + z);
    }
    return { B, q, Z: mod(P0 * P0 - q * P1 * P1) };
  }
  const samples = Array.from({ length: 73 }, (_, lambda) => point(lambda)),
    B = interpolation(samples.slice(0, 4).map((x) => x.B)),
    Z = interpolation(samples.map((x) => x.Z)),
    Q = interpolation(samples.slice(0, 5).map((x) => x.q)),
    extra = point(73);
  if (
    evalPoly(B, 73) !== extra.B ||
    evalPoly(Z, 73) !== extra.Z ||
    evalPoly(Q, 73) !== extra.q ||
    samples.some((v, i) => evalPoly(B, i) !== v.B)
  )
    throw new Error('Balanced cubic or degree-72 symmetry interpolation failed');
  return {
    referenceDigest: ref.certificate.modelDigest,
    basisTraceDigest: basis.certificate.modelDigest,
    B,
    Z,
    Q,
  };
}
export function certifyCzzdModularOutputSymmetryReference(maxReferenceTransitions: number) {
  const scope = 'fixed-CZZD-modular-output-symmetry-endpoint-resultant-reference' as const,
    point = buildCzzdModularEndpointPolynomials(maxReferenceTransitions, 1, true);
  if (point === null)
    return { status: 'basis-reference-withheld' as const, scope, certificate: null };
  const { B, Z } = point,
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
  const remainder = [...Z];
  while (remainder.length > 3) {
    const j = remainder.length - 4,
      f = mod(remainder.at(-1)! * inv(B[3]!));
    for (let k = 0; k < 4; k++) remainder[j + k] = mod(remainder[j + k]! - f * B[k]!);
    remainder.pop();
  }
  const b = certifyCzzdHomogeneousModularResultant({ first: B, second: remainder }),
    deltaP = mod(pow(B[3]!, 70) * b.certificate.resultant);
  if (
    JSON.stringify(B) !== JSON.stringify([676, 956, 979, 349]) ||
    JSON.stringify(remainder) !== JSON.stringify([924, 465, 968]) ||
    b.certificate.resultant !== 247 ||
    deltaP !== 649
  )
    throw new Error('Delta_P modular value differs from Lemma C.4');
  return {
    status: 'reproduced-DeltaP-residue' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([point.referenceDigest, point.basisTraceDigest, B, Z, remainder, deltaP]),
        )
        .digest('hex'),
      referenceDigest: point.referenceDigest,
      basisTraceDigest: point.basisTraceDigest,
      balancedCubic: B,
      symmetryPolynomial: Z,
      declaredSymmetryDegree: 72,
      symmetryRemainder: remainder,
      reducedResultant: b.certificate.resultant,
      restorationLeadingPower: 70,
      deltaP,
      coordinateOutputEndpointResultantNonzero: true as const,
      fullBasisSearchEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
