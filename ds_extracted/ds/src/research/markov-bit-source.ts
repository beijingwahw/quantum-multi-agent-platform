import { createHash } from 'node:crypto';
/** Exact probability reference for a declared time-inhomogeneous binary
 * Markov model, motivated by the simulated memory/Toeplitz study
 * arXiv:2612.40449v1. It neither estimates unknown physical entropy nor
 * certifies cryptographic extraction or source independence. */
export interface BinaryProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface BinaryMarkovTransition {
  readonly givenZero: BinaryProbability;
  readonly givenOne: BinaryProbability;
}
export interface BinaryMarkovRequest {
  readonly contextId: string;
  readonly initialOne: BinaryProbability;
  readonly transitions: readonly BinaryMarkovTransition[];
  readonly maxIntegerBits: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function fraction(p: bigint, q: bigint) {
  const g = gcd(p, q);
  return { numerator: (p / g).toString(), denominator: (q / g).toString() };
}
function model(r: BinaryMarkovRequest) {
  const { contextId, initialOne, transitions, maxIntegerBits } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(transitions) ||
    transitions.length > 2047 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384
  )
    throw new RangeError('Invalid bounded binary Markov source');
  const parse = (x: BinaryProbability) => {
    if (
      !Number.isSafeInteger(x.numerator) ||
      !Number.isSafeInteger(x.denominator) ||
      x.numerator < 0 ||
      x.denominator < 1 ||
      x.numerator > x.denominator
    )
      throw new RangeError('Invalid binary source probability');
    const p = BigInt(x.numerator),
      q = BigInt(x.denominator),
      g = gcd(p, q);
    return { p: p / g, q: q / g };
  };
  const start = parse(initialOne),
    rows = transitions.map((t) => {
      const a = parse(t.givenZero),
        b = parse(t.givenOne),
        q = (a.q / gcd(a.q, b.q)) * b.q,
        p0 = a.p * (q / a.q),
        p1 = b.p * (q / b.q);
      return { q, onZero: [q - p0, p0] as const, onOne: [q - p1, p1] as const };
    });
  let denominator = start.q;
  for (const row of rows) {
    denominator *= row.q;
    if (denominator.toString(2).length > maxIntegerBits)
      throw new RangeError('Binary Markov integer budget exceeded');
  }
  if (denominator.toString(2).length > maxIntegerBits)
    throw new RangeError('Binary Markov integer budget exceeded');
  const contextDigest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        fraction(start.p, start.q),
        rows.map((t) => [fraction(t.onZero[1], t.q), fraction(t.onOne[1], t.q)]),
      ]),
    )
    .digest('hex');
  return { start, rows, denominator, contextDigest, n: rows.length + 1 };
}
const logInteger = (v: bigint) => {
  const shift = Math.max(0, v.toString(2).length - 53);
  return Math.log2(Number(v >> BigInt(shift))) + shift;
};
export function evaluateBinaryMarkovEntropy(r: BinaryMarkovRequest) {
  const { start, rows, denominator, contextDigest, n } = model(r);
  let best = [start.q - start.p, start.p],
    mass = best.slice(),
    d = start.q;
  const back: number[][] = [];
  for (const t of rows) {
    const next = [0n, 0n],
      parent = [0, 0],
      updated = [0n, 0n];
    for (let b = 0; b < 2; b++) {
      const x = best[0]! * t.onZero[b]!,
        y = best[1]! * t.onOne[b]!;
      next[b] = x >= y ? x : y;
      parent[b] = x >= y ? 0 : 1;
      updated[b] = mass[0]! * t.onZero[b]! + mass[1]! * t.onOne[b]!;
    }
    back.push(parent);
    best = next;
    mass = updated;
    d *= t.q;
  }
  const finalBit = best[0]! >= best[1]! ? 0 : 1,
    maximum = best[finalBit]!;
  const path = [finalBit];
  let b = finalBit;
  for (let i = back.length - 1; i >= 0; i--) {
    b = back[i]![b]!;
    path.push(b);
  }
  path.reverse();
  let replay = path[0] === 0 ? start.q - start.p : start.p;
  for (let i = 0; i < rows.length; i++)
    replay *= path[i] === 0 ? rows[i]!.onZero[path[i + 1]!]! : rows[i]!.onOne[path[i + 1]!]!;
  if (replay !== maximum || d !== denominator || mass[0]! + mass[1]! !== denominator)
    throw new Error('Exact Markov path replay failed');
  const finalMarginalMax = mass[0]! >= mass[1]! ? mass[0]! : mass[1]!;
  const marginalEntropyBits = Math.max(0, logInteger(denominator) - logInteger(finalMarginalMax));
  let whole = denominator.toString(2).length - maximum.toString(2).length;
  if (maximum << BigInt(whole) > denominator) whole--;
  return {
    contextDigest,
    blockLength: n,
    maximumPath: path.join(''),
    maximumBlockProbability: fraction(maximum, denominator),
    blockMinEntropyBitsApprox: Math.max(0, logInteger(denominator) - logInteger(maximum)),
    blockMinEntropyWholeBitLowerBound: whole,
    finalMarginalOne: fraction(mass[1]!, denominator),
    finalMarginalMinEntropyBitsApprox: marginalEntropyBits,
    scope: 'exact-declared-binary-markov-block-model' as const,
    physicalRandomnessCertified: false as const,
  };
}
export interface ToeplitzMarkovRequest extends BinaryMarkovRequest {
  readonly outputBits: number;
  /** Fixed declared seed, row i column j = seed[n-1-j+i]. */
  readonly seedBits: string;
  readonly maxWork: number;
}
export function evaluateToeplitzMarkovProjection(r: ToeplitzMarkovRequest) {
  const { start, rows, denominator, contextDigest, n } = model(r),
    { outputBits: m, seedBits, maxWork } = r;
  if (
    n > 16 ||
    !Number.isSafeInteger(m) ||
    m < 1 ||
    m > n ||
    typeof seedBits !== 'string' ||
    seedBits.length !== n + m - 1 ||
    /[^01]/.test(seedBits) ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000
  )
    throw new RangeError('Invalid bounded fixed Toeplitz projection');
  const columns = Array.from({ length: n }, (_, j) =>
    Array.from({ length: m }, (_, i) => (seedBits[n - 1 - j + i] === '1' ? 1 << i : 0)).reduce(
      (a, b) => a | b,
      0,
    ),
  );
  const mass = Array<bigint>(1 << m).fill(0n);
  const digest = createHash('sha256')
    .update(JSON.stringify([contextDigest, m, seedBits]))
    .digest('hex');
  let work = 0,
    exhausted = false;
  function visit(i: number, b: number, p: bigint, out: number) {
    if (p === 0n || exhausted) return;
    if (work === maxWork) {
      exhausted = true;
      return;
    }
    work++;
    if (i === n) {
      mass[out]! += p;
      return;
    }
    const row = rows[i - 1]!,
      transition = b === 0 ? row.onZero : row.onOne;
    visit(i + 1, 0, p * transition[0], out);
    visit(i + 1, 1, p * transition[1], out ^ columns[i]!);
  }
  const scope = 'exact-fixed-seed-projection-under-declared-markov-model' as const;
  if ((2n * BigInt(mass.length) * denominator).toString(2).length > r.maxIntegerBits)
    exhausted = true;
  if (!exhausted) {
    visit(1, 0, start.q - start.p, 0);
    visit(1, 1, start.p, columns[0]!);
  }
  if (exhausted)
    return {
      status: 'budget-exceeded' as const,
      contextDigest: digest,
      scope,
      work,
      outputDistribution: null,
      totalVariation: null,
      maximumOutputProbability: null,
      cryptographicExtractionCertified: false as const,
    };
  if (mass.reduce((a, b) => a + b, 0n) !== denominator)
    throw new Error('Toeplitz projection mass mismatch');
  const D = BigInt(mass.length),
    tvNum = mass.reduce((s, p) => {
      const d = p * D - denominator;
      return s + (d < 0n ? -d : d);
    }, 0n),
    maximum = mass.reduce((a, b) => (a > b ? a : b), 0n);
  return {
    status: 'evaluated' as const,
    contextDigest: digest,
    scope,
    work,
    outputDistribution: mass.map((v, i) => ({
      bits: Array.from({ length: m }, (_, q) => String((i >> q) & 1)).join(''),
      probability: fraction(v, denominator),
    })),
    totalVariation: fraction(tvNum, 2n * D * denominator),
    maximumOutputProbability: fraction(maximum, denominator),
    cryptographicExtractionCertified: false as const,
  };
}
