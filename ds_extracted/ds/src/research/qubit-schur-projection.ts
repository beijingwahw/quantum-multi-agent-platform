import { createHash } from 'node:crypto';
/** Exact finite two-row Schur distribution for a declared mixture of iid qubit spectra.
 * The latent spectrum is drawn once for the entire block, not independently at each site. */
export interface QubitSchurProjectionRequest {
  readonly contextId: string;
  readonly copies: number;
  readonly components: ReadonlyArray<{
    readonly id: string;
    readonly weightNumerator: number;
    readonly weightDenominator: number;
    readonly minorEigenvalueNumerator: number;
    readonly minorEigenvalueDenominator: number;
  }>;
  readonly maximumMinorRow: number;
  readonly maximumRetainedQubits: number;
  readonly maximumRejectedProbabilityNumerator: number;
  readonly maximumRejectedProbabilityDenominator: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n };
const one: F = { n: 1n, d: 1n };
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
export function evaluateQubitSchurProjection(r: QubitSchurProjectionRequest) {
  const n = r.copies;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(n) ||
    n > 4096 ||
    !isArray(r.components) ||
    r.components.length < 1 ||
    r.components.length > 256 ||
    !nonneg(r.maximumMinorRow) ||
    r.maximumMinorRow > Math.floor(n / 2) ||
    !nonneg(r.maximumRetainedQubits) ||
    r.maximumRetainedQubits > n ||
    !nonneg(r.maximumRejectedProbabilityNumerator) ||
    !pos(r.maximumRejectedProbabilityDenominator) ||
    r.maximumRejectedProbabilityNumerator > r.maximumRejectedProbabilityDenominator ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 262144 ||
    !pos(r.maxWork) ||
    r.maxWork > 10000000
  )
    throw new RangeError('Invalid bounded Schur projection');
  let work = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Schur work budget exhausted');
    work++;
  };
  const check = (x: bigint) => {
    if (x < 0n || x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Schur integer budget exhausted');
    return x;
  };
  function f(a: bigint, b: bigint): F {
    charge();
    if (b <= 0n) throw new RangeError('Invalid Schur rational');
    const g = gcd(a, b);
    return { n: check(a / g), d: check(b / g) };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const m = Math.floor(n / 2),
    multiplicity: bigint[] = [],
    ranks: bigint[] = [];
  let bin = 1n,
    prev = 0n,
    totalRank = 0n,
    retainedRank = 0n,
    selectedMinorRow = -1;
  const capacity = check(1n << BigInt(r.maximumRetainedQubits));
  for (let k = 0; k <= m; k++) {
    charge();
    const mult = check(bin - prev),
      rank = check(mult * BigInt(n - 2 * k + 1));
    multiplicity.push(mult);
    ranks.push(rank);
    totalRank = check(totalRank + rank);
    if (k <= r.maximumMinorRow && selectedMinorRow === k - 1 && retainedRank + rank <= capacity) {
      retainedRank += rank;
      selectedMinorRow = k;
    }
    prev = bin;
    bin = (bin * BigInt(n - k)) / BigInt(k + 1);
  }
  if (totalRank !== check(1n << BigInt(n))) throw new Error('Schur block dimension mismatch');
  let sumW = Z;
  const mixture = Array<F>(m + 1).fill(Z);
  const ids = new Set<string>();
  const components = [];
  for (const c of r.components) {
    const raw: unknown = c;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      ids.has(c.id) ||
      !nonneg(c.weightNumerator) ||
      !pos(c.weightDenominator) ||
      c.weightNumerator > c.weightDenominator ||
      !nonneg(c.minorEigenvalueNumerator) ||
      !pos(c.minorEigenvalueDenominator) ||
      2n * BigInt(c.minorEigenvalueNumerator) > BigInt(c.minorEigenvalueDenominator)
    )
      throw new RangeError('Invalid Schur mixture component');
    ids.add(c.id);
    const weight = f(BigInt(c.weightNumerator), BigInt(c.weightDenominator));
    sumW = add(sumW, weight);
    const minor = f(BigInt(c.minorEigenvalueNumerator), BigInt(c.minorEigenvalueDenominator)),
      a = minor.d - minor.n,
      b = minor.n;
    const ap = [1n],
      bp = [1n];
    let den = 1n;
    for (let i = 1; i <= n; i++) {
      charge();
      ap.push(check(ap[i - 1]! * a));
      bp.push(check(bp[i - 1]! * b));
      den = check(den * minor.d);
    }
    const words: bigint[] = [];
    let sum = 0n;
    for (let j = 0; j <= n; j++) {
      charge();
      const v = check(ap[n - j]! * bp[j]!);
      words.push(v);
      sum = check(sum + v);
    }
    let total = Z,
      accepted = Z;
    for (let k = 0; k <= m; k++) {
      charge();
      const p = f(check(multiplicity[k]! * sum), den);
      total = add(total, p);
      if (k <= selectedMinorRow) accepted = add(accepted, p);
      mixture[k] = add(mixture[k]!, mul(weight, p));
      if (k < m) sum = check(sum - words[k]! - words[n - k]!);
    }
    if (cmp(total, one) !== 0n) throw new Error('Schur spectrum normalization mismatch');
    components.push({
      id: c.id,
      weight: out(weight),
      minorEigenvalue: out(minor),
      admittedMass: out(accepted),
    });
  }
  if (cmp(sumW, one) !== 0n) throw new RangeError('Mixture weights must sum to one');
  const total = mixture.reduce(add, Z);
  if (cmp(total, one) !== 0n) throw new Error('Schur mixture normalization mismatch');
  const accepted = mixture.slice(0, selectedMinorRow + 1).reduce(add, Z),
    rejected = f(accepted.d - accepted.n, accepted.d);
  const budget = f(
    BigInt(r.maximumRejectedProbabilityNumerator),
    BigInt(r.maximumRejectedProbabilityDenominator),
  );
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    selectedMinorRow,
    retainedRank: retainedRank.toString(),
    fullRank: totalRank.toString(),
    requiredRetainedQubits:
      retainedRank === 0n
        ? null
        : (retainedRank - 1n).toString(2) === '0'
          ? 0
          : (retainedRank - 1n).toString(2).length,
    admittedMass: out(accepted),
    rejectedMass: out(rejected),
    meetsRejectionBudget: cmp(rejected, budget) <= 0,
    components,
    distribution: mixture.map((p, k) => ({
      minorRow: k,
      dimension: ranks[k]!.toString(),
      probability: out(p),
    })),
    work,
    scope: 'finite-mixture-of-iid-qubit-spectra-contiguous-schur-projector' as const,
    universalAsymptoticRateProved: false as const,
  };
}
