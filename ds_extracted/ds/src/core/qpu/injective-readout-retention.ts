import { createHash } from 'node:crypto';
/** Exact independent symmetric bit-flip reference for an admitted injective
 * one-hot assignment. Extends block-only retention with global capacity and
 * eligibility; no correlated-noise or hardware claim. */
export interface InjectiveReadoutRetentionRequest {
  readonly contextId: string;
  readonly tasks: number;
  readonly agents: number;
  readonly originalAssignment: readonly number[];
  readonly ineligible: ReadonlyArray<readonly boolean[]>;
  readonly flipNumerator: number;
  readonly flipDenominator: number;
  readonly maxIntegerBits: number;
  readonly maxDpStates: number;
  readonly maxDpTransitions: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
export function evaluateInjectiveReadoutRetention(r: InjectiveReadoutRetentionRequest) {
  const {
    contextId,
    tasks: m,
    agents: n,
    originalAssignment,
    ineligible,
    flipNumerator: fn,
    flipDenominator: fd,
    maxIntegerBits,
    maxDpStates,
    maxDpTransitions,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !pos(m) ||
    !pos(n) ||
    m > n ||
    n > 128 ||
    !isArray(originalAssignment) ||
    originalAssignment.length !== m ||
    !Array.from(originalAssignment).every((a) => nonneg(a) && a < n) ||
    new Set(originalAssignment).size !== m ||
    !isArray(ineligible) ||
    ineligible.length !== m ||
    !nonneg(fn) ||
    !pos(fd) ||
    2n * BigInt(fn) > BigInt(fd) ||
    !pos(maxIntegerBits) ||
    maxIntegerBits > 65536 ||
    !pos(maxDpStates) ||
    maxDpStates > 200000 ||
    !pos(maxDpTransitions) ||
    maxDpTransitions > 10000000
  )
    throw new RangeError('Invalid bounded injective readout model');
  const masks = Array.from(ineligible, (row) => {
    if (!isArray(row) || row.length !== n || !Array.from(row).every((x) => typeof x === 'boolean'))
      throw new RangeError('Invalid readout eligibility mask');
    return Array.from(row);
  });
  if (originalAssignment.some((a, t) => masks[t]![a]))
    throw new RangeError('Original assignment is ineligible');
  const check = (v: bigint) => {
    if ((v < 0n ? -v : v).toString(2).length > maxIntegerBits)
      throw new RangeError('Readout integer budget exceeded');
    return v;
  };
  function power(a: bigint, k: number) {
    let p = 1n,
      base = a;
    for (let i = k; i > 0; i = Math.floor(i / 2)) {
      if (i % 2 === 1) p = check(p * base);
      if (i > 1) base = check(base * base);
    }
    return p;
  }
  const F = BigInt(fn),
    D = BigInt(fd),
    good = D - F,
    den = power(D, m * n);
  const stay = power(good, n),
    switchWeight = n === 1 ? 0n : check(F * F * power(good, n - 2));
  const block = power(check(stay + BigInt(n - 1) * switchWeight), m),
    original = power(stay, m);
  const allEligible = masks.every((row) => row.every((v) => !v));
  let global: bigint | null = null,
    transitions = 0,
    maxStates = 0;
  let fixedPointCounts: Array<{ unchangedTasks: number; assignments: string }> | null = null;
  if (allEligible) {
    const factorial = [1n];
    for (let i = 1; i <= n; i++) factorial.push(check(factorial[i - 1]! * BigInt(i)));
    const choose = (a: number, b: number) => factorial[a]! / (factorial[b]! * factorial[a - b]!);
    const injections = (a: number, b: number) => factorial[a]! / factorial[a - b]!;
    fixedPointCounts = [];
    global = 0n;
    let totalCount = 0n;
    for (let k = 0; k <= m; k++) {
      let count = 0n;
      for (let j = 0; j <= m - k; j++) {
        const term = choose(m - k, j) * injections(n - k - j, m - k - j);
        count = check(count + (j % 2 === 0 ? term : -term));
      }
      count = check(count * choose(m, k));
      if (count < 0n) throw new Error('Invalid fixed-point census');
      totalCount += count;
      fixedPointCounts.push({ unchangedTasks: k, assignments: count.toString() });
      global = check(global + check(count * power(stay, k) * power(switchWeight, m - k)));
    }
    if (totalCount !== injections(n, m))
      throw new Error('Injective permutation census inconsistent');
  } else {
    let states = new Map<bigint, bigint>([[0n, 1n]]);
    maxStates = 1;
    let exhausted = false;
    outer: for (let t = 0; t < m; t++) {
      const next = new Map<bigint, bigint>();
      for (const [used, mass] of states)
        for (let a = 0; a < n; a++) {
          if (transitions === maxDpTransitions) {
            exhausted = true;
            break outer;
          }
          transitions++;
          if (masks[t]![a] || ((used >> BigInt(a)) & 1n) !== 0n) continue;
          const w = a === originalAssignment[t] ? stay : switchWeight;
          if (w === 0n) continue;
          const key = used | (1n << BigInt(a));
          if (!next.has(key) && next.size === maxDpStates) {
            exhausted = true;
            break outer;
          }
          next.set(key, check((next.get(key) ?? 0n) + mass * w));
          maxStates = Math.max(maxStates, next.size);
        }
      maxStates = Math.max(maxStates, next.size);
      states = next;
    }
    if (!exhausted) global = check([...states.values()].reduce((s, v) => s + v, 0n));
  }
  if (global !== null && (global < original || global > block || block > den))
    throw new Error('Readout probability envelope inconsistent');
  const ratio = (numerator: bigint) => ({
    numerator: numerator.toString(),
    denominator: den.toString(),
  });
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, m, n, originalAssignment, masks, fn, fd }))
      .digest('hex'),
    status: global === null ? ('budget-exceeded' as const) : ('complete' as const),
    method: allEligible
      ? ('complete-eligibility-fixed-point-census' as const)
      : ('masked-injective-dp' as const),
    blockOneHotProbability: ratio(block),
    originalAssignmentProbability: ratio(original),
    globalLegalProbability: global === null ? null : ratio(global),
    collisionOrIneligibleMass: global === null ? null : ratio(block - global),
    conditionalLegalGivenBlock:
      global === null ? null : { numerator: global.toString(), denominator: block.toString() },
    fixedPointCounts,
    dpTransitions: transitions,
    peakDpStates: maxStates,
  };
}
