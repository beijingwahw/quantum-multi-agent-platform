import { createHash } from 'node:crypto';
/** Reproduce the fixed finite-field numerical certificate (C.5)–(C.7)
 * of arXiv:2612.47042v1. This tests all 256 sign masks exactly, but not
 * the distinct-root and basis regularity conditions in Appendix C.2. */
export function certifyCzzdModularRegularityReference() {
  const prime = 1009,
    root = 469,
    mod = (x: number) => ((x % prime) + prime) % prime;
  const pow = (x: number, n: number) => {
    let z = 1;
    for (let k = n; k > 0; k = Math.floor(k / 2)) {
      if (k % 2) z = mod(z * x);
      x = mod(x * x);
    }
    return z;
  };
  const inv = (x: number) => {
    if (mod(x) === 0) throw new Error('Zero finite-field inverse');
    return pow(x, prime - 2);
  };
  const I = (): number[][] =>
      Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => (i === j ? 1 : 0))),
    mul = (A: number[][], B: number[][]) =>
      A.map((row) =>
        Array.from({ length: 8 }, (_, j) => row.reduce((s, x, k) => mod(s + x * B[k]![j]!), 0)),
      ),
    transpose = (A: number[][]) => Array.from({ length: 8 }, (_, i) => A.map((row) => row[i]!));
  function det(input: number[][]) {
    const M = input.map((row) => [...row]);
    let d = 1;
    for (let k = 0; k < M.length; k++) {
      const pivot = M.findIndex((row, i) => i >= k && row[k] !== 0);
      if (pivot < 0) return 0;
      if (pivot !== k) {
        [M[k], M[pivot]] = [M[pivot]!, M[k]!];
        d = mod(-d);
      }
      const p = M[k]![k]!;
      d = mod(d * p);
      for (let i = k + 1; i < M.length; i++) {
        const c = mod(M[i]![k]! * inv(p));
        for (let j = k; j < M.length; j++) M[i]![j] = mod(M[i]![j]! - c * M[k]![j]!);
      }
    }
    return d;
  }
  const vectors = [
    ['-i', '-i', '1', 'i', '-i', '-i', 'i', '-i'],
    ['i', '-1', '-1', 'i', '-1', '1', 'i', '-1'],
    ['i', '1', '1', 'i', '-i', '1', 'i', '-i'],
    ['i', '-1', '-i', '-i', 'i', '1', '1', '1'],
  ];
  const evaluate = (s: string, i: number) =>
    s === 'i' ? i : s === '-i' ? mod(-i) : mod(Number(s));
  function reflect(embed: number) {
    let V = I();
    for (const v of vectors) {
      const x = v.map((s) => evaluate(s, embed)),
        y = v.map((s) => evaluate(s, mod(-embed))),
        R = I().map((row, i) => row.map((z, j) => mod(z - x[i]! * y[j]! * inv(4))));
      V = mul(R, V);
    }
    return V;
  }
  if (mod(root * root + 1) !== 0 || mod(192 * 247) !== 1 || pow(192, 8) !== 1 || pow(247, 8) !== 1)
    throw new Error('Fixed residue root or scalar invariant failed');
  const Gplus = reflect(root).map((row) => row.map((x) => mod(192 * x))),
    Gminus = reflect(mod(-root)).map((row) => row.map((x) => mod(247 * x))),
    paired = mul(Gplus, transpose(Gminus));
  if (JSON.stringify(paired) !== JSON.stringify(I()) || det(Gplus) !== 1 || det(Gminus) !== 1)
    throw new Error('Paired special-unitary residue invariant failed');
  const rows: Array<{
    mask: number;
    plusDeterminant: number;
    minusDeterminant: number;
    signDeterminant: number;
  }> = [];
  let product = 1;
  for (let mask = 0; mask < 256; mask++) {
    const signs = Array.from({ length: 8 }, (_, i) => ((mask & (1 << i)) === 0 ? 1 : -1)),
      signDet = signs.reduce<number>((z, s) => z * s, 1),
      signed = (G: number[][]) =>
        G.map((row, i) => row.map((x, j) => mod(signs[i]! * x + (i === j ? 1 : 0)))),
      plus = det(signed(Gplus)),
      minus = det(signed(Gminus));
    if (plus === 0 || minus === 0 || minus !== mod(signDet * plus))
      throw new Error('Signed finite-field nonzero determinant certificate failed');
    product = mod(product * plus);
    rows.push({ mask, plusDeterminant: plus, minusDeterminant: minus, signDeterminant: signDet });
  }
  if (product !== 553) throw new Error('Fixed signed determinant product differs from Eq. C.7');
  return {
    status: 'reproduced-fixed-modular-signed-inverse-certificate' as const,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([prime, root, Gplus, Gminus, rows]))
        .digest('hex'),
      prime,
      imaginaryRoot: root,
      plusResidue: Gplus,
      minusResidue: Gminus,
      pairedTransposeIdentity: true as const,
      determinantsOne: true as const,
      signMasks: rows,
      positiveDeterminantProduct: product,
      allSignedInversesExist: true as const,
      basisCubicRegularityEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
