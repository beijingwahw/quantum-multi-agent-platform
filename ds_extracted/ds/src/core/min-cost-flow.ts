/**
 * 最小费用最大流（SPFA 连续最短增广），自由处置变体：
 * 只沿负费用增广路推进——当容量竞争使"多分配一单"的边际福利为负时停止，
 * 允许最优解弃标。若跑满最大流会强制分配所有可分配任务，在容量挤占下
 * 得到次优解。
 *
 * 被 batch-vcg-scheduler（批量 VCG 拍卖 WDP）与 compound-brain（增长复利
 * 市场清算）共享，两处此前各持有一份逐行相同的实现。
 */

import {
  FlowNumericEnvelope,
  validateFlowNodeCount,
  validateFlowEndpoint,
} from './flow-numeric-envelope.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { MechanismError, StateError } from '../utils/errors.js';

/**
 * 松弛容差（01#21）：SPFA 边松弛仅在改善量超过该阈值时更新，吸收
 * 「round9 舍入后的费用在 -1e-9 量级抖动」——设得比舍入噪声小会把
 * 已舍入相等的路径反复翻转，设得比典型费用差大会吞掉真实的次优转移。
 *
 * 终止容差取其 1/1000：连续最短增广的停止条件是 t 的最短边际费用
 * 非负（≥ -TERM_EPS）。两档差三个数量级是量纲耦合——松弛侧容忍的是
 * 「边费用」的舍入噪声（~1e-9），终止侧判定的是「路费用」的符号，
 * 必须远小于任何可能被有意构造的负费用路（权重经 round9 后非零
 * 差异 ≥ 1e-9 × 边数），否则会把真实可改进的分配误判为最优。
 */
const RELAX_EPS = 1e-9;
const TERM_EPS = 1e-12;

interface InternalEdge {
  to: number;
  rev: number;
  cap: number;
  cost: number;
}

/** addEdge 返回的稳定边引用：cap 为实时读数（0 = 已被占用/耗尽） */
export interface FlowEdgeRef {
  readonly from: number;
  readonly idx: number;
  readonly to: number;
  readonly cost: number;
  readonly cap: number;
}

export class MinCostFlow {
  private readonly graph: InternalEdge[][] = [];
  private readonly numericEnvelope: FlowNumericEnvelope;
  private hasBackwardPositiveArc = false;
  // 增量变异守卫（R15-P2）：SPFA 只找 s→t 增广路，看不见新边诱发的
  // 负费用改进环——「run 有流在途 → addEdge → 再 run」会静默停在次优
  // （R14 证据：S→A(容1)/A→T0(−1) 解 {1,−1} 后加 A→T1(−5) 重跑得
  // {0,0}，冷解 −5）。该场景具名拒绝；零流在途或无变异的重跑不受影响
  // （零流残网 = 原图，SPFA 语义仍精确）。
  private hasFlowInFlight = false;
  private mutatedAfterRun = false;

  constructor(n: number) {
    validateFlowNodeCount(n);
    this.numericEnvelope = new FlowNumericEnvelope(n);
    for (let i = 0; i < n; i++) this.graph.push([]);
  }

  private node(u: number): InternalEdge[] {
    const edges = this.graph[u];
    if (!edges)
      throw new MechanismError(`MinCostFlow: node ${u} out of range (n=${this.graph.length})`);
    return edges;
  }

  private edge(u: number, idx: number): InternalEdge {
    const e = this.node(u)[idx];
    if (!e) throw new MechanismError(`MinCostFlow: edge ${u}[${idx}] does not exist`);
    return e;
  }

