/** Temporal star memory rank test, arXiv:2612.46996v1 Theorem 5,
 * Cor. 2, Eq. (38),(46),(49). Exact integer Gram-rank/minor replay and
 * conservative finite-statistics singular lower certificate. Assumptions
 * about physical dimension and independence remain explicit declarations. */
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
interface Rat {
  n: bigint;
  d: bigint;
}
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const explicitlyTrue = (x: unknown): boolean => x === true;
function gcd(a: bigint, b: bigint) {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint): Rat {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: Rat, b: Rat) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Rat, b: Rat) => frac(a.n * b.n, a.d * b.d);
const cmp = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
const out = (a: Rat) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
function prob(r: Ratio) {
  if (
    !bounded(r.numerator, 0, 1000000000) ||
    !bounded(r.denominator, 1, 1000000000) ||
    r.numerator > r.denominator
  )
    throw new RangeError('Invalid memory probability');
  return frac(BigInt(r.numerator), BigInt(r.denominator));
}
function determinant(a: ReadonlyArray<readonly bigint[]>): bigint {
  const n = a.length;
  if (n === 0) return 1n;
  if (n === 1) return a[0]![0]!;
  let result = 0n;
  for (let j = 0; j < n; j++) {
    const minor = a.slice(1).map((row) => row.filter((_x, k) => k !== j));
    result += BigInt(j % 2 === 0 ? 1 : -1) * a[0]![j]! * determinant(minor);
  }
  return result;
}
function sqrtFloor(n: bigint) {
  if (n < 0n) throw new Error('Negative square-root');
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) / 2n;
    if (y >= x) return x;
    x = y;
  }
}
function sqrtUpper(x: Rat) {
  const S = 1n << 24n,
    z = x.n * S * S;
  let k = sqrtFloor(z / x.d);
  if (k * k * x.d < z) k++;
  return frac(k, S);
}
function bits(n: number, exclude: number) {
  return (n & ((1 << exclude) - 1)) | ((n >> (exclude + 1)) << exclude);
}
type Assumptions = {
  readonly twoLevelMemories: boolean;
  readonly memoryOnlyCommunication: boolean;
  readonly independentDevices: boolean;
  readonly fixedCentralMeasurement: boolean;
  readonly independentRuns: boolean;
  readonly fixedStrategy: boolean;
  readonly validTwoLevelRealizationDeclared?: boolean;
};
export interface TemporalMemoryRankRequest {
  readonly links: number;
  readonly centralOutcomes: number;
  /** One row per joint input bit mask. Columns aMask*centralOutcomes+b. */
  readonly weights: ReadonlyArray<readonly number[]>;
  readonly assumptions: Assumptions;
  readonly mode: 'exact-distribution' | 'independent-shot-counts';
  readonly failureProbability?: Ratio;
  /** Eq.49 allows these declared imperfections only in bilocal finite data. */
  readonly bilocalImperfections?: { readonly leakage: Ratio; readonly drift: Ratio };
}
export function auditTemporalMemoryRank(r: TemporalMemoryRankRequest) {
  if (
    !bounded(r.links, 2, 4) ||
    !bounded(r.centralOutcomes, 1, 16) ||
    !['exact-distribution', 'independent-shot-counts'].includes(r.mode)
  )
    throw new RangeError('Invalid memory rank dimensions');
  const n = r.links,
    A = 1 << n,
    B = r.centralOutcomes;
  if (
    r.weights.length !== A ||
    r.weights.some((row) => row.length !== A * B || row.some((x) => !bounded(x, 0, 1000000000)))
  )
    throw new RangeError('Incomplete or invalid temporal table');
  const totals = r.weights.map((row) => row.reduce((s, x) => s + BigInt(x), 0n));
  if (totals.some((x) => x === 0n || x > 1000000000n))
    throw new RangeError('Invalid input setting total');
  const a = r.assumptions,
    declared =
      explicitlyTrue(a.twoLevelMemories) &&
      explicitlyTrue(a.memoryOnlyCommunication) &&
      explicitlyTrue(a.independentDevices) &&
      explicitlyTrue(a.fixedCentralMeasurement);
  if (r.bilocalImperfections !== undefined && (n !== 2 || r.mode !== 'independent-shot-counts'))
    throw new RangeError('Drift/leakage certificate only in bilocal shot mode');
  const statistical = r.mode === 'independent-shot-counts';
  let margin = frac(0n, 1n);
  if (statistical) {
    if (r.failureProbability === undefined)
      throw new RangeError('Shot certificate requires failure probability');
    const gamma = prob(r.failureProbability);
    if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid confidence failure');
    let k = 0n;
    while (gamma.n << k < BigInt(A) * gamma.d) k++;
    // ln(2)<7/10 by fourth exponential partial sum.
    const logUpper = frac(7n * k, 10n),
      s = sqrtUpper(logUpper),
      f = add(frac(1n, 1n), s);
    const deltaSquared = mul(
      mul(f, f),
      totals.reduce((v, N) => add(v, frac(1n, N)), frac(0n, 1n)),
    );
    margin = sqrtUpper(deltaSquared);
    if (r.bilocalImperfections !== undefined) {
      const p = prob(r.bilocalImperfections.leakage),
        q = prob(r.bilocalImperfections.drift);
      margin = add(
        margin,
        add(mul(frac(2n, 1n), p), mul(mul(frac(2n, 1n), sqrtUpper(frac(2n, 1n))), q)),
      );
    }
  }
  // In exact-distribution mode at least check the necessary independent
  // outer marginal law. It is not sufficient to establish device independence.
  let exactOuterMarginalsConsistent: boolean | null = null;
  if (!statistical) {
    exactOuterMarginalsConsistent = true;
    const marg = Array.from({ length: n }, () => Array<Rat | null>(2).fill(null));
    for (let x = 0; x < A; x++) {
      const joint = Array.from({ length: A }, (_, z) =>
        r.weights[x]!.slice(z * B, (z + 1) * B).reduce((s, v) => s + BigInt(v), 0n),
      );
      const local = Array.from({ length: n }, (_, i) =>
        frac(
          joint.reduce((s, v, z) => s + (((z >> i) & 1) === 0 ? v : 0n), 0n),
          totals[x]!,
        ),
      );
      for (let i = 0; i < n; i++) {
        const setting = (x >> i) & 1,
          previous = marg[i]![setting];
        if (previous !== null && previous !== undefined && cmp(previous, local[i]!) !== 0n)
          exactOuterMarginalsConsistent = false;
        marg[i]![setting] = local[i]!;
      }
      for (let z = 0; z < A; z++) {
        const product = local.reduce(
          (s, v, i) => mul(s, ((z >> i) & 1) === 0 ? v : frac(v.d - v.n, v.d)),
          frac(1n, 1n),
        );
        if (cmp(product, frac(joint[z]!, totals[x]!)) !== 0n) exactOuterMarginalsConsistent = false;
      }
    }
  }
  const assumptionsSufficient =
    declared &&
    exactOuterMarginalsConsistent !== false &&
    (!statistical ||
      (explicitlyTrue(a.independentRuns) &&
        (explicitlyTrue(a.fixedStrategy) || r.bilocalImperfections !== undefined)));
  const L = totals.reduce((v, t) => (v * t) / gcd(v, t), 1n);
  const sets = Array.from({ length: 15 }, (_, m) =>
    Array.from({ length: 4 }, (_, i) => i).filter((i) => ((m + 1) >> i) & 1),
  );
  const results = [];
  for (let link = 0; link < n; link++) {
    const columns = (A / 2) * (A / 2) * B,
      M = Array.from({ length: 4 }, () => Array<bigint>(columns).fill(0n));
    for (let x = 0; x < A; x++)
      for (let z = 0; z < A; z++)
        for (let b = 0; b < B; b++) {
          const row = 2 * ((x >> link) & 1) + ((z >> link) & 1),
            column = (bits(x, link) * (A / 2) + bits(z, link)) * B + b;
          M[row]![column] = BigInt(r.weights[x]![z * B + b]!) * (L / totals[x]!);
        }
    const G = M.map((p) => M.map((q) => p.reduce((s, v, i) => s + v * q[i]!, 0n)));
    let rank = 0;
    for (const rows of sets) {
      const det = determinant(rows.map((i) => rows.map((j) => G[i]![j]!)));
      if (det < 0n) throw new Error('Integer Gram matrix is not PSD');
      if (det > 0n) rank = Math.max(rank, rows.length);
    }
    // A real symmetric 4x4 Gram shift has only real characteristic
    // roots. Descartes' sign variations are therefore exactly the
    // number of strictly positive eigenvalues, with zero roots dropped.
    function positiveEigenvalues(C: ReadonlyArray<readonly bigint[]>) {
      const coeff = [1n, 0n, 0n, 0n, 0n];
      for (const rows of sets)
        coeff[rows.length]! +=
          BigInt(rows.length % 2 === 0 ? 1 : -1) *
          determinant(rows.map((i) => rows.map((j) => C[i]![j]!)));
      let prev = 0n,
        count = 0;
      for (const c of coeff) {
        if (c === 0n) continue;
        const sign = c > 0n ? 1n : -1n;
        if (prev !== 0n && prev !== sign) count++;
        prev = sign;
      }
      return count;
    }
    const grid = 1n << 40n,
      scale = L * L;
    let low = 0n,
      high = (G.reduce((t, row, i) => t + row[i]!, 0n) * grid) / scale + 1n;
    if (rank >= 3)
      while (high - low > 1n) {
        const mid = (low + high) / 2n,
          C = G.map((row, i) => row.map((v, j) => v * grid - (i === j ? mid * scale : 0n)));
        if (positiveEigenvalues(C) >= 3) low = mid;
        else high = mid;
      }
    const lower = frac(low, grid);
    const witness = positiveEigenvalues(
      G.map((row, i) => row.map((v, j) => v * grid - (i === j ? low * scale : 0n))),
    );
    if (rank >= 3 && witness < 3) throw new Error('Third singular root replay failed');
    results.push({
      link,
      empiricalOrExactRank: rank,
      thirdSingularValueSquaredLower: out(lower),
      positiveEigenvaluesAtLowerBound: witness,
      conditionallyCertifiesQuantumMemory:
        assumptionsSufficient && (statistical ? cmp(lower, mul(margin, margin)) > 0n : rank > 2),
    });
  }
  return {
    mode: r.mode,
    scope: 'conditional-temporal-memory-dimension-witness-not-proof-of-device-assumptions' as const,
    assumptionsSufficient,
    exactOuterMarginalsConsistent,
    commonSingularValueErrorUpper: statistical ? out(margin) : null,
    conditionallyCertifiedQuantumMemories: results.filter(
      (x) => x.conditionallyCertifiesQuantumMemory,
    ).length,
    exactMinimumQuantumMemories:
      !statistical && assumptionsSufficient && explicitlyTrue(a.validTwoLevelRealizationDeclared)
        ? results.filter((x) => x.conditionallyCertifiesQuantumMemory).length
        : null,
    results,
  };
}

