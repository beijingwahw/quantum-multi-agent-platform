/** Ideal piecewise locking windows, arXiv:2612.46451v1 Eq. (16)–(18).
 * Equal-rate groups form a partition in every window; no arbitrary
 * independent edge weights. All integer-turn witnesses are leading-order
 * overlaps, not finite-bandwidth or high-order Hamiltonian certification. */
export interface LockedWindowRequest {
  readonly groups: number;
  readonly totalTicks: number;
  /** Lexicographic edges (0,1),(0,2),...,(groups-2,groups-1). */
  readonly pairLockedTicks: readonly number[];
  readonly maxSearchNodes: number;
}
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
function gcd(a: number, b: number) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}
const ratio = (n: number, d: number) => {
  const g = gcd(n, d);
  return { numerator: n / g, denominator: d / g };
};
function edges(n: number) {
  const e: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) e.push([i, j]);
  return e;
}
function partitions(n: number) {
  const all: number[][] = [];
  function visit(p: number[], m: number) {
    if (p.length === n) {
      all.push(p);
      return;
    }
    for (let j = 0; j <= m + 1; j++) visit([...p, j], Math.max(m, j));
  }
  visit([0], 0);
  return all;
}
export function compileLockedWindows(r: LockedWindowRequest) {
  if (
    !bounded(r.groups, 2, 5) ||
    !bounded(r.totalTicks, 1, 64) ||
    !bounded(r.maxSearchNodes, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded locking instance');
  const n = r.groups,
    D = r.totalTicks,
    E = edges(n),
    w = [...r.pairLockedTicks];
  if (w.length !== E.length || w.some((x) => !bounded(x, 0, D)))
    throw new RangeError('Invalid pair lock weights');
  const scope = 'ideal-integer-turn-leading-order-overlap-not-device-control' as const;
  const edge = (a: number, b: number) =>
    w[E.findIndex(([i, j]) => i === Math.min(a, b) && j === Math.max(a, b))]!;
  // Every partition satisfies sum of center-leaf locks minus pairwise
  // leaf locks <= 1: if k leaves share the center class, k-C(k,2)<=1.
  // This includes every triangle inequality and stronger star facets.
  for (let c = 0; c < n; c++)
    for (let mask = 1; mask < 1 << n; mask++) {
      if ((mask >> c) & 1) continue;
      const leaves = Array.from({ length: n }, (_, j) => j).filter((j) => ((mask >> j) & 1) !== 0);
      if (leaves.length < 2) continue;
      let lhs = leaves.reduce((s, j) => s + edge(c, j), 0);
      for (let i = 0; i < leaves.length; i++)
        for (let j = i + 1; j < leaves.length; j++) lhs -= edge(leaves[i]!, leaves[j]!);
      if (lhs > D)
        return {
          status: 'continuous-infeasible' as const,
          scope,
          witness: {
            kind: 'partition-star-inequality' as const,
            center: c,
            leaves,
            lhs: ratio(lhs, D),
            rhs: 1,
          },
        };
    }
  const P = partitions(n),
    ind = P.map((p) => E.map(([i, j]) => (p[i] === p[j] ? 1 : 0)));
  let counts: number[] = Array<number>(P.length).fill(0),
    nodes = 0,
    den = D,
    mode: 'analytic-three-group' | 'integer-grid-search' = 'integer-grid-search';
  if (n === 3) {
    const [a, b, c] = w as [number, number, number],
      lo = Math.max(0, a + b + c - D),
      hi = 2 * Math.min(a, b, c);
    if (lo > hi) throw new Error('Three-group inequality replay mismatch');
    const candidates = [lo, hi]
      .map((t) => {
        // Coefficients for partitions 000,001,010,011,012 (twice the ticks).
        const v = [t, 2 * a - t, 2 * b - t, 2 * c - t, 2 * D - 2 * (a + b + c) + 2 * t];
        return { v, nonzero: v.filter((x) => x > 0).length };
      })
      .sort((a, b) => a.nonzero - b.nonzero);
    counts = candidates[0]!.v;
    den = 2 * D;
    mode = 'analytic-three-group';
  } else {
    const dead = new Set<string>();
    function find(start: number, left: number, remaining: readonly number[]): boolean {
      if (++nodes > r.maxSearchNodes) {
        return false;
      }
      if (remaining.some((x) => x < 0 || x > left)) return false;
      if (left === 0) return remaining.every((x) => x === 0);
      const key = start + ':' + left + ':' + remaining.join(',');
      if (dead.has(key)) return false;
      for (let j = start; j < P.length; j++) {
        const b = ind[j]!;
        if (b.some((v, i) => (v === 1 && remaining[i] === 0) || (v === 0 && remaining[i] === left)))
          continue;
        counts[j]!++;
        if (
          find(
            j,
            left - 1,
            remaining.map((v, i) => v - b[i]!),
          )
        )
          return true;
        counts[j]!--;
        if (nodes > r.maxSearchNodes) return false;
      }
      dead.add(key);
      return false;
    }
    if (!find(0, D, w))
      return {
        status:
          nodes > r.maxSearchNodes
            ? ('search-budget-exhausted' as const)
            : ('infeasible-on-declared-integer-grid' as const),
        scope,
        nodes,
      };
  }
  if (counts.some((x) => x < 0) || counts.reduce((a, b) => a + b, 0) !== den)
    throw new Error('Window mass replay failed');
  for (const [k, want] of w.entries())
    if (counts.reduce((s, x, j) => s + x * ind[j]![k]!, 0) * D !== want * den)
      throw new Error('Window overlap replay failed');
  const windows = counts.flatMap((count, j) =>
    count === 0
      ? []
      : [
          {
            duration: ratio(count, den),
            equalRateGroups: P[j]!,
            integerWindings: P[j]!.map((x) => x + 1),
          },
        ],
  );
  return {
    status: 'feasible-certified' as const,
    scope,
    mode,
    nodes,
    windows,
    minimumWindowCountCertified: n === 3,
    physicalDriveBoundCertified: false,
  };
}

interface ExactFraction {
  n: bigint;
  d: bigint;
}
function bigGcd(a: bigint, b: bigint) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function exact(n: bigint, d: bigint): ExactFraction {
  if (d === 0n) throw new Error('Zero exact window denominator');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = bigGcd(n, d);
  return { n: n / g, d: d / g };
}
const plus = (a: ExactFraction, b: ExactFraction) => exact(a.n * b.d + b.n * a.d, a.d * b.d);
const minus = (a: ExactFraction, b: ExactFraction) => exact(a.n * b.d - b.n * a.d, a.d * b.d);
const timesInt = (a: ExactFraction, b: bigint) => exact(a.n * b, a.d);
const eqInt = (a: ExactFraction, b: bigint) => a.n === a.d * b;
export interface ContinuousLockedWindowRequest {
  readonly groups: number;
  readonly totalTicks: number;
  readonly pairLockedTicks: readonly number[];
  /** Number of candidate column bases examined, not floating simplex iterations. */
  readonly maxBases: number;
}
/** Exact continuous-duration reference. Any feasible support can be reduced
 * to linearly independent columns, then extended to a full-rank basis:
 * all-singletons plus one-pair-only partitions span the constraint rows.
 * Complete basis enumeration therefore certifies both infeasibility and
 * minimum positive-window support. Budget-limited feasibility still has
 * a replayable positive certificate, but cannot claim minimum support. */
export function compileContinuousLockedWindows(r: ContinuousLockedWindowRequest) {
  if (!bounded(r.groups, 2, 5) || !bounded(r.totalTicks, 1, 64) || !bounded(r.maxBases, 1, 1000000))
    throw new RangeError('Invalid bounded continuous locking instance');
  const n = r.groups,
    D = r.totalTicks,
    E = edges(n),
    w = [...r.pairLockedTicks];
  if (w.length !== E.length || w.some((x) => !bounded(x, 0, D)))
    throw new RangeError('Invalid pair lock weights');
  const P = partitions(n),
    dim = E.length + 1,
    columns = P.map((p) => [1, ...E.map(([i, j]) => (p[i] === p[j] ? 1 : 0))]),
    target = [D, ...w];
  const scope = 'exact-continuous-partition-polytope-leading-order-not-device-control' as const;
  function solve(basis: readonly number[]) {
    // Fraction-free Bareiss elimination of augmented integer matrix.
    const a = target.map((v, i) => [...basis.map((j) => BigInt(columns[j]![i]!)), BigInt(v)]);
    let prev = 1n;
    for (let p = 0; p < dim - 1; p++) {
      const row = a.findIndex((x, i) => i >= p && x[p] !== 0n);
      if (row < 0) return null;
      if (row !== p) [a[row], a[p]] = [a[p]!, a[row]!];
      const pivot = a[p]![p]!;
      for (let i = p + 1; i < dim; i++) {
        const f = a[i]![p]!;
        for (let j = p + 1; j <= dim; j++) {
          const z = a[i]![j]! * pivot - f * a[p]![j]!;
          if (z % prev !== 0n) throw new Error('Nonintegral Bareiss step');
          a[i]![j] = z / prev;
        }
        a[i]![p] = 0n;
      }
      prev = pivot;
    }
    if (a[dim - 1]![dim - 1] === 0n) return null;
    const result: ExactFraction[] = Array.from({ length: dim }, () => exact(0n, 1n));
    for (let i = dim - 1; i >= 0; i--) {
      let z = exact(a[i]![dim]!, 1n);
      for (let j = i + 1; j < dim; j++) z = minus(z, timesInt(result[j]!, a[i]![j]!));
      const x = exact(z.n, z.d * a[i]![i]!);
      if (x.n < 0n) return null;
      result[i] = x;
    }
    return result;
  }
  let bases = 0;
  const search: {
    exhausted: boolean;
    best: { basis: number[]; values: ExactFraction[]; support: number } | null;
  } = { exhausted: false, best: null };
  function visit(start: number, basis: number[]) {
    if (basis.length === dim) {
      if (bases === r.maxBases) {
        search.exhausted = true;
        return;
      }
      bases++;
      const values = solve(basis);
      if (values === null) return;
      const support = values.filter((x) => x.n !== 0n).length;
      if (search.best === null || support < search.best.support)
        search.best = { basis: [...basis], values, support };
      return;
    }
    for (let j = start; j <= P.length - (dim - basis.length); j++) {
      visit(j + 1, [...basis, j]);
      if (search.exhausted) return;
    }
  }
  visit(0, []);
  const selected = search.best;
  if (selected === null)
    return {
      status: search.exhausted
        ? ('basis-budget-exhausted' as const)
        : ('continuous-infeasible' as const),
      scope,
      bases,
    };
  for (let i = 0; i < dim; i++) {
    const v = selected.values.reduce(
      (s, x, j) => plus(s, timesInt(x, BigInt(columns[selected.basis[j]!]![i]!))),
      exact(0n, 1n),
    );
    if (!eqInt(v, BigInt(target[i]!))) throw new Error('Continuous window basis replay failed');
  }
  return {
    status: 'feasible-certified' as const,
    bases,
    scope,
    minimumWindowCountCertified: !search.exhausted,
    windows: selected.values.flatMap((x, j) => {
      if (x.n === 0n) return [];
      const value = exact(x.n, x.d * BigInt(D)),
        p = P[selected.basis[j]!]!;
      return [
        {
          duration: { numerator: value.n.toString(), denominator: value.d.toString() },
          equalRateGroups: p,
          integerWindings: p.map((v) => v + 1),
        },
      ];
    }),
  };
}

export interface ThreeGroupLockedDriveRequest {
  readonly totalTicks: number;
  readonly pairLockedTicks: readonly [number, number, number];
  /** Optional bound on max normalized winding rate |f|T/(2pi). */
  readonly maxNormalizedDrive?: { readonly numerator: number; readonly denominator: number };
}
/** Exact minimum peak normalized drive for the three-group ideal window
 * family. For b distinct equal-rate classes, nonzero integer turns with no
 * opposite-sign pair require at least b distinct absolute windings; positive
 * 1..b attain that minimum. Merging repeated equal partitions improves
 * peak drive, leaving one free all-equal duration. The minimax of ratios
 * of positive affine lengths is attained at endpoints or pair crossings. */
export function optimizeThreeGroupLockedDrive(r: ThreeGroupLockedDriveRequest) {
  const D = r.totalTicks,
    w = r.pairLockedTicks;
  if (!bounded(D, 1, 64) || w.slice().length !== 3 || w.some((x) => !bounded(x, 0, D)))
    throw new RangeError('Invalid three-group drive target');
  const cap =
    r.maxNormalizedDrive === undefined
      ? null
      : (() => {
          const x = r.maxNormalizedDrive;
          if (!bounded(x.numerator, 1, 1_000_000) || !bounded(x.denominator, 1, 1_000_000))
            throw new RangeError('Invalid normalized drive cap');
          return exact(BigInt(x.numerator), BigInt(x.denominator));
        })();
  const [a, b, c] = w,
    s = a + b + c,
    lo = exact(BigInt(Math.max(0, s - D)), 2n),
    hi = exact(BigInt(Math.min(a, b, c)), 1n);
  const compare = (x: ExactFraction, y: ExactFraction) => x.n * y.d - y.n * x.d;
  const out = (x: ExactFraction) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
  const scope = 'minimum-ideal-three-group-normalized-winding-rate-not-device-bandwidth' as const;
  if (compare(lo, hi) > 0n) return { status: 'continuous-infeasible' as const, scope };
  const P = partitions(3);
  const terms = [
    { A: 0, B: 1, k: 1 },
    { A: a, B: -1, k: 2 },
    { A: b, B: -1, k: 2 },
    { A: c, B: -1, k: 2 },
    { A: D - s, B: 2, k: 3 },
  ];
  const candidates = [lo, hi];
  for (let i = 0; i < terms.length; i++)
    for (let j = i + 1; j < terms.length; j++) {
      const x = terms[i]!,
        y = terms[j]!,
        den = x.k * y.B - y.k * x.B;
      if (den === 0) continue;
      const v = exact(BigInt(y.k * x.A - x.k * y.A), BigInt(den));
      if (compare(v, lo) >= 0n && compare(v, hi) <= 0n) candidates.push(v);
    }
  let best: {
    r: ExactFraction;
    peak: ExactFraction;
    lengths: ExactFraction[];
    support: number;
  } | null = null;
  for (const x of candidates) {
    const lengths = terms.map((t) => plus(exact(BigInt(t.A), 1n), timesInt(x, BigInt(t.B))));
    if (lengths.some((t) => t.n < 0n)) throw new Error('Negative candidate window');
    let peak = exact(0n, 1n),
      support = 0;
    for (const [i, l] of lengths.entries())
      if (l.n !== 0n) {
        support++;
        const value = exact(BigInt(terms[i]!.k * D) * l.d, l.n);
        if (compare(peak, value) < 0n) peak = value;
      }
    if (
      best === null ||
      compare(peak, best.peak) < 0n ||
      (compare(peak, best.peak) === 0n && support < best.support)
    )
      best = { r: x, peak, lengths, support };
  }
  if (best === null) throw new Error('Missing drive candidate');
  const windows = best.lengths.flatMap((l, i) =>
    l.n === 0n
      ? []
      : [
          {
            duration: out(exact(l.n, l.d * BigInt(D))),
            equalRateGroups: P[i]!,
            integerWindings: P[i]!.map((x) => x + 1),
          },
        ],
  );
  return {
    status: 'optimal-ideal-drive' as const,
    scope,
    peakNormalizedDrive: out(best.peak),
    allEqualFraction: out(exact(best.r.n, best.r.d * BigInt(D))),
    candidatesEvaluated: candidates.length,
    windows,
    meetsDeclaredNormalizedDriveCap: cap === null ? null : compare(best.peak, cap) <= 0n,
  };
}

interface WindowRationalInput {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface LockedWindowAuditRequest {
  readonly groups: number;
  readonly totalTicks: number;
  readonly pairLockedTicks: readonly number[];
  readonly windows: ReadonlyArray<{
    readonly duration: WindowRationalInput;
    readonly integerWindings: readonly number[];
    readonly equalRateGroups?: readonly number[];
  }>;
  readonly maxNormalizedDrive?: WindowRationalInput;
}
function positiveDecimal(x: number | string) {
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x) || x <= 0) throw new RangeError('Invalid window positive integer');
    return BigInt(x);
  }
  if (x.length < 1 || x.length > 128 || !/^[1-9][0-9]*$/.test(x))
    throw new RangeError('Invalid window positive integer');
  return BigInt(x);
}
function readPositiveRatio(r: WindowRationalInput) {
  return exact(positiveDecimal(r.numerator), positiveDecimal(r.denominator));
}
/** Independent replay of actual integer turns and rational windows.
 * Matching labels alone do not certify a schedule. The sum and single-site
 * overlaps vanish only when their integer windings are nonzero; positive
 * cap checks are likewise separate from overlap validity. */
