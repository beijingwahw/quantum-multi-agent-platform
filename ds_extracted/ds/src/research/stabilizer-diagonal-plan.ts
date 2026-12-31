import { createHash } from 'node:crypto';
import {
  buildStabilizerMeasurementSubgroup,
  exactWalshTransform,
} from './stabilizer-measurement-menu.js';
export interface StabilizerDiagonalPlanRequest {
  readonly qubits: number;
  readonly observable: ReadonlyArray<{ readonly pauli: string; readonly coefficient: number }>;
  readonly totalShots: number;
  readonly maxAllocationIterations: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly scalarOffset: number;
    readonly settings: ReadonlyArray<{
      readonly id: string;
      readonly generators: readonly string[];
      readonly diagonalValues: readonly number[];
    }>;
  }>;
}
type F = { n: bigint; d: bigint };
const abs = (v: bigint) => (v < 0n ? -v : v);
const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
const id = (v: string) => typeof v === 'string' && v.trim().length > 0;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return abs(a);
}
function f(n: bigint, d: bigint): F {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
const show = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
function addTerm(m: Map<string, bigint>, w: string, c: bigint) {
  const v = (m.get(w) ?? 0n) + c;
  if (v === 0n) m.delete(w);
  else m.set(w, v);
}
function variance(ranges: readonly bigint[], counts: readonly number[]): F {
  return ranges.reduce(
    (v, r, i) => (r === 0n ? v : add(v, f(r * r, 4n * BigInt(counts[i]!)))),
    f(0n, 1n),
  );
}
/** Exact discrete convex allocation: compare the next receiver gain
 * and last donor gain. No improving unit exchange is a global certificate;
 * batch transfers use monotonic marginal differences, not an unsafe
 * continuous rounding claim. */
function allocation(ranges: readonly bigint[], T: number, maxIterations: number) {
  const active = ranges.map((r, i) => ({ r, i })).filter((v) => v.r > 0n);
  const balanced = new Array<number>(ranges.length).fill(0);
  if (active.length === 0)
    return { balanced, optimal: [...balanced], status: 'optimal' as const, iterations: 0 };
  if (T < active.length) return null;
  const remaining = BigInt(T - active.length),
    total = active.reduce((a, v) => a + v.r, 0n);
  const remainder = active.map(({ r, i }) => {
    const q = remaining * r;
    balanced[i] = 1 + Number(q / total);
    return { i, remainder: q % total };
  });
  remainder.sort((a, b) =>
    a.remainder > b.remainder ? -1 : a.remainder < b.remainder ? 1 : a.i - b.i,
  );
  const leftover = T - balanced.reduce((a, b) => a + b, 0);
  for (let i = 0; i < leftover; i++) balanced[remainder[i]!.i]!++;
  const optimal = [...balanced];
  const gain = (i: number, t: number) => f(ranges[i]! * ranges[i]!, BigInt(t) * BigInt(t + 1));
  let iterations = 0;
  for (;;) {
    let receiver = active[0]!.i,
      donor: number | undefined;
    for (const { i } of active) {
      if (cmp(gain(i, optimal[i]!), gain(receiver, optimal[receiver]!)) > 0n) receiver = i;
      if (
        optimal[i]! > 1 &&
        (donor === undefined ||
          cmp(gain(i, optimal[i]! - 1), gain(donor, optimal[donor]! - 1)) < 0n)
      )
        donor = i;
    }
    if (
      donor === undefined ||
      cmp(gain(receiver, optimal[receiver]!), gain(donor, optimal[donor]! - 1)) <= 0n
    )
      return { balanced, optimal, status: 'optimal' as const, iterations };
    if (iterations >= maxIterations)
      return { balanced, optimal, status: 'budget-exhausted' as const, iterations };
    if (receiver === donor) throw new Error('Marginal exchange invariant failed');
    const a = optimal[receiver]!,
      b = optimal[donor]!;
    let lo = 0,
      hi = b - 1;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (cmp(gain(receiver, a + mid), gain(donor, b - mid - 1)) > 0n) lo = mid + 1;
      else hi = mid;
    }
    if (lo < 1) throw new Error('Empty improving exchange');
    optimal[receiver]! += lo;
    optimal[donor]! -= lo;
    iterations++;
  }
}
/** arXiv:2407.19499v3 Sec. VIII, exact tractable stabilizer-basis
 * special case. Independently reconstruct each supplied diagonal table by
 * Walsh characters, preserve scalar offset and give an arbitrary-state
 * residual L1 norm upper bound. Merge identical ordered bases, show the
 * paper's largest-remainder allocation and certify or withhold integer
 * variance optimum. No general SRDD fitting or measured quantum advantage. */
