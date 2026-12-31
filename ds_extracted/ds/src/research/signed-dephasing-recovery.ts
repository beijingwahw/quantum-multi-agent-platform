/** Bounded real signed specialization of arXiv:2612.45816v1, Thm 3.
 * All reported fidelity bounds are rational; unrestricted recovery may
 * beat the explicit rank-one sign correction on frustrated graphs. */
import { integerSymmetricInertia } from '../utils/rational-inertia.js';
type Matrix = ReadonlyArray<readonly bigint[]>;
interface Fraction {
  n: bigint;
  d: bigint;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d = 1n): Fraction {
  if (d <= 0n) throw new RangeError('Invalid rational denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
function add(a: Fraction, b: Fraction) {
  return frac(a.n * b.d + b.n * a.d, a.d * b.d);
}
function sub(a: Fraction, b: Fraction) {
  return add(a, frac(-b.n, b.d));
}
function cmp(a: Fraction, b: Fraction) {
  const v = a.n * b.d - b.n * a.d;
  return v < 0n ? -1 : v > 0n ? 1 : 0;
}
const divide = (a: Fraction, d: bigint) => frac(a.n, a.d * d);
const wire = (a: Fraction) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
function validate(a: Matrix, d: number) {
  const q = a[0]?.[0];
  if (
    a.length !== d ||
    ![2, 4, 8].includes(d) ||
    typeof q !== 'bigint' ||
    q <= 0n ||
    q > 1_000_000n ||
    a.some(
      (row, i) =>
        row.length !== d ||
        row[i] !== q ||
        Array.from(row).some((v) => typeof v !== 'bigint' || abs(v) > q),
    )
  )
    throw new RangeError('Invalid bounded weighted signed dephasing matrix');
  if (integerSymmetricInertia(a).negative !== 0)
    throw new RangeError('Dephasing branch is not PSD');
  return q;
}
interface Cycle {
  vertices: number[];
  edgeIds: string[];
  penalty: Fraction;
}
function analyze(a: Matrix) {
  const d = a.length;
  const modulus = a.reduce((s, row) => s + row.reduce((v, x) => v + abs(x), 0n), 0n);
  // Enumerate unoriented simple cycles once: least vertex first, then second < last.
  const cycles: Cycle[] = [];
  for (let root = 0; root < d; root++) {
    function visit(path: number[], sign: bigint, inv: Fraction, edges: string[]) {
      const last = path.at(-1)!;
      const close = a[last]![root]!;
      if (path.length >= 3 && path[1]! < last && close !== 0n && sign * close < 0n) {
        const reciprocal = add(inv, frac(1n, abs(close)));
        cycles.push({
          vertices: [...path],
          edgeIds: [...edges, root + ':' + last],
          penalty: frac(4n * reciprocal.d, reciprocal.n),
        });
      }
      for (let next = root + 1; next < d; next++) {
        const weight = a[last]![next]!;
        if (path.includes(next) || weight === 0n) continue;
        const edge = Math.min(last, next) + ':' + Math.max(last, next);
        visit([...path, next], sign * (weight < 0n ? -1n : 1n), add(inv, frac(1n, abs(weight))), [
          ...edges,
          edge,
        ]);
      }
    }
    visit([root], 1n, frac(0n), []);
  }
  // Greedy disjoint packing is safe even if not maximum. Never sum penalties
  // from cycles that reuse an undirected edge.
  cycles.sort(
    (x, y) => cmp(y.penalty, x.penalty) || x.vertices.join(',').localeCompare(y.vertices.join(',')),
  );
  const used = new Set<string>();
  const selected: Cycle[] = [];
  let upper = frac(modulus);
  for (const c of cycles) {
    if (c.edgeIds.some((e) => used.has(e))) continue;
    for (const e of c.edgeIds) used.add(e);
    selected.push(c);
    upper = sub(upper, c.penalty);
  }
  // Each real sign vector gives a physical diagonal unitary, hence a lower
  // bound on the unrestricted Schur/CPTP optimization.
  let lowerValue = -1n,
    bestSigns: number[] = [];
  for (let mask = 0; mask < 1 << (d - 1); mask++) {
    const signs = Array.from({ length: d }, (_, i) =>
      i === 0 || !(mask & (1 << (i - 1))) ? 1 : -1,
    );
    let v = 0n;
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) v += a[i]![j]! * BigInt(signs[i]! * signs[j]!);
    if (v > lowerValue) {
      lowerValue = v;
      bestSigns = signs;
    }
  }
  const lower = frac(lowerValue);
  if (cmp(lower, upper) > 0) throw new Error('Inconsistent phase-cycle bounds');
  return { modulus, lower, upper, bestSigns, selected, negativeCycles: cycles.length };
}

/** Matrix B has a common positive diagonal q and represents q times a
 * real correlation matrix. Divide by d²q to obtain fidelity. */
export function certifySignedDephasingCell(a: Matrix) {
  const q = validate(a, a.length),
    scale = BigInt(a.length * a.length) * q;
  const bound = analyze(a);
  return {
    lower: wire(divide(bound.lower, scale)),
    upper: wire(divide(bound.upper, scale)),
    modulusUpper: wire(frac(bound.modulus, scale)),
    exact: cmp(bound.lower, bound.upper) === 0,
    correctionSigns: bound.bestSigns,
    negativeCycles: bound.negativeCycles,
    disjointCycleProof: bound.selected.map((c) => ({
      vertices: c.vertices,
      penalty: wire(divide(c.penalty, scale)),
    })),
    scope: 'exact-rational-real-dephasing-recovery-bounds' as const,
  };
}

/** Each branch matrix is weighted by its integer diagonal mass. Enumerate
 * every one-bit partition (label swap removed) and bound its CPTP optimum. */
export function boundOneBitSignedDephasing(branches: readonly Matrix[]) {
  const d = branches[0]?.length ?? 0;
  if (branches.length < 1 || branches.length > (d === 8 ? 4 : 8))
    throw new RangeError('Invalid bounded branch count');
  let mass = 0n;
  for (const a of branches) mass += validate(a, d);
  const scale = BigInt(d * d) * mass;
  let bestLower = frac(-1n),
    globalUpper = frac(-1n),
    bestCells: number[][] = [],
    bestCorrections: number[][] = [];
  let partitions = 0;
  for (let mask = 0; mask < 1 << (branches.length - 1); mask++) {
    const cells = [[] as number[], [] as number[]];
    for (let s = 0; s < branches.length; s++)
      cells[s === 0 || !(mask & (1 << (s - 1))) ? 0 : 1]!.push(s);
    const nonempty = cells.filter((c) => c.length);
    let lower = frac(0n),
      upper = frac(0n);
    const signs: number[][] = [];
    for (const cell of nonempty) {
      const aggregate = Array.from({ length: d }, (_, i) =>
        Array.from({ length: d }, (_, j) =>
          cell.reduce((sum, s) => sum + branches[s]![i]![j]!, 0n),
        ),
      );
      const x = analyze(aggregate);
      lower = add(lower, x.lower);
      upper = add(upper, x.upper);
      signs.push(x.bestSigns);
    }
    if (cmp(lower, bestLower) > 0) {
      bestLower = lower;
      bestCells = nonempty;
      bestCorrections = signs;
    }
    if (cmp(upper, globalUpper) > 0) globalUpper = upper;
    partitions++;
  }
  let fullLower = frac(0n),
    fullUpper = frac(0n);
  for (const a of branches) {
    const x = analyze(a);
    fullLower = add(fullLower, x.lower);
    fullUpper = add(fullUpper, x.upper);
  }
  // Discarding a fine syndrome cannot outperform full-record recovery.
  if (cmp(fullUpper, globalUpper) < 0) globalUpper = fullUpper;
  if (cmp(bestLower, globalUpper) > 0 || cmp(bestLower, fullLower) > 0)
    throw new Error('Inconsistent one-bit recovery bounds');
  return {
    lower: wire(divide(bestLower, scale)),
    upper: wire(divide(globalUpper, scale)),
    exact: cmp(bestLower, globalUpper) === 0,
    partition: bestCells,
    correctionSigns: bestCorrections,
    partitions,
    fullLower: wire(divide(fullLower, scale)),
    fullUpper: wire(divide(fullUpper, scale)),
    scope: 'one-bit-partition-bounded-real-dephasing-not-general-noise' as const,
  };
}

/** Independently replay the supplied physical correction and edge-disjoint
 * cycle certificate, without invoking the optimizer or trusting any score. */
export function replaySignedDephasingCell(
  a: Matrix,
  correctionSigns: readonly number[],
  negativeCycles: ReadonlyArray<readonly number[]>,
) {
  const d = a.length,
    q = validate(a, d),
    scale = BigInt(d * d) * q;
  if (
    correctionSigns.length !== d ||
    Array.from(correctionSigns).some((x) => x !== 1 && x !== -1) ||
    negativeCycles.length > Math.floor((d * (d - 1)) / 6)
  )
    throw new RangeError('Invalid signed correction or cycle certificate');
  let lower = 0n,
    modulus = 0n;
  for (const [i, row] of a.entries())
    for (const [j, w] of row.entries()) {
      lower += BigInt(correctionSigns[i]! * correctionSigns[j]!) * w;
      modulus += abs(w);
    }
  const edges = new Set<string>();
  let penalty = frac(0n);
  for (const cycle of negativeCycles) {
    if (
      cycle.length < 3 ||
      cycle.length > d ||
      new Set(cycle).size !== cycle.length ||
      Array.from(cycle).some((x) => !Number.isInteger(x) || x < 0 || x >= d)
    )
      throw new RangeError('Malformed simple cycle');
    let sign = 1n,
      reciprocal = frac(0n);
    for (const [i, u] of cycle.entries()) {
      const v = cycle[(i + 1) % cycle.length]!,
        w = a[u]![v]!;
      const key = Math.min(u, v) + ':' + Math.max(u, v);
      if (w === 0n || edges.has(key)) throw new RangeError('Absent or repeated cycle edge');
      edges.add(key);
      if (w < 0n) sign = -sign;
      reciprocal = add(reciprocal, frac(1n, abs(w)));
    }
    if (sign !== -1n) throw new RangeError('Cycle is not frustrated');
    penalty = add(penalty, frac(4n * reciprocal.d, reciprocal.n));
  }
  const upper = sub(frac(modulus), penalty);
  if (cmp(frac(lower), upper) > 0) throw new Error('Invalid replay interval');
  return {
    lower: wire(frac(lower, scale)),
    upper: wire(divide(upper, scale)),
    exact: cmp(frac(lower), upper) === 0,
  };
}
