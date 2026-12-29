import { createHash } from 'node:crypto';
/** Exact diagonal Pauli second-moment support sector of local Haar two-qubit
 * circuits, inspired by arXiv:2612.28380v2's all-to-all vs brickwall models.
 * For a nonidentity local Pauli, the Haar second moment spreads uniformly
 * over the 15 nonidentity local Pauli labels, hence support weights
 * (1/5,1/5,3/5). This is one specified moment sector, not a sufficient
 * relative CP-order unitary-design certificate or anticoncentration proof. */
export interface RandomCircuitPauliSupportRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly initialSupport: readonly number[];
  readonly architecture: 'all-to-all' | 'brickwall';
  /** Random pair gates for all-to-all, complete alternating matching layers for brickwall. */
  readonly steps: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const pop = (x: number) => {
  let w = 0;
  for (let s = x; s; s &= s - 1) w++;
  return w;
};
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const fraction = (p: bigint, q: bigint) => {
  const g = gcd(p, q);
  return { numerator: (p / g).toString(), denominator: (q / g).toString() };
};
class Budget extends Error {}
export function evaluateRandomCircuitPauliSupport(r: RandomCircuitPauliSupportRequest) {
  const { contextId, qubits: n, initialSupport, architecture, steps, maxWork, maxIntegerBits } = r;
  const architectureInput: unknown = architecture;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 2 ||
    n > 12 ||
    !isArray(initialSupport) ||
    initialSupport.length < 1 ||
    initialSupport.length > n ||
    new Set(initialSupport).size !== initialSupport.length ||
    !Array.from(initialSupport).every((q) => Number.isSafeInteger(q) && q >= 0 && q < n) ||
    (architectureInput !== 'all-to-all' && architectureInput !== 'brickwall') ||
    !Number.isSafeInteger(steps) ||
    steps < 0 ||
    steps > 128 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 50_000_000 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384
  )
    throw new RangeError('Invalid bounded Pauli support moment model');
  const initial = initialSupport.reduce((m, q) => m | (1 << q), 0),
    D = 1 << n;
  const contextDigest = createHash('sha256')
    .update(JSON.stringify([contextId, n, initial, architecture, steps]))
    .digest('hex');
  const allPairs = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) allPairs.push([1 << i, 1 << j] as const);
  let state = Array<bigint>(D).fill(0n),
    denom = 1n,
    work = 0,
    completedSteps = 0,
    gates = 0;
  state[initial] = 1n;
  const scope = 'exact-diagonal-pauli-second-moment-support-sector' as const;
  const check = (v: bigint) => {
    if (v.toString(2).length > maxIntegerBits) throw new Budget();
  };
  const reserve = (k: number) => {
    if (k > maxWork - work) throw new Budget();
    work += k;
  };
  function update(pairs: ReadonlyArray<readonly [number, number]>) {
    const multiplier = 5n * BigInt(pairs.length),
      nextDenom = denom * multiplier;
    check(nextDenom);
    const next = Array<bigint>(D).fill(0n);
    for (let s = 1; s < D; s++) {
      const m = state[s]!;
      if (m === 0n) continue;
      for (const [a, b] of pairs) {
        const mask = a | b;
        if ((s & mask) === 0) {
          reserve(1);
          next[s]! += 5n * m;
        } else {
          reserve(3);
          const rest = s & ~mask;
          next[rest | a]! += m;
          next[rest | b]! += m;
          next[rest | mask]! += 3n * m;
        }
      }
    }
    if (next.reduce((a, b) => a + b, 0n) !== nextDenom || next[0] !== 0n)
      throw new Error('Pauli support moment normalization failed');
    state = next;
    denom = nextDenom;
    gates++;
  }
  try {
    for (let i = 0; i < steps; i++) {
      if (architecture === 'all-to-all') update(allPairs);
      else for (let q = i % 2; q + 1 < n; q += 2) update([[1 << q, 1 << (q + 1)]]);
      completedSteps++;
    }
    const haarDenom = (1n << BigInt(2 * n)) - 1n,
      common = denom * haarDenom;
    check(2n * common);
    let sum = 0n,
      meanWeight = 0n,
      minP = 1n,
      minQ = 1n,
      maxP = 0n,
      maxQ = 1n;
    const distribution = [];
    for (let s = 1; s < D; s++) {
      reserve(1);
      const a = state[s]!,
        weight = pop(s),
        b = 3n ** BigInt(weight),
        x = a * haarDenom,
        y = b * denom,
        delta = x - y;
      sum += delta < 0n ? -delta : delta;
      meanWeight += BigInt(weight) * a;
      if (x * minQ < minP * y) {
        minP = x;
        minQ = y;
      }
      if (x * maxQ > maxP * y) {
        maxP = x;
        maxQ = y;
      }
      distribution.push({ support: s, numerator: a.toString() });
    }
    return {
      status: 'evaluated' as const,
      contextDigest,
      scope,
      completedSteps,
      twoQubitGates: gates,
      work,
      denominator: denom.toString(),
      distribution,
      haarNonidentityPauliCount: haarDenom.toString(),
      totalVariation: fraction(sum, 2n * common),
      meanSupportWeight: fraction(meanWeight, denom),
      minSupportProbabilityRatio: fraction(minP, minQ),
      maxSupportProbabilityRatio: fraction(maxP, maxQ),
      relativeDesignCertified: false as const,
    };
  } catch (error) {
    if (!(error instanceof Budget)) throw error;
    return {
      status: 'budget-exceeded' as const,
      contextDigest,
      scope,
      completedSteps,
      twoQubitGates: gates,
      work,
      denominator: null,
      distribution: null,
      haarNonidentityPauliCount: null,
      totalVariation: null,
      meanSupportWeight: null,
      minSupportProbabilityRatio: null,
      maxSupportProbabilityRatio: null,
      relativeDesignCertified: false as const,
    };
  }
}