export function auditLockedWindowSchedule(r: LockedWindowAuditRequest) {
  if (
    !bounded(r.groups, 2, 5) ||
    !bounded(r.totalTicks, 1, 64) ||
    r.windows.length < 1 ||
    r.windows.length > 64
  )
    throw new RangeError('Invalid locking audit dimensions');
  const E = edges(r.groups),
    w = r.pairLockedTicks,
    D = BigInt(r.totalTicks);
  if (w.length !== E.length || w.some((x) => !bounded(x, 0, r.totalTicks)))
    throw new RangeError('Invalid locking audit target');
  const cap = r.maxNormalizedDrive === undefined ? null : readPositiveRatio(r.maxNormalizedDrive);
  const out = (x: ExactFraction) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
  const compare = (a: ExactFraction, b: ExactFraction) => a.n * b.d - b.n * a.d;
  let total = exact(0n, 1n),
    peak = exact(0n, 1n);
  const got = E.map(() => exact(0n, 1n));
  const scope = 'independent-ideal-integer-turn-overlap-replay-not-device-bandwidth' as const;
  for (const [wi, window] of r.windows.entries()) {
    const p = readPositiveRatio(window.duration),
      f = window.integerWindings;
    if (
      f.length !== r.groups ||
      f.some((x) => !Number.isSafeInteger(x) || x === 0 || Math.abs(x) > 1_000_000)
    )
      return {
        status: 'invalid' as const,
        reason: 'non-winding-local-field-or-invalid-integer',
        window: wi,
        scope,
      };
    if (
      window.equalRateGroups !== undefined &&
      (window.equalRateGroups.length !== r.groups ||
        window.equalRateGroups.some((x) => !bounded(x, 0, r.groups - 1)))
    )
      return { status: 'invalid' as const, reason: 'invalid-rate-class-label', window: wi, scope };
    total = plus(total, p);
    const rate = exact(BigInt(Math.max(...f.map(Math.abs))) * p.d, p.n);
    if (compare(rate, peak) > 0n) peak = rate;
    for (const [k, [i, j]] of E.entries()) {
      if (f[i]! + f[j]! === 0)
        return {
          status: 'invalid' as const,
          reason: 'locked-phase-sum',
          window: wi,
          pair: [i, j],
          scope,
        };
      const locked = f[i] === f[j];
      if (
        window.equalRateGroups !== undefined &&
        locked !== (window.equalRateGroups[i] === window.equalRateGroups[j])
      )
        return {
          status: 'invalid' as const,
          reason: 'inconsistent-rate-class-label',
          window: wi,
          pair: [i, j],
          scope,
        };
      if (locked) got[k] = plus(got[k]!, p);
    }
  }
  if (!eqInt(total, 1n))
    return { status: 'invalid' as const, reason: 'duration-mass-mismatch', scope };
  for (const [i, v] of got.entries())
    if (v.n * D !== v.d * BigInt(w[i]!))
      return { status: 'invalid' as const, reason: 'pair-lock-mismatch', pair: E[i]!, scope };
  return {
    status: 'verified-ideal-overlaps' as const,
    scope,
    peakNormalizedDrive: out(peak),
    pairLockedFractions: got.map(out),
    meetsDeclaredNormalizedDriveCap: cap === null ? null : compare(peak, cap) <= 0n,
  };
}