  /** Shared validated residual mutation; returns the stable forward index. */
  private appendEdge(from: number, to: number, cap: number, cost: number): number {
    validateFlowEndpoint(this.graph.length, from);
    validateFlowEndpoint(this.graph.length, to);
    const fromEdges = this.node(from);
    const toEdges = this.node(to);
    if (from === to && cap > 0 && cost < 0) {
      throw new MechanismError(
        'MinCostFlow: negative-cost self-loop is unsupported by the SPFA-only solver',
      );
    }
    this.numericEnvelope.include(cap, cost);
    if (cap > 0 && from > to) this.hasBackwardPositiveArc = true;
    // A self-loop shares one adjacency array; the reverse arc is appended
    // immediately after the forward arc, not at its pre-append index.
    const idx = fromEdges.length;
    const reverseIdx = toEdges.length + (from === to ? 1 : 0);
    fromEdges.push({ to, rev: reverseIdx, cap, cost });
    toEdges.push({ to: from, rev: idx, cap: 0, cost: -cost });
    // 越界在两侧 push 之前已抛（node()），到这里图已真实变异
    this.mutatedAfterRun = true;
    return idx;
  }

  /** 建边并返回前向边引用（供事后查询是否被占用） */
  addEdge(from: number, to: number, cap: number, cost: number): FlowEdgeRef {
    const idx = this.appendEdge(from, to, cap, cost);
    // 捕获 graph 引用而非 this 别名（no-this-alias）；edge() 的越界防护
    // 不进热路径——引用只在建边方持有，越界即编程错误
    const graph = this.graph;
    return {
      from,
      idx,
      to,
      cost,
      get cap(): number {
        return graph[from]?.[idx]?.cap ?? 0;
      },
    };
  }

  /** Allocation hot path: exact same validated residual mutation without
   * allocating a live getter object for every forward edge. */
  addEdgeIndex(from: number, to: number, cap: number, cost: number): number {
    return this.appendEdge(from, to, cap, cost);
  }

  edgeOccupiedAt(from: number, index: number): boolean {
    return this.edge(from, index).cap === 0;
  }

  /** Forward-index layered WDPs are acyclic before the first augmentation
   * and retain their original fast path. For other initial topologies, a
   * bounded exact super-source Bellman-Ford check refuses a negative cycle
   * before SPFA can loop or mutate the flow. */
  private checkInitialNegativeCycles(): void {
    if (!this.hasBackwardPositiveArc) return;
    const n = this.graph.length,
      dist = new Array<bigint>(n).fill(0n);
    const arcs: Array<{ u: number; v: number; cost: bigint }> = [];
    for (let u = 0; u < n; u++)
      for (const e of this.graph[u]!)
        if (e.cap > 0) {
          if (arcs.length === 5_000_000)
            throw new MechanismError(
              'Legacy cyclic-topology validation budget exhausted; use MinCostFlowPotentials',
            );
          arcs.push({ u, v: e.to, cost: exactBinary64Units(e.cost) });
        }
    let work = 0;
    for (let pass = 0; pass < n; pass++) {
      let changed = false;
      for (const e of arcs) {
        if (++work > 5_000_000)
          throw new MechanismError(
            'Legacy cyclic-topology validation budget exhausted; use MinCostFlowPotentials',
          );
        const next = dist[e.u]! + e.cost;
        if (next < dist[e.v]!) {
          dist[e.v] = next;
          changed = true;
        }
      }
      if (!changed) return;
    }
    throw new MechanismError('Legacy min-cost-flow initial graph contains a negative cycle');
  }

