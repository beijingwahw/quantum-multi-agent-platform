import { createHash } from 'node:crypto';
export interface CzzdHomogeneousModularResultantRequest {
  readonly first: readonly number[];
  readonly second: readonly number[];
}
const prime = 1009,
  mod = (x: number) => ((x % prime) + prime) % prime;
function pow(x: number, n: number) {
  let z = 1;
  for (; n > 0; n = Math.floor(n / 2)) {
    if (n % 2) z = mod(z * x);
    x = mod(x * x);
  }
  return z;
}
const check = (x: readonly number[]) => {
  if (
    x.length < 2 ||
    x.length > 9 ||
    x.some((v) => !Number.isSafeInteger(v) || v < 0 || v >= prime)
  )
    throw new RangeError('Invalid homogeneous finite-field coefficient vector');
};
/** Lemma C.2, arXiv:2612.47042v1. Keep declared homogeneous degree even
 * when leading affine coefficients are zero; the infinity direction [0:1]
 * is a real part of the projective common-root decision. */
export function certifyCzzdHomogeneousModularResultant(
  input: CzzdHomogeneousModularResultantRequest,
) {
  const r = structuredClone(input);
  check(r.first);
  check(r.second);
  const d = r.first.length - 1,
    m = r.second.length - 1,
    n = d + m,
    A = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < m; i++)
    r.first.forEach((x, j) => {
      A[i]![i + j] = x;
    });
  for (let i = 0; i < d; i++)
    r.second.forEach((x, j) => {
      A[m + i]![i + j] = x;
    });
  let det = 1;
  for (let k = 0; k < n; k++) {
    const pivot = A.findIndex((row, i) => i >= k && row[k] !== 0);
    if (pivot < 0) {
      det = 0;
      break;
    }
    if (pivot !== k) {
      [A[k], A[pivot]] = [A[pivot]!, A[k]!];
      det = mod(-det);
    }
    const p = A[k]![k]!;
    det = mod(det * p);
    const inv = pow(p, prime - 2);
    for (let i = k + 1; i < n; i++) {
      const f = mod(A[i]![k]! * inv);
      for (let j = k; j < n; j++) A[i]![j] = mod(A[i]![j]! - f * A[k]![j]!);
    }
  }
  return {
    status: 'certified-finite-field-homogeneous-resultant' as const,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([prime, r.first, r.second]))
        .digest('hex'),
      prime,
      firstDegree: d,
      secondDegree: m,
      sylvesterOrder: n,
      resultant: det,
      commonProjectiveRootOverAlgebraicClosure: det === 0,
      sharedInfinityRoot: r.first[d] === 0 && r.second[m] === 0,
      declaredDegreesRetained: true as const,
      basisSystemRegularityEstablished: false as const,
    },
  };
}
/** Homogeneous repeated-root test via the resultant of the two partial
 * derivatives. Characteristic 1009 exceeds every admitted degree. */
export function certifyCzzdHomogeneousModularSquareFree(coefficients: readonly number[]) {
  const f = structuredClone(coefficients);
  check(f);
  const d = f.length - 1;
  if (f.every((x) => x === 0))
    return { status: 'zero-homogeneous-form' as const, certificate: null };
  if (d === 1)
    return {
      status: 'certified-projectively-square-free' as const,
      certificate: { degree: d, partialResultant: null, repeatedProjectiveRoot: false },
    };
  const da = f.slice(0, d).map((x, j) => mod((d - j) * x)),
    db = f.slice(1).map((x, j) => mod((j + 1) * x)),
    proof = certifyCzzdHomogeneousModularResultant({ first: da, second: db });
  return {
    status: proof.certificate.commonProjectiveRootOverAlgebraicClosure
      ? ('repeated-projective-root' as const)
      : ('certified-projectively-square-free' as const),
    certificate: {
      degree: d,
      partialResultant: proof,
      repeatedProjectiveRoot: proof.certificate.commonProjectiveRootOverAlgebraicClosure,
    },
  };
}