export interface ContinuousLockedWindowSimplexRequest {
  readonly groups: number;
  readonly totalTicks: number;
  readonly pairLockedTicks: readonly number[];
  readonly maxPivots: number;
}
/** Exact rational phase-I simplex for continuous locking feasibility.
 * Bland's index rule handles degeneracy. Positive optimal artificial mass
 * returns a separately replayed Farkas certificate; zero mass returns a
 * separately replayed partition schedule. No minimum-window claim. */
export function compileContinuousLockedWindowsSimplex(r: ContinuousLockedWindowSimplexRequest) {
  if (!bounded(r.groups, 2, 5) || !bounded(r.totalTicks, 1, 64) || !bounded(r.maxPivots, 1, 100000))
    throw new RangeError('Invalid bounded continuous simplex request');
  const E = edges(r.groups),
    w = r.pairLockedTicks,
    D = r.totalTicks,
    P = partitions(r.groups),
    m = E.length + 1,
    n = P.length,
    N = n + m;
  if (w.length !== E.length || w.some((x) => !bounded(x, 0, D)))
    throw new RangeError('Invalid simplex locking weights');
  const cols = P.map((p) => [1, ...E.map(([i, j]) => (p[i] === p[j] ? 1 : 0))]),
    b = [D, ...w];
  const product = (a: ExactFraction, b: ExactFraction) => exact(a.n * b.n, a.d * b.d);
  const divide = (a: ExactFraction, b: ExactFraction) => exact(a.n * b.d, a.d * b.n);
  const compare = (a: ExactFraction, b: ExactFraction) => a.n * b.d - b.n * a.d;
  const output = (a: ExactFraction) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
  const zero = exact(0n, 1n),
    one = exact(1n, 1n);
  const tableau = Array.from({ length: m }, (_, i) =>
    Array.from({ length: N + 1 }, (_, j) =>
      j < n
        ? exact(BigInt(cols[j]![i]!), 1n)
        : j < N
          ? j - n === i
            ? one
            : zero
          : exact(BigInt(b[i]!), 1n),
    ),
  );
  const basis = Array.from({ length: m }, (_, i) => n + i);
  const scope =
    'exact-phase-one-continuous-partition-feasibility-not-minimum-window-or-device-control' as const;
  let pivots = 0;
  for (;;) {
    let entering = -1;
    for (let j = 0; j < N; j++) {
      if (basis.includes(j)) continue;
      let rc = j < n ? zero : one;
      for (let i = 0; i < m; i++) if (basis[i]! >= n) rc = minus(rc, tableau[i]![j]!);
      if (rc.n < 0n) {
        entering = j;
        break;
      }
    }
    if (entering < 0) break;
    if (pivots === r.maxPivots) return { status: 'pivot-budget-exhausted' as const, pivots, scope };
    let leaving = -1,
      min: ExactFraction | null = null;
    for (let i = 0; i < m; i++) {
      const a = tableau[i]![entering]!;
      if (a.n <= 0n) continue;
      const ratio = divide(tableau[i]![N]!, a);
      if (ratio.n < 0n) throw new Error('Phase-I feasibility lost');
      if (
        min === null ||
        compare(ratio, min) < 0n ||
        (compare(ratio, min) === 0n && basis[i]! < basis[leaving]!)
      ) {
        min = ratio;
        leaving = i;
      }
    }
    if (leaving < 0) throw new Error('Nonnegative phase-I objective cannot be unbounded');
    const pivot = tableau[leaving]![entering]!;
    tableau[leaving] = tableau[leaving]!.map((x) => divide(x, pivot));
    for (let i = 0; i < m; i++)
      if (i !== leaving) {
        const k = tableau[i]![entering]!;
        if (k.n !== 0n)
          tableau[i] = tableau[i]!.map((x, j) => minus(x, product(k, tableau[leaving]![j]!)));
      }
    basis[leaving] = entering;
    pivots++;
  }
  let objective = zero;
  for (let i = 0; i < m; i++) if (basis[i]! >= n) objective = plus(objective, tableau[i]![N]!);
  if (objective.n < 0n) throw new Error('Negative phase-I mass');
  if (objective.n > 0n) {
    const y = Array.from({ length: m }, (_, j) =>
      basis.reduce((s, v, i) => (v >= n ? plus(s, tableau[i]![n + j]!) : s), zero),
    );
    for (const col of cols)
      if (col.reduce((s, v, i) => plus(s, timesInt(y[i]!, BigInt(v))), zero).n > 0n)
        throw new Error('Invalid Farkas column bound');
    const contradiction = b.reduce((s, v, i) => plus(s, timesInt(y[i]!, BigInt(v))), zero);
    if (contradiction.n <= 0n || compare(contradiction, objective) !== 0n)
      throw new Error('Invalid Farkas positive objective');
    return {
      status: 'continuous-infeasible-certified' as const,
      pivots,
      scope,
      dualWitness: y.map(output),
      contradiction: output(contradiction),
    };
  }
  const values = P.map(() => zero);
  for (let i = 0; i < m; i++)
    if (basis[i]! < n) {
      const v = tableau[i]![N]!;
      if (v.n < 0n) throw new Error('Negative window mass after phase I');
      values[basis[i]!] = v;
    }
  for (let i = 0; i < m; i++) {
    const got = values.reduce((s, v, j) => plus(s, timesInt(v, BigInt(cols[j]![i]!))), zero);
    if (!eqInt(got, BigInt(b[i]!))) throw new Error('Phase-I exact window replay failed');
  }
  return {
    status: 'feasible-certified' as const,
    pivots,
    scope,
    minimumWindowCountCertified: false,
    windows: values.flatMap((v, j) => {
      if (v.n === 0n) return [];
      const p = P[j]!;
      return [
        {
          duration: output(exact(v.n, v.d * BigInt(D))),
          equalRateGroups: p,
          integerWindings: p.map((x) => x + 1),
        },
      ];
    }),
  };
}
