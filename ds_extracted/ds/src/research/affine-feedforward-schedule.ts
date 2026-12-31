import type { AffineParity } from './symbolic-pauli-frame.js';
export interface AffineFeedforwardRequest {
  readonly rawBits: ReadonlyArray<{ readonly id: string; readonly readyCycle: number }>;
  readonly conditions: ReadonlyArray<{
    readonly id: string;
    readonly expression: AffineParity;
    readonly deadlineCycle: number;
  }>;
  /** Pipelined XOR start capacity and result latency, in integer cycles. */
  readonly xorStartsPerCycle: number;
  readonly xorLatency: number;
  readonly maxNodes: number;
  readonly maxParityWork?: number;
}
interface Node {
  readonly id: string;
  readonly left: string;
  readonly right: string;
  readonly support: readonly string[];
  readonly criticalReady: number;
  latestReady: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
class Heap<T> {
  readonly data: T[] = [];
  readonly compare: (a: T, b: T) => number;
  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }
  peek() {
    return this.data[0];
  }
  push(v: T) {
    this.data.push(v);
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.compare(this.data[p]!, this.data[i]!) <= 0) break;
      [this.data[p], this.data[i]] = [this.data[i]!, this.data[p]!];
      i = p;
    }
  }
  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const first = this.data[0]!,
      last = this.data.pop()!;
    if (this.data.length === 0) return first;
    this.data[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1,
        r = l + 1;
      if (l >= this.data.length) break;
      const m = r < this.data.length && this.compare(this.data[r]!, this.data[l]!) < 0 ? r : l;
      if (this.compare(this.data[i]!, this.data[m]!) <= 0) break;
      [this.data[i], this.data[m]] = [this.data[m]!, this.data[i]!];
      i = m;
    }
    return first;
  }
}
function xorSupport(a: readonly string[], b: readonly string[]) {
  const s = new Set(a);
  for (const x of b)
    if (s.has(x)) s.delete(x);
    else s.add(x);
  return [...s].sort(cmp);
}
/** Construct a deterministic shared XOR DAG for affine Pauli-frame readout
 * expressions and schedule the fixed DAG under a pipelined classical ALU
 * launch cap. The critical-path ready times ignore launch contention and
 * are lower bounds for this DAG, not a global synthesis optimum.
 */
