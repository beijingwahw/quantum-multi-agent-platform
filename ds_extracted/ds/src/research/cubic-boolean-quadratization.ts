import { createHash } from 'node:crypto';
export interface CubicBooleanQuadratizationRequest {
  readonly contextId: string;
  readonly variables: readonly string[];
  readonly objectiveSense: 'minimize' | 'maximize';
  readonly terms: ReadonlyArray<{
    readonly variables: readonly number[];
    readonly coefficient: number | string;
  }>;
  readonly maxWork: number;
  /** Optional exact peak/sum penalty optimization over the chosen minimum pair cover. */
  readonly maxAllocationWork?: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const arr = (x: unknown): boolean => Array.isArray(x);
function integer(v: number | string) {
  if (
    (typeof v === 'number' && !Number.isSafeInteger(v)) ||
    (typeof v === 'string' && !/^(0|-?[1-9][0-9]{0,1023})$/.test(v)) ||
    (typeof v !== 'number' && typeof v !== 'string')
  )
    throw new RangeError('Invalid exact cubic coefficient');
  return BigInt(v);
}
const key = (a: readonly number[]) => a.join(',');
const unpack = (k: string) => (k === '' ? [] : k.split(',').map(Number));
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Exact minimum pair-substitution cover of nonzero cubic Boolean terms,
 * followed by Rosenberg penalties. For each auxiliary y, the assigned
 * coefficient function is linear in original bits distinct from its pair.
 * Its exact absolute envelope is max(sum positives, -sum negatives).
 * Penalty one unit above this makes every inconsistent y strictly worse.
 * Minimum ancillas is only in the pair-substitution family. */
export function quadratizeCubicBoolean(input: CubicBooleanQuadratizationRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !arr(r.variables) ||
    r.variables.length < 1 ||
    r.variables.length > 128 ||
    !r.variables.every(id) ||
    new Set(r.variables).size !== r.variables.length ||
    !['minimize', 'maximize'].includes(r.objectiveSense) ||
    !arr(r.terms) ||
    r.terms.length > 4096 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20000000 ||
    (r.maxAllocationWork !== undefined &&
      (!Number.isSafeInteger(r.maxAllocationWork) ||
        r.maxAllocationWork < 1 ||
        r.maxAllocationWork > 20000000))
  )
    throw new RangeError('Invalid bounded cubic quadratization request');
  const n = r.variables.length,
    sign = r.objectiveSense === 'minimize' ? 1n : -1n,
    poly = new Map<string, bigint>();
  function add(m: Map<string, bigint>, k: string, v: bigint) {
    const sum = (m.get(k) ?? 0n) + v;
    if (sum === 0n) m.delete(k);
    else m.set(k, sum);
  }
  for (const t of r.terms) {
    if (
      !arr(t.variables) ||
      t.variables.length > 3 ||
      new Set(t.variables).size !== t.variables.length ||
      !Array.from(t.variables).every((i) => Number.isSafeInteger(i) && i >= 0 && i < n)
    )
      throw new RangeError('Invalid cubic monomial support');
    add(poly, key([...t.variables].sort((a, b) => a - b)), sign * integer(t.coefficient));
  }
  const cubic = [...poly]
    .filter(([k]) => unpack(k).length === 3)
    .map(([k, value]) => ({ vars: unpack(k), value }));
  if (cubic.length > 256) throw new RangeError('Cubic cover population exceeded');
  const pairs = new Map<string, bigint>();
  const choices = cubic.map((t, i) => {
    const [a, b, c] = t.vars,
      ps = [
        [a!, b!],
        [a!, c!],
        [b!, c!],
      ].map(key);
    for (const p of ps) pairs.set(p, (pairs.get(p) ?? 0n) | (1n << BigInt(i)));
    return ps;
  });
  const full = (1n << BigInt(cubic.length)) - 1n;
  let work = 0;
  const charge = (x = 1) => {
    work += x;
    if (work > r.maxWork) throw new RangeError('Cubic ancilla cover work exhausted');
  };
  let covered = 0n;
  const initial: string[] = [];
  for (const [i, ps] of choices.entries()) {
    charge();
    if ((covered & (1n << BigInt(i))) === 0n) {
      initial.push(ps[0]!);
      covered |= pairs.get(ps[0]!)!;
    }
  }
  if (covered !== full) throw new Error('Initial cubic pair cover incomplete');
  let best = initial;
  const memo = new Map<bigint, number>(),
    current: string[] = [];
  function search(mask: bigint) {
    charge();
    if (mask === full) {
      if (current.length < best.length) best = [...current];
      return;
    }
    if (current.length >= best.length - 1) return;
    const previous = memo.get(mask);
    if (previous !== undefined && previous <= current.length) return;
    memo.set(mask, current.length);
    let i = 0;
    while ((mask & (1n << BigInt(i))) !== 0n) {
      charge();
      i++;
    }
    for (const p of choices[i]!) {
      charge();
      current.push(p);
      search(mask | pairs.get(p)!);
      current.pop();
    }
  }
  search(0n);
  const selected = [...best].sort((x, y) => {
    const a = unpack(x),
      b = unpack(y);
    return a[0]! - b[0]! || a[1]! - b[1]!;
  });
  const out = new Map<string, bigint>();
  for (const [k, v] of poly) if (unpack(k).length <= 2) add(out, k, v);
  const candidates = choices.map((ps) => selected.flatMap((p, i) => (ps.includes(p) ? [i] : [])));
  let allocation = candidates.map((c) => {
    if (c.length === 0) throw new Error('Uncovered cubic term');
    return c[0]!;
  });
  function objective(assignment: readonly number[]) {
    const pos = Array<bigint>(selected.length).fill(0n),
      neg = Array<bigint>(selected.length).fill(0n);
    for (const [i, t] of cubic.entries()) {
      const g = assignment[i]!;
      if (t.value > 0n) pos[g]! += t.value;
      else neg[g]! -= t.value;
    }
    const bounds = pos.map((v, i) => max(v, neg[i]!) + 1n);
    return { peak: bounds.reduce(max, 0n), sum: bounds.reduce((a, b) => a + b, 0n) };
  }
  const baseline = objective(allocation);
  let allocationWork = 0,
    optimum = baseline;
  if (r.maxAllocationWork !== undefined && cubic.length > 0) {
    const cap = r.maxAllocationWork;
    const order = Array.from({ length: cubic.length }, (_, i) => i).sort((a, b) => {
      const d = candidates[a]!.length - candidates[b]!.length;
      if (d !== 0) return d;
      const x = max(cubic[a]!.value, -cubic[a]!.value),
        y = max(cubic[b]!.value, -cubic[b]!.value);
      return x === y ? a - b : x > y ? -1 : 1;
    });
    const pos = Array<bigint>(selected.length).fill(0n),
      neg = Array<bigint>(selected.length).fill(0n),
      trial = new Array<number>(cubic.length).fill(-1);
    function visit(at: number) {
      allocationWork += selected.length + 1;
      if (allocationWork > cap) throw new RangeError('Cubic penalty allocation work exhausted');
      const bound = pos.map((v, i) => max(v, neg[i]!) + 1n),
        peak = bound.reduce(max, 0n),
        sum = bound.reduce((a, b) => a + b, 0n);
      if (peak > optimum.peak || (peak === optimum.peak && sum >= optimum.sum)) return;
      if (at === order.length) {
        optimum = { peak, sum };
        allocation = [...trial];
        return;
      }
      const i = order[at]!,
        v = cubic[i]!.value,
        bucket = v > 0n ? pos : neg,
        inc = max(v, -v);
      for (const g of candidates[i]!) {
        trial[i] = g;
        bucket[g]! += inc;
        visit(at + 1);
        bucket[g]! -= inc;
        trial[i] = -1;
      }
    }
    visit(0);
  }
  const assigned = selected.map(() => [] as Array<{ third: number; value: bigint }>);
  for (const [i, t] of cubic.entries()) {
    const group = allocation[i]!;
    const pair = unpack(selected[group]!),
      third = t.vars.find((v) => !pair.includes(v));
    if (third === undefined || !candidates[i]!.includes(group))
      throw new Error('Invalid allocated cubic term');
    assigned[group]!.push({ third, value: t.value });
    add(out, key([third, n + group]), t.value);
  }
  const auxiliaries = selected.map((p, i) => {
    const [a, b] = unpack(p),
      y = n + i,
      terms = assigned[i]!;
    if (terms.length === 0) throw new Error('Minimum pair cover has unused auxiliary');
    const positive = terms.reduce((s, x) => s + max(0n, x.value), 0n),
      negative = terms.reduce((s, x) => s + max(0n, -x.value), 0n),
      bound = max(positive, negative),
      penalty = bound + 1n;
    add(out, key([a!, b!]), penalty);
    add(out, key([a!, y]), -2n * penalty);
    add(out, key([b!, y]), -2n * penalty);
    add(out, key([y]), 3n * penalty);
    return {
      index: y,
      pair: [a!, b!],
      coefficientAbsoluteBound: bound.toString(),
      penalty: penalty.toString(),
      assignedCubicCount: terms.length,
    };
  });
  const canonical = (m: Map<string, bigint>) =>
    [...m]
      .map(([k, v]) => ({ variables: unpack(k), coefficient: v.toString() }))
      .sort(
        (a, b) =>
          a.variables.length - b.variables.length ||
          key(a.variables).localeCompare(key(b.variables)),
      );
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    logicalVariables: n,
    quadraticVariables: n + selected.length,
    minimumPairAuxiliaries: selected.length,
    quadraticInteractionCount: [...out.keys()].filter((k) => unpack(k).length === 2).length,
    maximumAbsoluteCoefficient: [...out.values()]
      .reduce((v, c) => max(v, c < 0n ? -c : c), 0n)
      .toString(),
    normalizedSense: 'minimize' as const,
    originalSense: r.objectiveSense,
    originalObjectiveDigest: createHash('sha256')
      .update(
        JSON.stringify({ variables: r.variables, sense: r.objectiveSense, terms: canonical(poly) }),
      )
      .digest('hex'),
    originalNormalizedTerms: canonical(poly),
    quadraticTerms: canonical(out),
    auxiliaries,
    coverWork: work,
    penaltyAllocation: {
      optimizedWithinChosenCover: r.maxAllocationWork !== undefined,
      baselinePeak: baseline.peak.toString(),
      selectedPeak: optimum.peak.toString(),
      baselineSum: baseline.sum.toString(),
      selectedSum: optimum.sum.toString(),
      work: allocationWork,
    },
    strictPerOriginalAssignmentMinimizationEquivalent: true as const,
    scope: 'exact-integer-cubic-pair-substitution-quadratization' as const,
    hardwareProgrammingOrAdvantageProved: false as const,
  };
}
