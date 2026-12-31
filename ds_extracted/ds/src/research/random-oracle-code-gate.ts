/** Finite-model controls for arXiv:2612.41299v1 (Childs/Gilani).
 * Verify the balanced block-code pattern condition, then calculate the
 * explicit block dual-adversary conditional expected cost exactly. These
 * bounded instances do not certify the asymptotic separation theorem or
 * any end-to-end quantum advantage for scheduling.
 */
export interface OracleCodeGateRequest {
  readonly code: readonly string[];
  readonly ell: number;
  readonly alphaNumerator: number;
  readonly alphaDenominator: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pop = (x: number) => {
  let k = 0;
  for (let v = x; v !== 0; v &= v - 1) k++;
  return k;
};
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
function fraction(p: bigint, q: bigint) {
  const g = gcd(p, q);
  return { numerator: (p / g).toString(), denominator: (q / g).toString() };
}
function parseCode(code: readonly string[]) {
  if (!isArray(code) || code.length < 1 || typeof code[0] !== 'string')
    throw new RangeError('Invalid oracle code');
  const m = code[0].length;
  if (m < 2 || m > 16 || m % 2 !== 0 || code.length > m)
    throw new RangeError('Expected bounded even balanced code length');
  const values = code.map((x) => {
    if (
      typeof x !== 'string' ||
      x.length !== m ||
      /[^01]/.test(x) ||
      [...x].filter((c) => c === '1').length !== m / 2
    )
      throw new RangeError('Oracle codewords must have the same balanced weight');
    return Number.parseInt(x, 2);
  });
  if (new Set(values).size !== values.length) throw new RangeError('Duplicate oracle codeword');
  return { m, values };
}
export function certifyOracleBlockCode(r: OracleCodeGateRequest) {
  const { code, ell, alphaNumerator: a, alphaDenominator: b } = r,
    { m, values } = parseCode(code);
  if (
    !Number.isSafeInteger(ell) ||
    ell < 1 ||
    ell > Math.min(6, m + 1) ||
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b) ||
    a <= 0 ||
    b <= a ||
    b > 1_000_000
  )
    throw new RangeError('Invalid bounded code adversary parameters');
  const N = 1 << m,
    K = values.length;
  let patterns = 0,
    minimumSlack = Number.POSITIVE_INFINITY;
  let worst: { positions: number[]; answers: string; matching: number; slack: number } | undefined;
  for (let mask = 0; mask < N; mask++) {
    const s = pop(mask);
    if (s >= ell) continue;
    const positions = Array.from({ length: m }, (_, i) => i).filter(
      (i) => (mask & (1 << (m - 1 - i))) !== 0,
    );
    const counts = new Array<number>(1 << s).fill(0);
    for (const v of values) {
      let key = 0;
      for (const i of positions) key = (key << 1) | ((v >> (m - 1 - i)) & 1);
      counts[key]!++;
    }
    for (let pattern = 0; pattern < counts.length; pattern++) {
      if (++patterns > 1_000_000) throw new RangeError('Oracle pattern work budget exceeded');
      // |consistent C| / |C| >= 2^-s(1-s/ell), cross multiplied.
      const matching = counts[pattern]!,
        slack = matching * ell * (1 << s) - K * (ell - s);
      if (slack < minimumSlack) {
        minimumSlack = slack;
        worst = {
          positions,
          answers: s === 0 ? '' : pattern.toString(2).padStart(s, '0'),
          matching,
          slack,
        };
      }
    }
  }
  // Cost 4 + sum (m-2d)^2/(m*d) for nonmember y; a common integer
  // denominator allows an exact weighted sum over independent Bernoulli bits.
  let common = 1n;
  for (let d = 1; d <= m; d++) common = (common * BigInt(m * d)) / gcd(common, BigInt(m * d));
  const lookup = Array.from({ length: m + 1 }, (_, d) =>
    d === 0 ? 0n : (BigInt((m - 2 * d) ** 2) * common) / BigInt(m * d),
  );
  const weights = Array.from(
    { length: m + 1 },
    (_, k) => BigInt(a) ** BigInt(k) * BigInt(b - a) ** BigInt(m - k),
  );
  let numerator = 0n,
    negWeight = 0n,
    posWeight = 0n;
  const members = new Set(values);
  for (let y = 0; y < N; y++) {
    const weight = weights[pop(y)]!;
    if (members.has(y)) {
      posWeight += weight;
      continue;
    }
    let cost = 4n * common;
    for (const x of values) cost += lookup[pop(x ^ y)]!;
    negWeight += weight;
    numerator += weight * cost;
  }
  const total = BigInt(b) ** BigInt(m);
  if (posWeight + negWeight !== total || negWeight === 0n)
    throw new Error('Oracle block mass contradiction');
  // Exact bias-domain condition for the paper's composition lemma. A small
  // finite instance may not satisfy it; do not promote it to theorem evidence.
  const bias = BigInt(Math.abs(2 * a - b)) * BigInt(N) <= 2n * BigInt(K * b);
  const theoremBiasCondition = 2 * m * K <= N && bias;
  return {
    length: m,
    codeSize: K,
    ell,
    patternsChecked: patterns,
    patternCondition: minimumSlack >= 0,
    minimumPatternWitness: worst,
    uniformMembership: fraction(BigInt(K), BigInt(N)),
    biasedMembership: fraction(posWeight, total),
    positiveDualCost: fraction(2n, 1n),
    conditionalNegativeDualCost: fraction(numerator, common * negWeight),
    theoremBiasCondition,
    evidenceScope: 'finite-balanced-block-dual-cost' as const,
  };
}