export interface TemporalMemoryRankShotPlanRequest {
  readonly links: number;
  /** A lower bound on the observed squared third singular value that the
   * planned data must still attain, not an assumption it will attain it. */
  readonly requiredObservedThirdSingularValueSquaredLower: {
    readonly numerator: string;
    readonly denominator: string;
  };
  readonly failureProbability: Ratio;
  readonly maxShotsPerSetting: number;
  readonly bilocalImperfections?: { readonly leakage: Ratio; readonly drift: Ratio };
}
/** Equal-setting shot planner under the declared rank witness and outward
 * dyadic confidence envelope. Exact integer inversion of the sufficient
 * inequality; it cannot guarantee a real observed singular value. */
export function planTemporalMemoryRankShots(r: TemporalMemoryRankShotPlanRequest) {
  if (
    !bounded(r.links, 2, 4) ||
    !bounded(r.maxShotsPerSetting, 1, 1000000000) ||
    (r.bilocalImperfections !== undefined && r.links !== 2)
  )
    throw new RangeError('Invalid bounded temporal rank shot request');
  const f = r.requiredObservedThirdSingularValueSquaredLower;
  if (typeof f.numerator !== 'string' || typeof f.denominator !== 'string')
    throw new RangeError('Invalid squared singular value lower');
  if (
    !/^[1-9][0-9]*$/.test(f.numerator) ||
    !/^[1-9][0-9]*$/.test(f.denominator) ||
    f.numerator.length > 128 ||
    f.denominator.length > 128
  )
    throw new RangeError('Invalid squared singular value lower');
  const value = frac(BigInt(f.numerator), BigInt(f.denominator)),
    gamma = prob(r.failureProbability);
  if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid confidence failure');
  if (3n * value.n > (1n << BigInt(r.links)) * value.d)
    throw new RangeError('Singular target exceeds normalized-data trace limit');
  const S = 1n << 24n,
    sigmaLower = frac(sqrtFloor((value.n * S * S) / value.d), S);
  let drift = frac(0n, 1n);
  if (r.bilocalImperfections !== undefined)
    drift = add(
      mul(frac(2n, 1n), prob(r.bilocalImperfections.leakage)),
      mul(mul(frac(2n, 1n), sqrtUpper(frac(2n, 1n))), prob(r.bilocalImperfections.drift)),
    );
  const scope =
    'equal-setting-shot-plan-conditional-on-observed-singular-lower-not-guaranteed-device-certificate' as const;
  const slack = frac(sigmaLower.n * drift.d - drift.n * sigmaLower.d, sigmaLower.d * drift.d);
  if (slack.n <= 0n)
    return { status: 'declared-singular-target-too-small-for-imperfection-margin' as const, scope };
  const settings = 1n << BigInt(r.links);
  let k = 0n;
  while (gamma.n << k < settings * gamma.d) k++;
  const q = add(frac(1n, 1n), sqrtUpper(frac(7n * k, 10n)));
  const numerator = mul(frac(settings, 1n), mul(q, q)),
    denominator = mul(slack, slack);
  const needed = (numerator.n * denominator.d) / (numerator.d * denominator.n) + 1n;
  if (
    cmp(frac(numerator.n, numerator.d * needed), denominator) >= 0n ||
    (needed > 1n && cmp(frac(numerator.n, numerator.d * (needed - 1n)), denominator) < 0n)
  )
    throw new Error('Shot boundary replay failed');
  return {
    status:
      needed <= BigInt(r.maxShotsPerSetting)
        ? ('minimum-equal-shots-for-declared-bound' as const)
        : ('shot-cap-insufficient' as const),
    scope,
    requiredShotsPerSetting: needed.toString(),
    requiredTotalShots: (settings * needed).toString(),
    settings: Number(settings),
    conservativeSingularLower: out(sigmaLower),
    imperfectionMarginUpper: out(drift),
  };
}

