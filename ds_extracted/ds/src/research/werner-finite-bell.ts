import { createHash } from 'node:crypto';
/** Finite rational measurement reference motivated by arXiv:2612.41286v1
 * Eq. 3–8. Does not implement its continuum geometric proof or certify
 * the universal projective/POVM locality threshold. */
export interface RationalBlochEffect {
  readonly alpha: number;
  readonly beta: readonly [number, number, number];
}
export interface WernerFiniteMeasurement {
  readonly contextId: string;
  readonly effectDenominator: number;
  readonly visibilityNumerator: number;
  readonly visibilityDenominator: number;
  readonly alice: ReadonlyArray<readonly RationalBlochEffect[]>;
  readonly bob: ReadonlyArray<readonly RationalBlochEffect[]>;
}
export interface WernerFiniteBellRequest extends WernerFiniteMeasurement {
  readonly terms: ReadonlyArray<{
    readonly x: number;
    readonly y: number;
    readonly a: number;
    readonly b: number;
    readonly coefficient: number;
  }>;
  readonly maxDeterministicAssignments: number;
  readonly maxWork: number;
}
export interface WernerFiniteLocalMixtureRequest extends WernerFiniteMeasurement {
  readonly weightDenominator: number;
  readonly strategies: ReadonlyArray<{
    readonly alice: readonly number[];
    readonly bob: readonly number[];
    readonly weightNumerator: number;
  }>;
  readonly maxWork: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const dot = (a: readonly bigint[], b: readonly bigint[]) =>
  a.reduce((sum, v, i) => sum + v * b[i]!, 0n);
function prepare(r: WernerFiniteMeasurement) {
  const {
    contextId,
    effectDenominator: d,
    visibilityNumerator: vn,
    visibilityDenominator: vd,
    alice,
    bob,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !pos(d) ||
    !pos(vd) ||
    !nonneg(vn) ||
    vn > vd ||
    !isArray(alice) ||
    !isArray(bob) ||
    alice.length < 1 ||
    bob.length < 1 ||
    alice.length > 8 ||
    bob.length > 8
  )
    throw new RangeError('Invalid bounded Werner scenario');
  const D = BigInt(d),
    V = BigInt(vn),
    W = BigInt(vd),
    den = D * D * W;
  const settings = (s: ReadonlyArray<readonly RationalBlochEffect[]>) =>
    Array.from(s, (effects) => {
      if (!isArray(effects) || effects.length < 1 || effects.length > 4)
        throw new RangeError('Invalid bounded POVM outcome count');
      let alphaSum = 0n;
      const betaSum = [0n, 0n, 0n];
      const result = Array.from(effects, (e) => {
        const raw: unknown = e;
        if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid Bloch effect');
        const beta: unknown = e.beta;
        if (
          !nonneg(e.alpha) ||
          !Array.isArray(beta) ||
          beta.length !== 3 ||
          !Array.from(e.beta).every(Number.isSafeInteger)
        )
          throw new RangeError('Invalid rational Bloch effect');
        const alpha = BigInt(e.alpha),
          v = Array.from(e.beta, BigInt);
        if (dot(v, v) > alpha * alpha) throw new RangeError('Nonpositive POVM effect');
        alphaSum += alpha;
        v.forEach((x, i) => {
          betaSum[i]! += x;
        });
        return { alpha, beta: v };
      });
      if (alphaSum !== D || betaSum.some((x) => x !== 0n)) throw new RangeError('Incomplete POVM');
      return result;
    });
  const A = settings(alice),
    B = settings(bob);
  const probability = (x: number, y: number, a: number, b: number) => {
    const p = A[x]![a]!,
      q = B[y]![b]!;
    return p.alpha * q.alpha * W - V * dot(p.beta, q.beta);
  };
  return {
    A,
    B,
    D,
    V,
    W,
    den,
    probability,
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, d, vn, vd, alice, bob }))
      .digest('hex'),
  };
}
export function evaluateWernerFiniteBell(r: WernerFiniteBellRequest) {
  const p = prepare(r),
    { A, B, D, V, W, den } = p;
  const { terms, maxDeterministicAssignments, maxWork } = r;
  if (
    !isArray(terms) ||
    terms.length > 1024 ||
    !pos(maxDeterministicAssignments) ||
    maxDeterministicAssignments > 65536 ||
    !pos(maxWork) ||
    maxWork > 20_000_000
  )
    throw new RangeError('Invalid bounded Bell work budget');
  const seen = new Set<string>();
  const t = Array.from(terms, (k) => {
    const raw: unknown = k;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !nonneg(k.x) ||
      !nonneg(k.y) ||
      !nonneg(k.a) ||
      !nonneg(k.b) ||
      k.x >= A.length ||
      k.y >= B.length ||
      k.a >= A[k.x]!.length ||
      k.b >= B[k.y]!.length ||
      !Number.isSafeInteger(k.coefficient)
    )
      throw new RangeError('Invalid Bell coefficient index');
    const id = [k.x, k.y, k.a, k.b].join(':');
    if (seen.has(id)) throw new RangeError('Duplicate Bell coefficient');
    seen.add(id);
    return { ...k };
  }).sort((x, y) => x.x - y.x || x.y - y.y || x.a - y.a || x.b - y.b);
  const bellDigest = createHash('sha256')
    .update(JSON.stringify({ contextDigest: p.contextDigest, terms: t }))
    .digest('hex');
  let intercept = 0n,
    slope = 0n;
  for (const k of t) {
    const a = A[k.x]![k.a]!,
      b = B[k.y]![k.b]!,
      c = BigInt(k.coefficient);
    intercept += c * a.alpha * b.alpha;
    slope -= c * dot(a.beta, b.beta);
  }
  const sizesA = A.map((s) => s.length),
    sizesB = B.map((s) => s.length),
    prod = (s: number[]) => s.reduce((v, x) => v * x, 1);
  const enumerateAlice = prod(sizesA) <= prod(sizesB),
    sizes = enumerateAlice ? sizesA : sizesB,
    other = enumerateAlice ? sizesB : sizesA;
  const assignments = prod(sizes),
    work = assignments * (t.length + other.reduce((s, x) => s + x, 0));
  if (assignments > maxDeterministicAssignments || work > maxWork)
    return {
      contextDigest: p.contextDigest,
      bellDigest,
      status: 'budget-exceeded' as const,
      assignments,
      plannedWork: work,
      localBound: null,
      quantumScore: null,
      violatesLocalBound: null,
      witness: null,
      visibilityCrossing: null,
    };
  let optimum: bigint | null = null,
    witness: null | { alice: number[]; bob: number[] } = null;
  for (let index = 0; index < assignments; index++) {
    let v = index;
    const chosen = sizes.map((s) => {
      const k = v % s;
      v = Math.floor(v / s);
      return k;
    });
    const scores = other.map((n) => Array<bigint>(n).fill(0n));
    for (const e of t) {
      if (enumerateAlice) {
        if (chosen[e.x] === e.a) scores[e.y]![e.b]! += BigInt(e.coefficient);
      } else if (chosen[e.y] === e.b) scores[e.x]![e.a]! += BigInt(e.coefficient);
    }
    const response = scores.map((row) =>
      row.reduce((best, x, i) => (x > row[best]! ? i : best), 0),
    );
    const value = scores.reduce((sum, row, i) => sum + row[response[i]!]!, 0n);
    if (optimum === null || value > optimum) {
      optimum = value;
      witness = enumerateAlice
        ? { alice: chosen, bob: response }
        : { alice: response, bob: chosen };
    }
  }
  if (optimum === null || witness === null)
    throw new Error('Finite Bell deterministic census empty');
  const score = intercept * W + slope * V;
  const crossingNumerator = optimum * D * D - intercept;
  return {
    contextDigest: p.contextDigest,
    bellDigest,
    status: 'complete' as const,
    assignments,
    plannedWork: work,
    localBound: optimum.toString(),
    quantumScore: { numerator: score.toString(), denominator: den.toString() },
    violatesLocalBound: score > optimum * den,
    witness,
    visibilityCrossing:
      slope > 0n && crossingNumerator >= 0n && crossingNumerator <= slope
        ? { numerator: crossingNumerator.toString(), denominator: slope.toString() }
        : null,
  };
}
export function certifyWernerFiniteLocalMixture(r: WernerFiniteLocalMixtureRequest) {
  const p = prepare(r),
    { A, B, den } = p,
    { strategies, weightDenominator, maxWork } = r;
  if (
    !isArray(strategies) ||
    strategies.length < 1 ||
    strategies.length > 65536 ||
    !pos(weightDenominator) ||
    !pos(maxWork) ||
    maxWork > 20_000_000
  )
    throw new RangeError('Invalid bounded local mixture');
  const cellCount = A.reduce((n, s) => n + s.length, 0) * B.reduce((n, s) => n + s.length, 0);
  const plannedWork = strategies.length * A.length * B.length + cellCount;
  if (plannedWork > maxWork) throw new RangeError('Local mixture budget exceeded');
  const cells = A.map((as) => B.map((bs) => as.map(() => Array<bigint>(bs.length).fill(0n))));
  let mass = 0n;
  const seen = new Set<string>();
  for (const s of strategies) {
    const raw: unknown = s;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !pos(s.weightNumerator) ||
      !isArray(s.alice) ||
      !isArray(s.bob) ||
      s.alice.length !== A.length ||
      s.bob.length !== B.length ||
      !Array.from(s.alice).every((v, i) => nonneg(v) && v < A[i]!.length) ||
      !Array.from(s.bob).every((v, i) => nonneg(v) && v < B[i]!.length)
    )
      throw new RangeError('Invalid deterministic response');
    const key = JSON.stringify([s.alice, s.bob]);
    if (seen.has(key)) throw new RangeError('Duplicate local response');
    seen.add(key);
    const w = BigInt(s.weightNumerator);
    mass += w;
    for (let x = 0; x < A.length; x++)
      for (let y = 0; y < B.length; y++) cells[x]![y]![s.alice[x]!]![s.bob[y]!]! += w;
  }
  const total = BigInt(weightDenominator);
  if (mass !== total) throw new RangeError('Local mixture weights do not normalize');
  let mismatch: null | {
    x: number;
    y: number;
    a: number;
    b: number;
    mixtureNumerator: string;
    targetNumerator: string;
  } = null;
  for (let x = 0; x < A.length; x++)
    for (let y = 0; y < B.length; y++)
      for (let a = 0; a < A[x]!.length; a++)
        for (let b = 0; b < B[y]!.length; b++) {
          const actual = cells[x]![y]![a]![b]! * den,
            target = p.probability(x, y, a, b) * total;
          if (actual !== target && mismatch === null)
            mismatch = {
              x,
              y,
              a,
              b,
              mixtureNumerator: actual.toString(),
              targetNumerator: target.toString(),
            };
        }
  const canonical = strategies
    .map((s) => ({ alice: s.alice, bob: s.bob, weightNumerator: s.weightNumerator }))
    .sort((a, b) =>
      JSON.stringify([a.alice, a.bob]).localeCompare(JSON.stringify([b.alice, b.bob])),
    );
  const mixtureDigest = createHash('sha256')
    .update(
      JSON.stringify({ contextDigest: p.contextDigest, weightDenominator, strategies: canonical }),
    )
    .digest('hex');
  return {
    contextDigest: p.contextDigest,
    mixtureDigest,
    finiteExperimentLocalCertificate: mismatch === null,
    checkedJointProbabilities: cellCount,
    plannedWork,
    mismatch,
    comparisonDenominator: (den * total).toString(),
  };
}