export function scheduleAffineFeedforward(r: AffineFeedforwardRequest) {
  const workBudget = r.maxParityWork ?? 2_000_000;
  if (
    !int(workBudget, 1, 20_000_000) ||
    !int(r.rawBits.length, 0, 4096) ||
    !int(r.conditions.length, 1, 4096) ||
    !int(r.xorStartsPerCycle, 1, 1024) ||
    !int(r.xorLatency, 1, 1_000_000) ||
    !int(r.maxNodes, 0, 100000)
  )
    throw new RangeError('Invalid bounded affine feedforward request');
  const raw = new Map<string, number>(),
    ready = new Map<string, number>(),
    supports = new Map<string, readonly string[]>(),
    critical = new Map<string, number>(),
    memo = new Map<string, string>();
  for (const bit of r.rawBits) {
    if (
      !bit.id ||
      bit.id.startsWith('$xor:') ||
      raw.has(bit.id) ||
      !int(bit.readyCycle, 0, 1_000_000_000)
    )
      throw new RangeError('Invalid raw feedforward bit');
    raw.set(bit.id, bit.readyCycle);
    ready.set(bit.id, bit.readyCycle);
    supports.set(bit.id, [bit.id]);
    critical.set(bit.id, bit.readyCycle);
    memo.set(JSON.stringify([bit.id]), bit.id);
  }
  const nodes = new Map<string, Node>(),
    conditionIds = new Set<string>();
  let parityWork = 0;
  function spend(amount: number) {
    parityWork += amount;
    if (parityWork > workBudget)
      throw new RangeError('Affine feedforward parity construction budget exceeded');
  }
  function pair(left: string, right: string) {
    const a = supports.get(left)!,
      b = supports.get(right)!;
    spend(a.length + b.length + 1);
    const support = xorSupport(a, b);
    const key = JSON.stringify(support),
      existing = memo.get(key);
    if (existing !== undefined) return existing;
    if (support.length === 0 || nodes.size >= r.maxNodes)
      throw new RangeError('Affine feedforward node budget exceeded or empty internal parity');
    const id = '$xor:' + nodes.size;
    const criticalReady = Math.max(critical.get(left)!, critical.get(right)!) + r.xorLatency;
    nodes.set(id, { id, left, right, support, criticalReady, latestReady: Infinity });
    supports.set(id, support);
    critical.set(id, criticalReady);
    memo.set(key, id);
    return id;
  }
  const conditions = r.conditions.map((condition) => {
    if (
      !condition.id ||
      conditionIds.has(condition.id) ||
      !int(condition.deadlineCycle, 0, 1_000_000_000) ||
      condition.expression.bits.length > 4096
    )
      throw new RangeError('Invalid condition deadline or identity');
    conditionIds.add(condition.id);
    const c: unknown = condition.expression.constant;
    if (c !== 0 && c !== 1) throw new RangeError('Invalid affine constant');
    const parity = new Set<string>();
    spend(condition.expression.bits.length + 1);
    for (const b of condition.expression.bits) {
      if (!raw.has(b)) throw new RangeError('Unknown raw affine bit');
      if (parity.has(b)) parity.delete(b);
      else parity.add(b);
    }
    const canonical = [...parity].sort(cmp);
    // Earliest critical-ready first merges with a bounded priority queue.
    const ids = new Heap<string>((a, b) => critical.get(a)! - critical.get(b)! || cmp(a, b));
    for (const b of canonical) ids.push(b);
    while (ids.data.length > 1) ids.push(pair(ids.pop()!, ids.pop()!));
    const bit = ids.pop() ?? null;
    return {
      id: condition.id,
      bit,
      invert: condition.expression.constant === 1,
      canonical,
      deadlineCycle: condition.deadlineCycle,
    };
  });
  // A reused whole parity may bypass newly constructed partial expressions.
  // Remove these unreachable nodes before counting/scheduling physical work.
  const reachable = new Set<string>(),
    stack = conditions.flatMap((c) => (c.bit === null ? [] : [c.bit]));
  for (const id of stack) {
    const node = nodes.get(id);
    if (node !== undefined && !reachable.has(id)) {
      reachable.add(id);
      stack.push(node.left, node.right);
    }
  }
  for (const id of nodes.keys()) if (!reachable.has(id)) nodes.delete(id);
  // Reverse creation order is a topological traversal of dependencies.
  for (const c of conditions)
    if (c.bit !== null) {
      const node = nodes.get(c.bit);
      if (node !== undefined) node.latestReady = Math.min(node.latestReady, c.deadlineCycle);
    }
  for (const node of [...nodes.values()].reverse()) {
    for (const id of [node.left, node.right]) {
      const producer = nodes.get(id);
      if (producer !== undefined)
        producer.latestReady = Math.min(producer.latestReady, node.latestReady - r.xorLatency);
    }
  }
  const scheduled: Array<{
    id: string;
    left: string;
    right: string;
    startCycle: number;
    readyCycle: number;
    support: readonly string[];
  }> = [];
  const future = new Heap<{ node: Node; release: number }>(
    (a, b) => a.release - b.release || cmp(a.node.id, b.node.id),
  );
  const runnable = new Heap<Node>((a, b) => a.latestReady - b.latestReady || cmp(a.id, b.id));
  const remaining = new Map<string, number>(),
    dependents = new Map<string, Node[]>();
  function activate(node: Node) {
    future.push({ node, release: Math.max(ready.get(node.left)!, ready.get(node.right)!) });
  }
  for (const node of nodes.values()) {
    let wait = 0;
    for (const id of [node.left, node.right])
      if (nodes.has(id)) {
        wait++;
        const list = dependents.get(id) ?? [];
        list.push(node);
        dependents.set(id, list);
      }
    remaining.set(node.id, wait);
    if (wait === 0) activate(node);
  }
  let cycle = 0;
  while (scheduled.length < nodes.size) {
    if (runnable.peek() === undefined) {
      const first = future.peek();
      if (first === undefined) throw new Error('Affine feedforward DAG deadlock');
      cycle = Math.max(cycle, first.release);
    }
    while (future.peek() !== undefined && future.peek()!.release <= cycle)
      runnable.push(future.pop()!.node);
    for (let unit = 0; unit < r.xorStartsPerCycle; unit++) {
      const node = runnable.pop();
      if (node === undefined) break;
      const available = cycle + r.xorLatency;
      ready.set(node.id, available);
      scheduled.push({
        id: node.id,
        left: node.left,
        right: node.right,
        startCycle: cycle,
        readyCycle: available,
        support: node.support,
      });
      for (const child of dependents.get(node.id) ?? []) {
        const count = remaining.get(child.id)! - 1;
        remaining.set(child.id, count);
        if (count === 0) activate(child);
      }
    }
    cycle++;
  }
  const launchCounts = new Map<number, number>();
  // Independently replay readiness and parity from raw bits, not the
  // scheduler's internal ready map.
  const replayReady = new Map(raw),
    replaySupport = new Map([...raw.keys()].map((id) => [id, [id] as readonly string[]]));
  for (const op of scheduled) {
    const left = replayReady.get(op.left),
      right = replayReady.get(op.right);
    if (
      left === undefined ||
      right === undefined ||
      left > op.startCycle ||
      right > op.startCycle ||
      op.readyCycle !== op.startCycle + r.xorLatency ||
      replayReady.has(op.id)
    )
      throw new Error('Affine feedforward causal replay failed');
    const support = xorSupport(replaySupport.get(op.left)!, replaySupport.get(op.right)!);
    if (JSON.stringify(support) !== JSON.stringify(op.support))
      throw new Error('Affine feedforward parity replay failed');
    replayReady.set(op.id, op.readyCycle);
    replaySupport.set(op.id, support);
    const used = (launchCounts.get(op.startCycle) ?? 0) + 1;
    if (used > r.xorStartsPerCycle) throw new Error('Affine feedforward launch replay failed');
    launchCounts.set(op.startCycle, used);
  }
  const results = conditions.map((c) => {
    if (c.bit !== null && JSON.stringify(c.canonical) !== JSON.stringify(replaySupport.get(c.bit)))
      throw new Error('Affine condition replay mismatch');
    const readyCycle = c.bit === null ? 0 : replayReady.get(c.bit)!;
    return {
      ...c,
      readyCycle,
      criticalReadyLower: c.bit === null ? 0 : critical.get(c.bit)!,
      deadlineMet: readyCycle <= c.deadlineCycle,
    };
  });
  return {
    xorOperations: scheduled,
    conditions: results,
    allDeadlinesMet: results.every((c) => c.deadlineMet),
    xorOperationCount: scheduled.length,
    parityWork,
    scope: 'fixed-affine-xor-dag-pipelined-classical-resource-ledger' as const,
  };
}