/** Optimal bounded-depth classical decision tree under uniform independent
 * oracle bits. The exact posterior uses all remaining completions; the
 * recurrence compares all unqueried bits and can stop early. No algorithm
 * is assumed optimal merely because it evaluates blocks sequentially.
 */
export function optimalUniformOracleGateTree(r: {
  readonly code: readonly string[];
  readonly blocks: number;
  readonly maxQueries: number;
}) {
  const { m, values } = parseCode(r.code),
    n = r.blocks,
    q = r.maxQueries,
    N = m * n;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    N > 16 ||
    !Number.isSafeInteger(q) ||
    q < 0 ||
    q > N ||
    q > 6
  )
    throw new RangeError('Oracle decision-tree work domain exceeded');
  const cache = new Map<number, number>();
  function score(mask: number, answers: number, left: number): number {
    const key = mask * (1 << N) + answers;
    const known = cache.get(key);
    if (known !== undefined) return known;
    if (cache.size >= 2_000_000) throw new RangeError('Oracle decision-tree work budget exceeded');
    let no = 1;
    for (let j = 0; j < n; j++) {
      const bm = (mask >> (j * m)) & ((1 << m) - 1),
        ba = (answers >> (j * m)) & ((1 << m) - 1);
      const total = 1 << (m - pop(bm));
      const yes = values.filter((v) => (v & bm) === ba).length;
      no *= total - yes;
    }
    const remaining = 1 << (N - pop(mask)),
      yes = remaining - no;
    let best = Math.max(yes, no);
    if (left > 0 && best < remaining)
      for (let i = 0; i < N; i++) {
        const bit = 1 << i;
        if ((mask & bit) !== 0) continue;
        best = Math.max(
          best,
          score(mask | bit, answers, left - 1) + score(mask | bit, answers | bit, left - 1),
        );
        if (best === remaining) break;
      }
    cache.set(key, best);
    return best;
  }
  const correct = score(0, 0, q);
  return {
    bits: N,
    maxQueries: q,
    correctCompletions: correct,
    totalCompletions: 1 << N,
    success: fraction(BigInt(correct), BigInt(1 << N)),
    states: cache.size,
    evidenceScope: 'exact-uniform-fixed-query-decision-tree' as const,
  };
}

/** Exact finite composition ledger for Lemma 3.2. A floating estimate proposes
 * n, then adjacent exact integer powers certify that it is the smallest
 * gate giving uniform output probability at least one half.
 */
export function traceBalancedOracleComposition(r: {
  readonly code: readonly string[];
  readonly depth: number;
  readonly maxRationalBits: number;
}) {
  const { m, values } = parseCode(r.code),
    K = BigInt(values.length),
    D = 1n << BigInt(m);
  if (
    !Number.isSafeInteger(r.depth) ||
    r.depth < 0 ||
    r.depth > 32 ||
    !Number.isSafeInteger(r.maxRationalBits) ||
    r.maxRationalBits < 16 ||
    r.maxRationalBits > 1_000_000
  )
    throw new RangeError('Invalid oracle composition work budget');
  const p = Number(K) / Number(D);
  let n = Math.ceil(Math.log(0.5) / Math.log1p(-p));
  const enough = (k: number) => 2n * (D - K) ** BigInt(k) <= 1n << BigInt(m * k);
  let adjustments = 0;
  while (n > 1 && enough(n - 1)) {
    if (++adjustments > 8) throw new Error('Oracle block count estimate failed');
    n--;
  }
  while (!enough(n)) {
    if (++adjustments > 8) throw new Error('Oracle block count estimate failed');
    n++;
  }
  if (n < 1 || !enough(n) || enough(n - 1))
    throw new Error('Oracle block count minimality contradiction');
  // Each exact step consumes the previous exact reduced rational. Do not
  // substitute a floating orbit when the denominator growth exceeds budget.
  let A = 1n,
    B = 2n;
  const rows = [{ depth: 0, output: fraction(A, B), withinBias: true }];
  let exhausted = false;
  for (let level = 1; level <= r.depth; level++) {
    // Upper bit bound before expensive powers; this is an explicit conservative
    // working-space limit, not a claim that later cancellation is impossible.
    if (m * n * B.toString(2).length > r.maxRationalBits) {
      exhausted = true;
      break;
    }
    const betaN = K * (A * (B - A)) ** BigInt(m / 2),
      betaD = B ** BigInt(m);
    const betaG = gcd(betaN, betaD),
      pN = betaN / betaG,
      pD = betaD / betaG;
    const nextQ = pD ** BigInt(n),
      nextP = nextQ - (pD - pN) ** BigInt(n),
      g = gcd(nextP, nextQ);
    A = nextP / g;
    B = nextQ / g;
    const bias = 2n * A - B,
      abs = bias < 0n ? -bias : bias;
    rows.push({ depth: level, output: fraction(A, B), withinBias: abs * D <= 2n * K * B });
  }
  return {
    length: m,
    codeSize: values.length,
    blocks: n,
    uniformMembership: fraction(K, D),
    balancedBiasPremise: 2n * BigInt(m) * K <= D,
    rows,
    complete: !exhausted,
    allComputedLevelsWithinBias: rows.every((x) => x.withinBias),
    evidenceScope: 'finite-exact-composition-bias' as const,
  };
}