  /** 返回 {flow, cost}；只推进总费用为负的增广路径 */
  run(s: number, t: number): { flow: number; cost: number } {
    validateFlowEndpoint(this.graph.length, s);
    validateFlowEndpoint(this.graph.length, t);
    if (s === t) throw new MechanismError('Flow source and sink must differ');
    // 增量变异守卫：有流在途的网络被 addEdge 变异后重解，SPFA 会错过
    // 负费用改进环而静默停在次优——具名拒绝并指向含环取消的增量实现
    if (this.hasFlowInFlight && this.mutatedAfterRun) {
      throw new StateError(
        'MinCostFlow.run(): instance was mutated by addEdge() after a previous run() left flow in flight — ' +
          'SPFA finds only s→t augmenting paths and silently misses negative-cost improvement cycles ' +
          'introduced by the new edges. Rebuild the instance for a cold solve, or use ' +
          'MinCostFlowPotentials (cycle-cancellation capable) for incremental re-solves.',
      );
    }
    if (!this.hasFlowInFlight && this.mutatedAfterRun) this.checkInitialNegativeCycles();
    this.mutatedAfterRun = false;
    let flow = 0;
    let cost = 0;
    const n = this.graph.length;
    // 相位级缓冲复用：dist/inQueue/prevNode/prevEdge 在每个增广相位开头
    // 全量重置（fill 覆盖旧值，任何读前必先写），跨相位共用同一块内存。
    // 旧实现每相位分配 4 个 n 维数组（含 n 个 {node, edgeIdx} 对象的
    // prev 数组——每次松弛还 new 一个配对对象），批量 VCG 的 λ 二分一次
    // allocateBatch 就要重建几十个流网络、每个网络多次增广，分配/GC
    // 噪音与松弛热路径的对象头开销在此全部摊平。prev 拆成两个
    // Int32Array 编码同一数据（最后写入者胜出语义不变），回放路径的
    // 读序与数值逐位一致。
    const dist = new Array<number>(n);
    const inQueue = new Array<boolean>(n);
    const prevNode = new Int32Array(n);
    const prevEdge = new Int32Array(n);
    const queue: number[] = [];
    for (;;) {
      dist.fill(Infinity);
      inQueue.fill(false);
      prevNode.fill(-1);
      prevEdge.fill(-1);
      dist[s] = 0;
      // 索引头出队：shift() 每次搬移整个数组（O(n)），SPFA 的每次最短路
      // 相位因此从 O(V·E) 退化到 O(V²·E）；head 前移语义等价、均摊 O(1)
      let head = 0;
      queue.push(s);
      while (head < queue.length) {
        const u = queue[head++]!;
        inQueue[u] = false;
        const edges = this.node(u);
        // distU 在 u 的整条出边扫描中不变（dist[u] 只会被指向 u 的边
        // 松弛改写，而本扫描不重入）；edges[i] 直取——旧写法每条边再经
        // edge(u,i) 重做一次 node(u) 边界检查，SPFA 最内层 O(V·E) 次的
        // 纯开销
        const distU = dist[u]!;
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i]!;
          if (e.cap > 0 && distU + e.cost < dist[e.to]! - RELAX_EPS) {
            dist[e.to] = distU + e.cost;
            prevNode[e.to] = u;
            prevEdge[e.to] = i;
            if (!inQueue[e.to]) {
              queue.push(e.to);
              inQueue[e.to] = true;
            }
          }
        }
      }
      // 无增广路，或边际费用非负（再分配只会降福利）→ 停止
      if (dist[t] === Infinity || dist[t]! >= -TERM_EPS) break;
      let aug = Infinity;
      for (let v = t; v !== s;) {
        const pn = prevNode[v]!;
        aug = Math.min(aug, this.edge(pn, prevEdge[v]!).cap);
        v = pn;
      }
      for (let v = t; v !== s;) {
        const pn = prevNode[v]!;
        const e = this.edge(pn, prevEdge[v]!);
        e.cap -= aug;
        this.edge(e.to, e.rev).cap += aug;
        cost += aug * e.cost;
        v = pn;
      }
      flow += aug;
      // 回到相位头前清空队缓冲（head 游标随之作废）
      queue.length = 0;
    }
    // 流一经推进即滞留网络（无出流 API）：后续变异重解进入守卫范围
    this.hasFlowInFlight = this.hasFlowInFlight || flow > 0;
    return { flow, cost };
  }

  /** 读取前向边是否被占用（cap 由正值减为 0 即被分配） */
  edgeOccupied(ref: FlowEdgeRef): boolean {
    return this.edge(ref.from, ref.idx).cap === 0;
  }
}