export interface TemporalBellPairStatisticsRequest {
  readonly links: number;
  readonly visibilityNumerators: readonly number[];
  readonly visibilityDenominator: number;
  /** Fixed central mixture of Bell measurements, pair choice not reported. */
  readonly pairWeights?: ReadonlyArray<{
    readonly first: number;
    readonly second: number;
    readonly weight: number;
  }>;
}
/** Exact ideal full distribution for independent maximally mixed temporal
 * qubits with X/Z projective preparation and a fixed central mixture of
 * pair Bell measurements (Sec. V.5). Returned integer weights are
 * probabilities, not observed hardware shots. */
export function constructIdealTemporalBellPairStatistics(r: TemporalBellPairStatisticsRequest) {
  const n = r.links,
    d = r.visibilityDenominator,
    A = 1 << n,
    B = 4;
  if (
    !bounded(n, 2, 4) ||
    !bounded(d, 1, 100) ||
    r.visibilityNumerators.length !== n ||
    r.visibilityNumerators.some((v) => !bounded(v, 0, d))
  )
    throw new RangeError('Invalid ideal temporal visibility');
  const all: Array<{ first: number; second: number; weight: number }> = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) all.push({ first: i, second: j, weight: 1 });
  const pairs = r.pairWeights ?? all,
    ids = new Set<string>();
  if (pairs.length < 1 || pairs.length > all.length)
    throw new RangeError('Invalid fixed central pair mixture');
  for (const p of pairs) {
    const key = p.first + ':' + p.second;
    if (
      !bounded(p.first, 0, n - 2) ||
      !bounded(p.second, p.first + 1, n - 1) ||
      !bounded(p.weight, 1, 16) ||
      ids.has(key)
    )
      throw new RangeError('Invalid fixed Bell pair weight');
    ids.add(key);
  }
  const totalWeight = pairs.reduce((s, p) => s + p.weight, 0),
    base = totalWeight * d * d;
  const weights = Array.from({ length: A }, (_, x) =>
    Array.from({ length: A * B }, (_, column) => {
      const a = Math.floor(column / B),
        b = column % B,
        zSign = b & 1 ? -1 : 1,
        xSign = b & 2 ? -1 : 1;
      let c = 0;
      for (const p of pairs) {
        const i = p.first,
          j = p.second;
        if (((x >> i) & 1) !== ((x >> j) & 1)) continue;
        const sign = (((a >> i) & 1) === ((a >> j) & 1) ? 1 : -1) * ((x >> i) & 1 ? xSign : zSign);
        c += p.weight * r.visibilityNumerators[i]! * r.visibilityNumerators[j]! * sign;
      }
      const v = base + c;
      if (v < 0) throw new Error('Negative ideal Bell mixture probability');
      return v;
    }),
  );
  if (weights.some((row) => row.reduce((s, x) => s + x, 0) !== A * B * base))
    throw new Error('Ideal Bell table normalization failed');
  return {
    links: n,
    centralOutcomes: B,
    weights,
    mode: 'exact-distribution' as const,
    assumptions: {
      twoLevelMemories: true,
      memoryOnlyCommunication: true,
      independentDevices: true,
      fixedCentralMeasurement: true,
      independentRuns: true,
      fixedStrategy: true,
      validTwoLevelRealizationDeclared: true,
    },
    scope: 'synthetic-ideal-temporal-bell-mixture-probabilities-not-hardware-counts' as const,
  };
}

