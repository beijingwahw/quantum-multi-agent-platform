import { createHash } from 'node:crypto';
import type {
  certifyCzzdHomogeneousModularResultant,
  CzzdHomogeneousModularResultantRequest,
} from './czzd-homogeneous-modular-resultant.js';
export type CzzdHomogeneousResultantReport = ReturnType<
  typeof certifyCzzdHomogeneousModularResultant
>;
/** Replay the exact Sylvester determinant with subset DP (no division), and
 * independently check the common-root predicate with affine polynomial gcd
 * plus the explicit projective infinity direction. */
export function verifyCzzdHomogeneousModularResultant(
  input: CzzdHomogeneousModularResultantRequest,
  claimed: CzzdHomogeneousResultantReport,
  maxTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-division-free-resultant-and-projective-affine-gcd-replay' as const,
    prime = 1009,
    mod = (x: number) => ((x % prime) + prime) % prime;
  if (
    !Number.isSafeInteger(maxTransitions) ||
    maxTransitions < 1 ||
    maxTransitions > 1_000_000 ||
    [r.first, r.second].some(
      (x) =>
        x.length < 2 ||
        x.length > 9 ||
        x.some((v) => !Number.isSafeInteger(v) || v < 0 || v >= prime),
    )
  )
    throw new RangeError('Invalid modular resultant replay');
  const d = r.first.length - 1,
    m = r.second.length - 1,
    n = d + m,
    rows = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) =>
        i < m ? (r.first[j - i] ?? 0) : (r.second[j - (i - m)] ?? 0),
      ),
    ),
    dp = Array<number>(2 ** n).fill(0);
  dp[0] = 1;
  let transitions = 0;
  for (let mask = 0; mask < 2 ** n - 1; mask++) {
    const row = mask.toString(2).replace(/0/g, '').length;
    for (let j = 0; j < n; j++)
      if ((mask & (1 << j)) === 0) {
        if (transitions === maxTransitions)
          return {
            status: 'determinant-replay-budget-exhausted' as const,
            scope,
            certificate: null,
          };
        transitions++;
        const s = (mask >> (j + 1)).toString(2).replace(/0/g, '').length % 2 === 0 ? 1 : -1,
          next = mask | (1 << j);
        dp[next] = mod(dp[next]! + s * dp[mask]! * rows[row]![j]!);
      }
  }
  const det = dp.at(-1)!,
    trim = (x: readonly number[]) => {
      const z = [...x];
      while (z.at(-1) === 0) z.pop();
      return z;
    },
    inv = (x: number) => {
      let t = 1,
        v = x;
      for (let e = prime - 2; e > 0; e = Math.floor(e / 2)) {
        if (e % 2) t = mod(t * v);
        v = mod(v * v);
      }
      return t;
    };
  function remainder(A: readonly number[], B: readonly number[]) {
    const x = trim(A),
      b = trim(B);
    if (b.length === 0) throw new Error('Zero polynomial divisor');
    const inverse = inv(b.at(-1)!);
    while (x.length >= b.length) {
      const k = x.length - b.length,
        f = mod(x.at(-1)! * inverse);
      for (let i = 0; i < b.length; i++) x[k + i] = mod(x[k + i]! - f * b[i]!);
      while (x.at(-1) === 0) x.pop();
    }
    return x;
  }
  let u = trim(r.first),
    v = trim(r.second);
  while (v.length > 0) {
    const z = remainder(u, v);
    u = v;
    v = z;
  }
  const infinity = r.first[d] === 0 && r.second[m] === 0,
    zeroForm = r.first.every((x) => x === 0) || r.second.every((x) => x === 0),
    common = zeroForm || infinity || u.length > 1;
  if (common !== (det === 0))
    throw new Error('Independent projective gcd and Sylvester determinant disagree');
  const expected = {
    modelDigest: createHash('sha256')
      .update(JSON.stringify([prime, r.first, r.second]))
      .digest('hex'),
    prime,
    firstDegree: d,
    secondDegree: m,
    sylvesterOrder: n,
    resultant: det,
    commonProjectiveRootOverAlgebraicClosure: common,
    sharedInfinityRoot: infinity,
    declaredDegreesRetained: true,
    basisSystemRegularityEstablished: false,
  };
  if (JSON.stringify(p.certificate) !== JSON.stringify(expected))
    return {
      status: 'proof-mismatch' as const,
      scope,
      reason: 'transmitted resultant or projective predicate differs',
      certificate: null,
    };
  return {
    status: 'verified-finite-field-homogeneous-resultant' as const,
    scope,
    certificate: {
      modelDigest: expected.modelDigest,
      resultant: det,
      commonProjectiveRoot: common,
      transitions,
      affineGcdDegree: u.length - 1,
      sharedInfinityRoot: infinity,
      basisSystemRegularityEstablished: false as const,
    },
  };
}
