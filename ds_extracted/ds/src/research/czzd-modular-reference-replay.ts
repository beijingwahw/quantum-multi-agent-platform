import { createHash } from 'node:crypto';
import type { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
export type CzzdModularReferenceReport = ReturnType<typeof certifyCzzdModularRegularityReference>;
/** Independent replay of C.5–C.7 using rank-one reflection updates and a
 * division-free subset determinant dynamic program, rather than Gaussian
 * elimination. Every sign pattern is replayed in both embeddings. */
export function verifyCzzdModularRegularityReference(
  claimed: CzzdModularReferenceReport,
  maxDeterminantTransitions: number,
) {
  const p = structuredClone(claimed),
    scope =
      'independent-rank-one-reflection-and-subset-determinant-modular-certificate-replay' as const,
    prime = 1009,
    root = 469,
    mod = (x: number) => ((x % prime) + prime) % prime;
  if (
    !Number.isSafeInteger(maxDeterminantTransitions) ||
    maxDeterminantTransitions < 1 ||
    maxDeterminantTransitions > 2_000_000
  )
    throw new RangeError('Invalid modular determinant replay budget');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  // Real/imaginary pairs, separately reconstructed from the four paper vectors.
  const v = [
    [
      [0, -1],
      [0, -1],
      [1, 0],
      [0, 1],
      [0, -1],
      [0, -1],
      [0, 1],
      [0, -1],
    ],
    [
      [0, 1],
      [-1, 0],
      [-1, 0],
      [0, 1],
      [-1, 0],
      [1, 0],
      [0, 1],
      [-1, 0],
    ],
    [
      [0, 1],
      [1, 0],
      [1, 0],
      [0, 1],
      [0, -1],
      [1, 0],
      [0, 1],
      [0, -1],
    ],
    [
      [0, 1],
      [-1, 0],
      [0, -1],
      [0, -1],
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
    ],
  ];
  const I = (): number[][] =>
    Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => (i === j ? 1 : 0)));
  function rankOne(embed: number) {
    let V = I();
    for (const row of v) {
      const left = row.map(([a, b]) => mod(a! + embed * b!)),
        right = row.map(([a, b]) => mod(a! - embed * b!)),
        dot = Array.from({ length: 8 }, (_, j) =>
          right.reduce((z, x, k) => mod(z + x * V[k]![j]!), 0),
        );
      V = V.map((old, i) => old.map((x, j) => mod(x - 757 * left[i]! * dot[j]!)));
    }
    return V;
  }
  // 4 * 757 = 1 modulo 1009.
  if (mod(4 * 757) !== 1 || mod(root * root + 1) !== 0)
    return mismatch('invalid modular constants');
  const plus = rankOne(root).map((row) => row.map((x) => mod(192 * x))),
    minus = rankOne(-root).map((row) => row.map((x) => mod(247 * x)));
  if (
    plus.some((row, i) =>
      minus.some(
        (other, j) => row.reduce((z, x, k) => mod(z + x * other[k]!), 0) !== (i === j ? 1 : 0),
      ),
    )
  )
    return mismatch('paired residue transpose identity');
  let transitions = 0;
  class Exhausted extends Error {}
  function det(M: number[][]) {
    const dp = Array<number>(256).fill(0);
    dp[0] = 1;
    for (let m = 0; m < 255; m++) {
      const row = m.toString(2).replace(/0/g, '').length;
      for (let j = 0; j < 8; j++)
        if ((m & (1 << j)) === 0) {
          if (transitions === maxDeterminantTransitions) throw new Exhausted();
          transitions++;
          const inversions = (m >> (j + 1)).toString(2).replace(/0/g, '').length,
            sign = inversions % 2 === 0 ? 1 : -1,
            n = m | (1 << j);
          dp[n] = mod(dp[n]! + sign * dp[m]! * M[row]![j]!);
        }
    }
    return dp[255]!;
  }
  const rows: Array<{
    mask: number;
    plusDeterminant: number;
    minusDeterminant: number;
    signDeterminant: number;
  }> = [];
  let product = 1;
  try {
    if (det(plus) !== 1 || det(minus) !== 1) return mismatch('paired determinants are not one');
    for (let m = 0; m < 256; m++) {
      const s = Array.from({ length: 8 }, (_, i) => ((m & (1 << i)) === 0 ? 1 : -1)),
        signDet = s.reduce<number>((z, x) => z * x, 1),
        signed = (M: number[][]) =>
          M.map((row, i) => row.map((x, j) => mod(s[i]! * x + (i === j ? 1 : 0)))),
        d1 = det(signed(plus)),
        d2 = det(signed(minus));
      if (d1 === 0 || d2 === 0 || d2 !== mod(signDet * d1))
        return mismatch('signed inverse determinant condition');
      product = mod(product * d1);
      rows.push({ mask: m, plusDeterminant: d1, minusDeterminant: d2, signDeterminant: signDet });
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'determinant-replay-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
  const expected = {
    modelDigest: createHash('sha256')
      .update(JSON.stringify([prime, root, plus, minus, rows]))
      .digest('hex'),
    prime,
    imaginaryRoot: root,
    plusResidue: plus,
    minusResidue: minus,
    pairedTransposeIdentity: true,
    determinantsOne: true,
    signMasks: rows,
    positiveDeterminantProduct: product,
    allSignedInversesExist: true,
    basisCubicRegularityEstablished: false,
    universalParameterSynthesisEstablished: false,
  };
  if (product !== 553 || JSON.stringify(p.certificate) !== JSON.stringify(expected))
    return mismatch('transmitted fixed residue or determinant census differs');
  return {
    status: 'verified-fixed-modular-signed-inverse-certificate' as const,
    scope,
    certificate: {
      modelDigest: expected.modelDigest,
      determinantTransitions: transitions,
      signMasks: rows.length,
      positiveDeterminantProduct: product,
      basisCubicRegularityEstablished: false as const,
    },
  };
}