/** Bilocal parity witness under bounded biases, arXiv:2612.46996v1
 * Thm7, Corr3, Eq.(44)–(45),(48). Uses stratified setting counts and
 * a union bound over 16 per-setting means; rank and parity certificates
 * each have their own confidence, not an implicit joint confidence. */
export function auditTemporalBilocalParity(r: TemporalMemoryRankRequest) {
  if (r.links !== 2 || r.centralOutcomes !== 4)
    throw new RangeError('Bilocal parity requires two links and two central parity bits');
  const validation = auditTemporalMemoryRank(r); // Reuse exact table and explicit assumption checks.
  const abs = (v: Rat) => frac(v.n < 0n ? -v.n : v.n, v.d);
  const neg = (v: Rat) => frac(-v.n, v.d);
  const nonnegative = (x: Rat) => (x.n < 0n ? frac(0n, 1n) : x);
  const sqrtLower = (v: Rat) => {
    const S = 1n << 24n;
    return frac(sqrtFloor((v.n * S * S) / v.d), S);
  };
  const totals = r.weights.map((row) => row.reduce((v, x) => v + BigInt(x), 0n));
  let k = 0n;
  if (r.mode === 'independent-shot-counts') {
    const gamma = prob(r.failureProbability!);
    while (gamma.n << k < 32n * gamma.d) k++;
  }
  const delta = totals.map((N) => sqrtUpper(frac(14n * k, 10n * N)));
  const cells = r.weights.map((row, x) => {
    const sums = [0n, 0n, 0n, 0n]; // A1, A2, A1*A2*B0, A1*A2*B1
    for (const [i, w] of row.entries()) {
      const a = i >> 2,
        b = i & 3,
        a1 = a & 1 ? -1n : 1n,
        a2 = a & 2 ? -1n : 1n,
        v = BigInt(w);
      sums[0]! += v * a1;
      sums[1]! += v * a2;
      sums[2]! += v * a1 * a2 * (b & 1 ? -1n : 1n);
      sums[3]! += v * a1 * a2 * (b & 2 ? -1n : 1n);
    }
    return sums.map((v) => frac(v, totals[x]!));
  });
  const average = (xs: readonly Rat[]) =>
    mul(
      xs.reduce((s, v) => add(s, v), frac(0n, 1n)),
      frac(1n, BigInt(xs.length)),
    );
  const I = average(cells.map((x) => x[2]!)),
    J = average(cells.map((x, i) => (i === 1 || i === 2 ? neg(x[3]!) : x[3]!))),
    d = average(delta);
  const lower = add(
    sqrtLower(nonnegative(add(abs(I), neg(d)))),
    sqrtLower(nonnegative(add(abs(J), neg(d)))),
  );
  const biasUpperByLink = [0, 1].map((link) => {
    const byInput = [0, 1].map((x) => {
      const indices = [0, 1, 2, 3].filter((j) => ((j >> link) & 1) === x);
      const bound = add(
        abs(average(indices.map((j) => cells[j]![link]!))),
        average(indices.map((j) => delta[j]!)),
      );
      return cmp(bound, frac(1n, 1n)) > 0n ? frac(1n, 1n) : bound;
    });
    return cmp(byInput[0]!, byInput[1]!) >= 0n ? byInput[0]! : byInput[1]!;
  });
  const a = add(frac(1n, 1n), biasUpperByLink[0]!),
    b = add(frac(1n, 1n), biasUpperByLink[1]!);
  let classical = sqrtUpper(mul(a, b));
  if (r.bilocalImperfections !== undefined) {
    const p = prob(r.bilocalImperfections.leakage),
      q = prob(r.bilocalImperfections.drift);
    classical = add(
      add(
        frac(1n, 1n),
        cmp(biasUpperByLink[0]!, biasUpperByLink[1]!) >= 0n
          ? biasUpperByLink[0]!
          : biasUpperByLink[1]!,
      ),
      add(mul(frac(2n, 1n), q), mul(frac(2n, 1n), sqrtUpper(mul(frac(2n, 1n), add(p, q))))),
    );
  }
  return {
    scope: 'conditional-bilocal-parity-memory-witness-not-proof-of-device-assumptions' as const,
    assumptionsSufficient: validation.assumptionsSufficient,
    I: out(I),
    J: out(J),
    starWitnessLower: out(lower),
    classicalBitBoundUpper: out(classical),
    biasUpperByLink: biasUpperByLink.map(out),
    conditionallyCertifiesBothMemories:
      validation.assumptionsSufficient && cmp(lower, classical) > 0n,
  };
}
export interface IdealBilocalParityStatisticsRequest {
  readonly visibilityNumerators: readonly [number, number];
  readonly visibilityDenominator: number;
  /** Unit rational directions (z,+x) and (z,-x). */
  readonly zNumerator: number;
  readonly xNumerator: number;
  readonly axisDenominator: number;
}
/** Exact ideal bilocal symmetric rational X/Z-axis Bell table. */
export function constructIdealBilocalParityStatistics(r: IdealBilocalParityStatisticsRequest) {
  const d = r.visibilityDenominator,
    h = r.axisDenominator,
    z = r.zNumerator,
    x = r.xNumerator;
  if (
    !bounded(d, 1, 50) ||
    !bounded(h, 1, 50) ||
    r.visibilityNumerators.slice().length !== 2 ||
    r.visibilityNumerators.some((a) => !bounded(a, 0, d)) ||
    !bounded(z, 0, h) ||
    !bounded(x, 0, h) ||
    z * z + x * x !== h * h
  )
    throw new RangeError('Invalid symmetric rational Bell axes');
  const base = d * d * h * h,
    vis = r.visibilityNumerators[0] * r.visibilityNumerators[1];
  const weights = Array.from({ length: 4 }, (_, input) =>
    Array.from({ length: 16 }, (_, column) => {
      const a = column >> 2,
        b = column & 3,
        aParity = (a & 1) === ((a >> 1) & 1) ? 1 : -1,
        inputParity = input === 1 || input === 2 ? -1 : 1;
      return (
        base + vis * aParity * (z * z * (b & 1 ? -1 : 1) + x * x * (b & 2 ? -1 : 1) * inputParity)
      );
    }),
  );
  if (weights.some((row) => row.some((w) => w < 0) || row.reduce((s, x) => s + x, 0) !== 16 * base))
    throw new Error('Ideal bilocal parity table replay failed');
  return {
    links: 2,
    centralOutcomes: 4,
    weights,
    mode: 'exact-distribution' as const,
    assumptions: {
      twoLevelMemories: true,
      memoryOnlyCommunication: true,
      independentDevices: true,
      fixedCentralMeasurement: true,
      independentRuns: true,
      fixedStrategy: true,
      validTwoLevelRealizationDeclared: true,
    },
    scope: 'synthetic-ideal-bilocal-parity-table-not-hardware-counts' as const,
  };
}