export function planStabilizerDiagonalMeasurements(r: StabilizerDiagonalPlanRequest) {
  const n = r.qubits;
  if (
    !safe(n) ||
    n < 1 ||
    n > 12 ||
    !safe(r.totalShots) ||
    !safe(r.maxAllocationIterations) ||
    r.maxAllocationIterations < 1 ||
    r.maxAllocationIterations > 10000 ||
    r.observable.length < 1 ||
    r.observable.length > 4096 ||
    r.candidates.length < 1 ||
    r.candidates.length > 32
  )
    throw new RangeError('Invalid bounded diagonal measurement plan');
  const N = 2 ** n,
    D = BigInt(N),
    I = 'I'.repeat(n);
  const target = new Map<string, bigint>(),
    seen = new Set<string>();
  for (const t of r.observable) {
    if (
      typeof t.pauli !== 'string' ||
      t.pauli.length !== n ||
      /[^IXYZ]/.test(t.pauli) ||
      !Number.isSafeInteger(t.coefficient) ||
      seen.has(t.pauli)
    )
      throw new RangeError('Invalid observable coefficients');
    seen.add(t.pauli);
    addTerm(target, t.pauli, BigInt(t.coefficient) * D);
  }
  let work = 0;
  const candidateIds = new Set<string>();
  const results = r.candidates.map((candidate) => {
    if (
      !id(candidate.id) ||
      candidateIds.has(candidate.id) ||
      !Number.isSafeInteger(candidate.scalarOffset) ||
      candidate.settings.length > 64
    )
      throw new RangeError('Invalid diagonal decomposition candidate');
    candidateIds.add(candidate.id);
    const merged = new Map<
      string,
      { ids: string[]; generators: readonly string[]; values: bigint[] }
    >();
    const ids = new Set<string>();
    for (const s of candidate.settings) {
      if (
        !id(s.id) ||
        ids.has(s.id) ||
        s.diagonalValues.length !== N ||
        Array.from(s.diagonalValues).some((v) => !Number.isSafeInteger(v))
      )
        throw new RangeError('Invalid diagonal setting table');
      ids.add(s.id);
      work += N * n;
      if (work > 2_000_000) throw new RangeError('Diagonal decomposition work budget exceeded');
      const key = JSON.stringify(s.generators),
        prior = merged.get(key);
      if (prior) {
        prior.ids.push(s.id);
        for (let i = 0; i < N; i++) prior.values[i]! += BigInt(s.diagonalValues[i]!);
      } else
        merged.set(key, {
          ids: [s.id],
          generators: s.generators,
          values: s.diagonalValues.map(BigInt),
        });
    }
    const reconstructed = new Map<string, bigint>();
    addTerm(reconstructed, I, BigInt(candidate.scalarOffset) * D);
    const ranges: bigint[] = [];
    for (const s of merged.values()) {
      const subgroup = buildStabilizerMeasurementSubgroup(n, s.generators);
      const coeff = exactWalshTransform(s.values);
      for (const [i, g] of subgroup.entries()) addTerm(reconstructed, g.word, g.sign * coeff[i]!);
      let lo = s.values[0]!,
        hi = lo;
      for (const v of s.values) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      ranges.push(hi - lo);
    }
    const residual = new Map(target);
    for (const [w, c] of reconstructed) addTerm(residual, w, -c);
    const bias = f(
      [...residual.values()].reduce((a, c) => a + abs(c), 0n),
      D,
    );
    const biasSq = f(bias.n * bias.n, bias.d * bias.d);
    const alloc = allocation(ranges, r.totalShots, r.maxAllocationIterations);
    const activeSettings = ranges.filter((x) => x > 0n).length;
    const balancedVariance = alloc ? variance(ranges, alloc.balanced) : null;
    const optimumVariance = alloc ? variance(ranges, alloc.optimal) : null;
    const mse = optimumVariance ? add(biasSq, optimumVariance) : null;
    const result = {
      id: candidate.id,
      activeSettings,
      mergedSettings: merged.size,
      exactReconstruction: residual.size === 0,
      residualTerms: [...residual]
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([pauli, c]) => ({ pauli, coefficient: show(f(c, D)) })),
      arbitraryStateBiasUpper: show(bias),
      allocation:
        alloc === null
          ? null
          : {
              status: alloc.status,
              iterations: alloc.iterations,
              settings: [...merged.values()].map((s, i) => ({
                sourceSettingIds: s.ids,
                range: ranges[i]!.toString(),
                balancedShots: alloc.balanced[i]!,
                selectedShots: alloc.optimal[i]!,
              })),
              balancedVarianceUpper: show(balancedVariance!),
              selectedVarianceUpper: show(optimumVariance!),
            },
      totalMseUpper: mse ? show(mse) : null,
    };
    return { result, mse };
  });
  const feasible = results
    .filter((x) => x.mse !== null)
    .sort((a, b) =>
      cmp(a.mse!, b.mse!) < 0n
        ? -1
        : cmp(a.mse!, b.mse!) > 0n
          ? 1
          : a.result.id < b.result.id
            ? -1
            : 1,
    );
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    totalShots: r.totalShots,
    candidates: results.map((x) => x.result),
    selectedCandidate: feasible[0]?.result.id ?? null,
    allFeasibleAllocationsProvenOptimal:
      feasible.length > 0 && feasible.every((x) => x.result.allocation?.status === 'optimal'),
    selectionStatus:
      feasible.length === 0
        ? ('no-feasible-candidate' as const)
        : feasible.every((x) => x.result.allocation?.status === 'optimal')
          ? ('optimal-within-declared-menu' as const)
          : ('best-verified-feasible-not-global-optimum' as const),
    samplingAssumption: 'independent-shots-across-distinct-merged-bases' as const,
    scope:
      'finite-stabilizer-diagonal-decomposition-and-state-independent-mse-proxy-not-general-SRDD' as const,
  };
}
