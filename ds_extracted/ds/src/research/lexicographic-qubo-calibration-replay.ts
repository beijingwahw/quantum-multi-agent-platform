import type {
  LexicographicQuboRequest,
  calibrateLexicographicQubo,
} from './lexicographic-qubo-calibration.js';
export type LexicographicQuboCalibrationReport = ReturnType<typeof calibrateLexicographicQubo>;
interface Fraction {
  n: bigint;
  d: bigint;
}
function gcd(a: bigint, b: bigint) {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function fraction(n: bigint, d: bigint): Fraction {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const compare = (a: Fraction, b: Fraction) => a.n * b.d - b.n * a.d;
const floor = (a: Fraction) => (a.n >= 0n ? a.n / a.d : -((-a.n + a.d - 1n) / a.d));
const wire = (a: Fraction) => ({ numerator: String(a.n), denominator: String(a.d) });
/** Independent exhaustive tuple-prefix and combined-polynomial audit of
 * the strict additive-error lexicographic penalty certificate. */
export function verifyLexicographicQuboCalibration(
  input: LexicographicQuboRequest,
  claimed: LexicographicQuboCalibrationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !valid(r.variables, 1, 16) ||
    !valid(r.criteria.length, 2, 8) ||
    !valid(r.additiveTolerance, 0, 1_000_000_000) ||
    !valid(r.maxStates, 1, 65536) ||
    !valid(r.maxWork, 1, 50_000_000) ||
    !valid(r.maxWeightedSolves, 0, 128)
  )
    throw new RangeError('Invalid bounded lexicographic replay request');
  const N = 2 ** r.variables,
    ids = new Set<string>();
  if (N > r.maxStates) throw new RangeError('Lexicographic replay state cap exceeded');
  let work = 0;
  for (const c of r.criteria) {
    if (
      !c.id.trim() ||
      c.id.length > 128 ||
      ids.has(c.id) ||
      !valid(c.constant, -1e9, 1e9) ||
      c.linear.length !== r.variables ||
      c.linear.some((x) => !valid(x, -1e9, 1e9)) ||
      c.couplings.length > (r.variables * (r.variables - 1)) / 2
    )
      throw new RangeError('Invalid lexicographic replay criterion');
    ids.add(c.id);
    const pairs = new Set<string>();
    for (const e of c.couplings) {
      const key = e.i + ':' + e.j;
      if (
        !valid(e.i, 0, r.variables - 1) ||
        !valid(e.j, 0, r.variables - 1) ||
        e.i >= e.j ||
        pairs.has(key) ||
        !valid(e.coefficient, -1e9, 1e9)
      )
        throw new RangeError('Invalid replay coupling');
      pairs.add(key);
    }
    work += N * (c.linear.length + c.couplings.length + 1);
  }
  if (work > r.maxWork) return mismatch('tuple census exceeds work cap');
  const tuples = Array.from({ length: N }, (_, mask) => {
    const bits = Array.from({ length: r.variables }, (_, i) => BigInt((mask >> i) & 1));
    return r.criteria.map(
      (c) =>
        BigInt(c.constant) +
        c.linear.reduce((s, v, i) => s + BigInt(v) * bits[i]!, 0n) +
        c.couplings.reduce((s, e) => s + BigInt(e.coefficient) * bits[e.i]! * bits[e.j]!, 0n),
    );
  });
  const lex = (a: bigint[], b: bigint[], k: number) => {
      for (let i = 0; i < k; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
      return 0;
    },
    minima = [0];
  for (let k = 1; k <= r.criteria.length; k++) {
    let best = 0;
    for (let x = 1; x < N; x++) if (lex(tuples[x]!, tuples[best]!, k) < 0) best = x;
    minima[k] = best;
  }
  let scalar = tuples.map((x) => x[0]!),
    weights = [1n],
    offset = 0n,
    solves = 0;
  const eps = BigInt(r.additiveTolerance),
    stages = [];
  if (p.stages.length !== r.criteria.length - 1) return mismatch('stage population differs');
  // Producer preserves the previous optimal representative in exact prefix ties,
  // so independently select the best secondary with the prior representative first.
  let previous = minima[1]!;
  for (let k = 1; k < r.criteria.length; k++) {
    work += (k + 3) * N;
    const gstar = scalar[previous]!,
      F = tuples.map((x) => x[k]!);
    let best = previous;
    for (let x = 0; x < N; x++)
      if (lex(tuples[x]!, tuples[previous]!, k) === 0 && F[x]! < F[best]!) best = x;
    if (lex(tuples[best]!, tuples[minima[k + 1]!]!, k + 1) !== 0)
      return mismatch('independent lex minimum differs');
    let critical: Fraction | null = null,
      criticalState: number | null = null;
    for (let x = 0; x < N; x++) {
      const delta = scalar[x]! - gstar;
      if (delta < 0n) return mismatch('previous priority scalarization failed');
      if (delta === 0n) continue;
      const ratio = fraction(F[best]! - F[x]! + eps, delta);
      if (critical === null || compare(ratio, critical) > 0n) {
        critical = ratio;
        criticalState = x;
      }
    }
    const multiplier =
      critical === null ? 1n : floor(critical) + 1n > 1n ? floor(critical) + 1n : 1n;
    let lambda: Fraction = { n: 1n, d: 1n },
      traceStatus = 'budget-exhausted';
    const trace = [];
    while (solves < r.maxWeightedSolves) {
      work += N;
      solves++;
      let selected = 0;
      const energy = (x: number) => lambda.n * (scalar[x]! - gstar) + lambda.d * F[x]!;
      for (let x = 1; x < N; x++)
        if (
          energy(x) < energy(selected) ||
          (energy(x) === energy(selected) && scalar[x]! > scalar[selected]!)
        )
          selected = x;
      const gap = scalar[selected]! - gstar;
      trace.push({
        weight: wire(lambda),
        state: selected,
        primaryGap: String(gap),
        secondary: String(F[selected]!),
      });
      if (gap === 0n) {
        if (F[selected] !== F[best]) return mismatch('weighted trace endpoint secondary differs');
        traceStatus = 'complete';
        break;
      }
      const breakpoint = fraction(F[previous]! - F[selected]!, gap);
      if (compare(breakpoint, lambda) < 0n) return mismatch('invalid breakpoint ordering');
      lambda = compare(breakpoint, lambda) === 0n ? { n: floor(lambda) + 1n, d: 1n } : breakpoint;
    }
    weights = [...weights.map((w) => w * multiplier), 1n];
    offset = multiplier * (offset - gstar);
    // Recompute scalar from the original weighted criteria, not a recurrence.
    scalar = tuples.map((t) => weights.reduce((s, w, i) => s + w * t[i]!, offset));
    let minBad: bigint | null = null,
      minSecondary: bigint | null = null;
    for (let x = 0; x < N; x++) {
      const gap = scalar[x]! - scalar[best]!;
      if (gap < 0n) return mismatch('weighted lexicographic scalar minimum differs');
      if (lex(tuples[x]!, tuples[best]!, k) !== 0) {
        if (minBad === null || gap < minBad) minBad = gap;
      } else if (gap > 0n && (minSecondary === null || gap < minSecondary)) minSecondary = gap;
    }
    if (minBad !== null && minBad <= eps) return mismatch('strict additive separation fails');
    stages.push({
      criterion: r.criteria[k]!.id,
      strictIntegerMultiplier: String(multiplier),
      robustCriticalWeight: critical ? wire(critical) : null,
      criticalState,
      minimumEarlierPriorityViolationGap: minBad === null ? null : String(minBad),
      minimumSamePrefixCostGap: minSecondary === null ? null : String(minSecondary),
      everyToleranceResponseLexOptimal: minSecondary === null || minSecondary > eps,
      exactBreakpointTraceStatus: traceStatus,
      exactBreakpointTrace: trace,
    });
    previous = best;
  }
  if (work > r.maxWork) return mismatch('weighted replay work exceeds cap');
  const linear = Array<bigint>(r.variables).fill(0n),
    couplings = new Map<string, bigint>();
  let constant = offset;
  for (const [i, c] of r.criteria.entries()) {
    const w = weights[i]!;
    constant += w * BigInt(c.constant);
    for (const [j, v] of c.linear.entries()) linear[j] = linear[j]! + w * BigInt(v);
    for (const e of c.couplings) {
      const key = e.i + ':' + e.j;
      couplings.set(key, (couplings.get(key) ?? 0n) + w * BigInt(e.coefficient));
    }
  }
  const weightedQubo = {
    constant: String(constant),
    linear: linear.map(String),
    couplings: [...couplings].flatMap(([key, v]) =>
      v === 0n
        ? []
        : [{ i: Number(key.split(':')[0]), j: Number(key.split(':')[1]), coefficient: String(v) }],
    ),
  };
  // Check every actual combined polynomial energy against the independent tuple scalar.
  for (let x = 0; x < N; x++) {
    const e =
      BigInt(weightedQubo.constant) +
      weightedQubo.linear.reduce((s, v, i) => s + (((x >> i) & 1) !== 0 ? BigInt(v) : 0n), 0n) +
      weightedQubo.couplings.reduce(
        (s, v) =>
          s + (((x >> v.i) & 1) !== 0 && ((x >> v.j) & 1) !== 0 ? BigInt(v.coefficient) : 0n),
        0n,
      );
    if (e !== scalar[x]) return mismatch('combined polynomial differs from weighted tuple energy');
  }
  const near = scalar.filter((e) => e - scalar[previous]! <= eps).length;
  if (
    JSON.stringify([
      p.state,
      p.lexicographicMinimum,
      p.weights,
      p.weightedQubo,
      p.stages,
      p.nearOptimalStates,
      p.states,
      p.weightedSolves,
      p.work,
      p.scope,
    ]) !==
    JSON.stringify([
      previous,
      tuples[previous]!.map(String),
      weights.map(String),
      weightedQubo,
      stages,
      near,
      N,
      solves,
      work,
      'exact-classical-bounded-priority-and-additive-gap-not-annealer-performance',
    ])
  )
    return mismatch('complete strict weights, polynomial, gap or breakpoint trace differs');
  return {
    status: 'verified-exact-lexicographic-QUBO-calibration' as const,
    certificate: {
      lexicographicMinimum: tuples[previous]!.map(String),
      weights: weights.map(String),
      nearOptimalStates: near,
      hardwareExecuted: false as const,
    },
  };
}
