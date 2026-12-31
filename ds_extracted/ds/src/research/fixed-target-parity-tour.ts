import { createHash } from 'node:crypto';
export interface FixedTargetParityTourRequest {
  readonly contextId: string;
  readonly pivot: string;
  readonly angleUnitId: string;
  readonly controls: ReadonlyArray<{ readonly id: string; readonly cnotCost: number }>;
  /** Rotation angle = integer units times a caller-declared shared scale.
   * Every term includes pivot, with the listed other controls. */
  readonly terms: ReadonlyArray<{
    readonly controls: readonly string[];
    readonly angleUnits: number | string;
  }>;
  readonly maxStates: number;
  readonly maxWork: number;
}
const id = (x: string) => typeof x === 'string' && x.trim().length > 0;
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
function integer(n: number | string) {
  if (
    (typeof n === 'number' && !Number.isSafeInteger(n)) ||
    (typeof n === 'string' && !/^(0|-?[1-9][0-9]{0,255})$/.test(n)) ||
    (typeof n !== 'number' && typeof n !== 'string')
  )
    throw new RangeError('Invalid exact phase angle units');
  return BigInt(n);
}
/** Weighted Hamming tour for fixed-target CNOT/Rz phase networks with
 * identity output. A visit to a given parity suffices because all phases
 * commute and identical supports fuse. The optimum is only for this star
 * target and fixed available direct CNOT controls. */
export function optimizeFixedTargetParityTour(input: FixedTargetParityTourRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !id(r.pivot) ||
    !id(r.angleUnitId) ||
    !arr(r.controls) ||
    r.controls.length > 64 ||
    !arr(r.terms) ||
    r.terms.length > 4096 ||
    !pos(r.maxStates) ||
    r.maxStates > 2000000 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded fixed-target parity tour');
  let work = 0;
  const charge = (value: number) => {
    work += value;
    if (work > r.maxWork) throw new RangeError('Parity tour work exhausted');
  };
  const indices = new Map<string, number>();
  for (const [i, c] of r.controls.entries()) {
    charge(1);
    if (!id(c.id) || c.id === r.pivot || indices.has(c.id) || !pos(c.cnotCost))
      throw new RangeError('Invalid fixed-star CNOT control');
    indices.set(c.id, i);
  }
  const phases = new Map<bigint, bigint>();
  for (const t of r.terms) {
    if (
      !arr(t.controls) ||
      t.controls.length > r.controls.length ||
      new Set(t.controls).size !== t.controls.length
    )
      throw new RangeError('Invalid phase support');
    charge(1 + t.controls.length);
    let mask = 0n;
    for (const c of t.controls) {
      const i = indices.get(c);
      if (i === undefined) throw new RangeError('Unknown phase control');
      mask |= 1n << BigInt(i);
    }
    const z = (phases.get(mask) ?? 0n) + integer(t.angleUnits);
    if (z === 0n) phases.delete(mask);
    else phases.set(mask, z);
  }
  const supports = [...phases.keys()]
      .filter((v) => v !== 0n)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    n = supports.length;
  if (n > 18) throw new RangeError('Parity tour width exceeded');
  const count = 1 << n;
  if (n === 0 && r.maxStates < 1) throw new RangeError('Parity tour state cap exceeded');
  if (
    count * Math.max(1, n) > r.maxStates ||
    work +
      (n * n + n) * (r.controls.length + 1) +
      2 ** Math.max(0, n - 2) * n * Math.max(1, n - 1) >
      r.maxWork
  )
    throw new RangeError('Parity tour state/work preflight exceeded');
  function dist(a: bigint, b: bigint) {
    charge(r.controls.length + 1);
    const delta = a ^ b;
    let cost = 0n;
    for (let i = 0; i < r.controls.length; i++)
      if ((delta & (1n << BigInt(i))) !== 0n) cost += BigInt(r.controls[i]!.cnotCost);
    return cost;
  }
  // Precompute metric, then exact Held-Karp. The triangle inequality shows
  // any parity walk can be shortened to one metric edge per first visit.
  const matrix = supports.map((x) => supports.map((y) => dist(x, y))),
    start = supports.map((x) => dist(0n, x));
  type State = { cost: bigint; previous: number };
  const dp = Array.from({ length: count }, () => new Map<number, State>());
  for (let j = 0; j < n; j++) dp[1 << j]!.set(j, { cost: start[j]!, previous: -1 });
  for (let mask = 1; mask < count; mask++)
    for (const [last, v] of dp[mask]!)
      for (let j = 0; j < n; j++) {
        if ((mask & (1 << j)) !== 0) continue;
        charge(1);
        const next = dp[mask | (1 << j)]!,
          cost = v.cost + matrix[last]![j]!,
          old = next.get(j);
        if (old === undefined || cost < old.cost) next.set(j, { cost, previous: last });
      }
  let best = 0n,
    last = -1;
  for (const [j, v] of dp[count - 1]!) {
    const total = v.cost + start[j]!;
    if (last === -1 || total < best) {
      last = j;
      best = total;
    }
  }
  const order: number[] = [];
  let mask = count - 1;
  while (last !== -1) {
    order.push(last);
    const previous = dp[mask]!.get(last)!.previous;
    mask ^= 1 << last;
    last = previous;
  }
  order.reverse();
  type Gate =
    | { kind: 'cx'; control: string; target: string }
    | { kind: 'rz'; target: string; angleUnits: string };
  const gates: Gate[] = [],
    seen = new Map<bigint, bigint>();
  let parity = 0n,
    paid = 0n;
  function toggle(target: bigint) {
    charge(r.controls.length + 1);
    const delta = parity ^ target;
    for (let i = 0; i < r.controls.length; i++)
      if ((delta & (1n << BigInt(i))) !== 0n)
        gates.push({ kind: 'cx', control: r.controls[i]!.id, target: r.pivot });
    parity = target;
  }
  if (phases.has(0n))
    gates.push({ kind: 'rz', target: r.pivot, angleUnits: phases.get(0n)!.toString() });
  for (const i of order) {
    const target = supports[i]!;
    toggle(target);
    gates.push({ kind: 'rz', target: r.pivot, angleUnits: phases.get(target)!.toString() });
  }
  toggle(0n);
  // Independent symbolic replay: every phase has exactly its original parity,
  // and all CNOT effects uncompute before returning the identity linear map.
  parity = 0n;
  for (const g of gates) {
    charge(1);
    if (g.kind === 'cx') {
      const i = indices.get(g.control)!;
      parity ^= 1n << BigInt(i);
      paid += BigInt(r.controls[i]!.cnotCost);
    } else seen.set(parity, (seen.get(parity) ?? 0n) + BigInt(g.angleUnits));
  }
  if (
    parity !== 0n ||
    paid !== best ||
    seen.size !== phases.size ||
    [...phases].some(([p, a]) => seen.get(p) !== a)
  )
    throw new Error('Fixed parity tour symbolic replay mismatch');
  const basic = start.reduce((x, y) => x + 2n * y, 0n);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    minimumCnotCost: best.toString(),
    independentComputeUncomputeCost: basic.toString(),
    cnotCount: gates.filter((g) => g.kind === 'cx').length,
    phaseCount: phases.size,
    gates,
    order: order.map((i) => supports[i]!.toString()),
    work,
    scope: 'weighted-fixed-target-star-parity-tour-identity-output' as const,
    hardwareNativeOptimalityOrAdvantageProved: false as const,
  };
}
