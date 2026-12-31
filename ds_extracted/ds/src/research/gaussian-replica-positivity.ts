import { createHash } from 'node:crypto';
import { integerSymmetricInertia } from '../utils/rational-inertia.js';
/** Exact replay of sufficient Gaussian three-positivity witnesses in
 * arXiv:2612.39863v1 Eqs.23–26. Failure to supply valid witnesses is not
 * a proof that no witnesses exist, and interacting positivity is distinct. */
export interface RationalReplicaMatrix {
  readonly numerators: ReadonlyArray<readonly number[]>;
  readonly denominator: number;
}
export interface ReplicaTripleWitness {
  /** Indices 0=A,1=B,2=C,3=exterior identity; strictly increasing. */
  readonly regions: readonly [number, number, number];
  readonly U: RationalReplicaMatrix;
  readonly V: RationalReplicaMatrix;
  readonly W: RationalReplicaMatrix;
  /** Lower bound on symmetric-part eigenvalues, in the same units as W. */
  readonly muNumerator: number;
  readonly muDenominator: number;
}
export interface GaussianReplicaPositivityRequest {
  readonly contextId: string;
  /** Signed, one-based images of replica basis columns. */
  readonly regionalPermutations: readonly [readonly number[], readonly number[], readonly number[]];
  readonly witnesses: readonly ReplicaTripleWitness[];
}
type M = bigint[][];
const isArray = (x: unknown): boolean => Array.isArray(x);
const matrix = (n: number, fn: (i: number, j: number) => bigint): M =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => fn(i, j)));
const transpose = (m: M) => matrix(m.length, (i, j) => m[j]![i]!);
const mul = (a: M, b: M) =>
  matrix(a.length, (i, j) => a[i]!.reduce((s, v, k) => s + v * b[k]![j]!, 0n));
export function certifyGaussianReplicaPositivity(r: GaussianReplicaPositivityRequest) {
  const raw: unknown = r.regionalPermutations;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !isArray(raw) ||
    Array.from(r.regionalPermutations).length !== 3 ||
    !isArray(r.witnesses) ||
    r.witnesses.length !== 4
  )
    throw new RangeError('Expected three regional permutations and four triple witnesses');
  const first: unknown = r.regionalPermutations[0];
  if (!Array.isArray(first)) throw new RangeError('Invalid signed replica permutation');
  const n = first.length;
  if (!Number.isSafeInteger(n) || n < 1 || n > 24)
    throw new RangeError('Invalid bounded replica dimension');
  const permutations = Array.from(r.regionalPermutations, (p) => {
    if (
      !isArray(p) ||
      p.length !== n ||
      !Array.from(p).every((v) => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= n) ||
      new Set(p.map(Math.abs)).size !== n
    )
      throw new RangeError('Invalid signed replica permutation');
    return matrix(n, (i, j) => (Math.abs(p[j]!) === i + 1 ? BigInt(Math.sign(p[j]!)) : 0n));
  });
  permutations.push(matrix(n, (i, j) => (i === j ? 1n : 0n)));
  const triples = ['0,1,2', '0,1,3', '0,2,3', '1,2,3'];
  const seen = new Set<string>();
  const parse = (p: RationalReplicaMatrix) => {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(p.denominator) ||
      p.denominator <= 0 ||
      !isArray(p.numerators) ||
      p.numerators.length !== n
    )
      throw new RangeError('Invalid rational replica matrix');
    const a = Array.from(p.numerators, (row) => {
      if (!isArray(row) || row.length !== n || !Array.from(row).every(Number.isSafeInteger))
        throw new RangeError('Invalid replica matrix row');
      return Array.from(row, BigInt);
    });
    return { a, d: BigInt(p.denominator) };
  };
  const reports = Array.from(r.witnesses, (w) => {
    const raw: unknown = w;
    if (raw === null || typeof raw !== 'object' || !isArray(w.regions))
      throw new RangeError('Invalid triple witness');
    const key = w.regions.join(',');
    if (!triples.includes(key) || seen.has(key))
      throw new RangeError('Missing, duplicated or unordered triple witness');
    seen.add(key);
    const U = parse(w.U),
      V = parse(w.V),
      W = parse(w.W);
    if (
      !Number.isSafeInteger(w.muNumerator) ||
      !Number.isSafeInteger(w.muDenominator) ||
      w.muNumerator <= 0 ||
      w.muDenominator <= 0
    )
      throw new RangeError('Invalid strictly positive mu margin');
    const muN = BigInt(w.muNumerator),
      muD = BigInt(w.muDenominator);
    const orthogonal = (m: { a: M; d: bigint }) =>
      mul(m.a, transpose(m.a)).every((row, i) =>
        row.every((v, j) => v === (i === j ? m.d * m.d : 0n)),
      );
    const uvValid = orthogonal(U) && orthogonal(V);
    const checks = Array.from(w.regions, (k) => {
      const p = permutations[k]!;
      const transform = mul(mul(U.a, p), transpose(V.a));
      const real =
        uvValid && transform.every((row, i) => row.every((v, j) => v === U.d * V.d * p[j]![i]!));
      const z = mul(W.a, p);
      const margin = matrix(
        n,
        (i, j) => muD * (z[i]![j]! + z[j]![i]!) - (i === j ? 2n * muN * W.d : 0n),
      );
      const inertia = integerSymmetricInertia(margin);
      return { region: k, realityWitness: real, symmetricPartMargin: inertia.negative === 0 };
    });
    const frobeniusSquare = W.a.flat().reduce((s, v) => s + v * v, 0n);
    const valid = checks.every((c) => c.realityWitness && c.symmetricPartMargin);
    return {
      regions: Array.from(w.regions),
      valid,
      checks,
      squaredSingularValueLowerBound: valid
        ? {
            numerator: (muN * muN * W.d * W.d).toString(),
            denominator: (muD * muD * frobeniusSquare).toString(),
          }
        : null,
    };
  });
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          regionalPermutations: r.regionalPermutations,
          witnesses: r.witnesses,
        }),
      )
      .digest('hex'),
    replicas: n,
    triples: reports,
    gaussianThreePositivity: reports.every((p) => p.valid)
      ? ('certified' as const)
      : ('witness-not-certified' as const),
    interactingThreePositivity: 'not-assessed' as const,
  };
}
