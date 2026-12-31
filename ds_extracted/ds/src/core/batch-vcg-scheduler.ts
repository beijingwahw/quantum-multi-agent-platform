/**
 * 批量 VCG 调度器：多任务并发 + 容量约束 + 预算约束
 *
 * ============ 机制结构（三层） ============
 *
 * 1) 精确批量 VCG（预算不紧时的基准机制）
 *    - WDP（赢家决定问题）= 容量约束下的二部图最优分配（运输问题），
 *      用最小费用最大流精确求解（逐任务贪心不最优，替代/腾挪需要残差网络增广）。
 *    - Clarke pivot 支付按 bundle 计价：p_i = b_i·k_i + (W* − W*_{−i})，
 *      其中 W*_{−i} 是把 agent i 整体移出后的最优福利。
 *    - 性质：分配效率最优 + 占优策略激励相容（DSIC）+ 弱预算平衡（take ≥ 0）。
 *    - 与逐任务"短视 VCG"的本质差别：替代效应。例：w（容量 2）独揽两任务，
 *      j（容量 1）是唯一替代者——短视把每个任务都当成"j 空闲可用"来定价，
 *      take = 2·s_j；批量真值 take = s_j。短视系统性少付 s_j，破坏 DSIC。
 *
 * 2) 预算约束与不可能性边界（诚实声明）
 *    - 单边采购（平台估值公开、只有卖家私有成本）下，精确批量 VCG 恒有
 *      take = Σv − Σp ≥ 0（每个赢家的支付不超过其创造的价值）——弱预算平衡成立。
 *    - 但薄竞争市场（每个赢家都"不可替代"）下 take → 0：平台无法从调度中
 *      自持运营。这正是 Green-Laffmont 类不可能性的具体形态：
 *      效率 + DSIC + 正剩余抽取不可兼得。
 *    - 外部现金预算 B < Σp^VCG 时，机制必须牺牲三者之一。
 *
 * 3) 拉格朗日松弛（预算紧时）
 *    - 影子价格 λ ≥ 0 对每任务估值折价：ṽ = v − λ；
 *      二分搜索最小可行 λ 使 Σp(λ) ≤ B（λ = λmax 时无任何分配，Σp = 0，恒可行）。
 *    - λ 的经济含义：对"边际剩余抽取"征税。IR 保持（p_i ≥ b_i·k_i 恒成立），
 *      分配只在 score = ṽ − b 变号时才改变——许多情形下零效率损失即可满足预算。
 *    - 代价：λ 依赖全部报价 → 精确 DSIC 不再成立。
 *      提供 measureMisreportGain() 实证测量偏离幅度。
 *
 * 4) 仿射乘子 μ-VCG（Affine VCG）——预算平衡问题的精确 DSIC 逃生舱
 *
 *    洞察：λ-bisection 破坏 DSIC 的唯一根源是「乘子 ← 当前报价」的反馈回路。
 *    Green-Laffmont 不可能性约束的是"效率 + DSIC + 无外部预算的收支相抵"；
 *    本问题是"外部预算 B 下的一侧私有信息采购"（成本私有、估值公开），
 *    不可能性并不强制牺牲 DSIC——把乘子钉在公开信息上即可全部保住。
 *
 *    构造：公开常数 (λ, μ)，分配最大化仿射目标 Φ(X) = Σ(v−λ) − μ·Σb
 *    （仿射最大化器——Roberts 定理刻画的 DSIC 机制族）。Groves 型支付：
 *        p_i = b_i·k_i + [Φ(X*) − Φ(X_{−i})] / μ
 *    定理（精确 DSIC + IR）：只要 (λ, μ) 不依赖当批报价，该机制精确 DSIC，
 *    且 p_i ≥ b_i·k_i（IR）。证明梗概见 allocateAffineBatch 注释。
 *
 *    经济含义：μ 是平台的市场力（markup / Lerner 几何）。
 *    - μ=1 退化为经典 VCG（薄市场 take→0 病理）；
 *    - μ>1 在保持精确 DSIC 的同时恢复剩余抽取（薄市场病理的逃生舱），
 *      代价是边际分配收缩：b ∈ (v/μ, v) 的任务被弃标。
 *
 *    预算即控制：把"预算硬约束"从机制设计牺牲改写为控制问题——
 *    BudgetPacer 用历史批次的公开支付在线校准 μ_t（对数空间对偶上升），
 *    μ_t 只依赖过去 → 每批精确 DSIC，预算按平均意义守恒。
 *    （与广告平台预算 pacing 同构，但对偶变量是采购 markup 而非出价折扣。）
 *
 * ============ 边界与口径 ============
 * - 分配/支付代码只消费「报价 + 公开履历」（按能力成功率、上下文资本）；
 *   trueCost / trueQuality 为私有信息，仅供 simulateBatch 模拟结算读取。
 * - 批内并发：agent 同批最多承接 capacity 个任务；批间同步结算释放容量。
 *   跨批异步调度属于 QuantumScheduler 的职责，本模块是原子批层。
 * - 重复博弈的动态激励（为经营声誉而压报价）不在本模块处理范围。
 */

/** 最小费用最大流、确定性 PRNG 与市场估值层由共享内核提供 */
import { MinCostFlow } from './min-cost-flow.js';
import { mulberry32 } from '../utils/rng.js';
import { round2, round3, round9 } from '../utils/numeric.js';
import { MechanismError } from '../utils/errors.js';
import { ownNumber, setOwnNumber } from '../utils/label-record.js';
import { solveSecant } from './shadow-price-secant.js';
import {
  bidOf,
  qualityForCapability,
  socialValueOf,
  switchCostOf,
  effectiveQuality,
  updateReputation,
  recordSettlement,
  SettlementHistory,
  snapshotMarketRegistration,
} from './market-estimation.js';

export interface BatchAgentSpec {
  id: string;
  capabilities: string[];
  /** 私有信息：真实边际成本（机制代码不得读取） */
  trueCost: number;
  /** 私有信息：各能力的基础成功率（机制代码不得读取） */
  trueQuality: Record<string, number>;
  /**
   * 可验证资历（公开信息）：入场时各能力的质量先验，如简历/认证。
   * 机制可安全消费——不违反 DSIC（VCG 对任意公开估值成立）。
   */
  credentialQuality?: Record<string, number>;
  /** 报价加成：0 = 如实报价；>0 = 策略性加价 */
  bidMarkup?: number;
  /** 同批最大并发任务数 */
  capacity: number;
}

export interface BatchVCGConfig {
  successValue: number;
  priorQuality: number;
  priorWeight: number;
  reputationAlpha: number;
  exploreCoefficient: number;
  learningCeiling: number;
  learningRate: number;
  switchCostRate: number;
  seed: number;
}

/** 批量 VCG 的缺省配置（exploreCoefficient=0/switchCostRate=0 为纯成本-报价基线） */
export const DEFAULT_BATCH_CONFIG: BatchVCGConfig = {
  successValue: 10,
  priorQuality: 0.5,
  priorWeight: 3,
  reputationAlpha: 0.15,
  exploreCoefficient: 0,
  learningCeiling: 0.6,
  learningRate: 0.15,
  switchCostRate: 0,
  seed: 42,
};

export interface BatchAssignment {
  taskId: string;
  agentId: string;
  capability: string;
  /** 该任务分摊的支付（bundle 支付按任务均摊，仅用于报表） */
  paymentShare: number;
}

export interface BatchAllocation {
  assignments: BatchAssignment[];
  /** 按 agent 计的 VCG 支付（机制的真实口径） */
  payments: Record<string, number>;
  totalPayment: number;
  /** 实际分配的真实福利 Σ(v − b) */
  welfare: number;
  /** λ=0 时的最优福利（效率上界） */
  maxWelfare: number;
  efficiencyLoss: number;
  /** 平台剩余 = Σv − Σp ≥ 0（弱预算平衡） */
  platformTake: number;
  /** 拉格朗日影子价格：预算不紧时为 0 */
  lambda: number;
  /** 仿射乘子（markup）：仅 allocateAffineBatch 设置；其余路径为 1 */
  mu?: number;
  droppedTasks: number;
  budget: number;
  /** true = 精确 DSIC 路径；false = λ 松弛路径（DSIC 近似） */
  exactDSIC: boolean;
  /**
   * λ 求解评估的机器计数（R18-I 披露面：仅 lambdaSolver:'secant' 路径
   * 设置；缺省二分路径不设置该键——位同构铁律）。对照口径：二分路径的
   * 结构常数 62 = 1(exact@0) + 1(hi 初值) + 60(轮)。每次评估 =
   * 1 次全解 + 赢家数次 pivot 重解（每次重解一个 MCF 冷网络）。
   */
  lambdaEvaluations?: number;
}

export interface BatchSettlement {
  taskId: string;
  agentId: string;
  success: boolean;
  payment: number;
  actualCost: number;
}

interface AgentRuntime {
  spec: BatchAgentSpec;
  attempts: Map<string, number>;
  successes: Map<string, number>;
  capital: Map<string, number>;
  reputation: number;
  totalAttempts: number;
  profit: number;
}

export class BatchVCGScheduler {
  private readonly config: BatchVCGConfig;
  private readonly agents = new Map<string, AgentRuntime>();
  private readonly rng: () => number;
  private taskSeq = 0;
  private lastAllocation: Pick<BatchAllocation, 'assignments' | 'payments'> | null = null;
  private readonly history = new SettlementHistory();
  private netWelfare = 0;
  /**
   * totalPullsOf 的按能力缓存：原实现对每次估值做 O(agents) 全表扫描，
   * 而它是 WDP 边构造的内层依赖（λ-bisection × pivot 重解 × 任务×agent
   * 边），合计 O(迭代×重解×A²·T)。attempts 仅在 recordSettlement（结算）
   * 与 register（新 agent 空表）处变化——脏标记失效，重建时按 agents
   * Map 插入序求和，与原逐次求和位级一致。
   */
  private readonly pullsCache = new Map<string, number>();
  private pullsDirty = true;
  /**
   * valueOf 的入口级记忆：估值 = f(公开履历, totalPulls, config)，与
   * λ/μ/排除集/报价全部无关——预算紧路径单次 allocateBatch 要跑
   * ≤62 次 solveWithPayments × (1+赢家数) 次 solveWDP 重解，每次重解
   * 又对每个 (agent, task) 资格对重新求值 socialValueOf（内含
   * dominantOf 的逐能力资本全扫描 + sqrt/log/exp）。记忆表在三个公开
   * 分配入口清空：方法内无任何履历/注册变更点，settleBatch/register
   * 只能发生在调用之间——缓存值即首次计算的同一 double，位级不变；
   * 报价（bidMarkup）不进估值，measureMisreportGain 的逐 markup 重跑
   * 也命中同一批缓存值。
   */
  private readonly valueMemo = new Map<AgentRuntime, Map<string, number>>();
  /** One immutable allocation-entry WDP edge manifest. Preserve original
   * agent/task order and binary64 operation order; avoid rebuilding
   * eligibility Sets and repeated bid/value lookups for every lambda/pivot. */
  private wdpEntryMemo: {
    capabilities: string[];
    rows: Array<{
      agentId: string;
      capacity: number;
      bid: number;
      eligible: Array<{ taskIdx: number; value: number }>;
    }>;
  } | null = null;

  constructor(config: Partial<BatchVCGConfig> = {}) {
    this.config = { ...DEFAULT_BATCH_CONFIG, ...config };
    this.rng = mulberry32(this.config.seed);
  }

  register(spec: BatchAgentSpec): this {
    const capacity = spec.capacity;
    const admitted: BatchAgentSpec = { ...snapshotMarketRegistration(spec), capacity };
    if (this.agents.has(admitted.id))
      throw new MechanismError(`Agent already registered: ${admitted.id}`);
    this.agents.set(admitted.id, {
      spec: admitted,
      attempts: new Map(),
      successes: new Map(),
      capital: new Map(),
      reputation: this.config.priorQuality,
      totalAttempts: 0,
      profit: 0,
    });
    this.pullsDirty = true;
    return this;
  }

  private admitSettlement(allocation: BatchAllocation): BatchAllocation {
    this.lastAllocation = {
      assignments: allocation.assignments.map((a) => ({ ...a })),
      payments: { ...allocation.payments },
    };
    return allocation;
  }

  // ---------- 公开估值（共享估值层：只消费公开履历 + 报价） ----------

  private bidOf(rt: AgentRuntime): number {
    return bidOf(rt);
  }

  /** 全局口径的按能力尝试总数（公开履历，不随排除集变化——保证 VCG 支付一致性）。
   * 经 pullsCache 记忆：脏标记在 settleBatch/register 处失效 */
  private totalPullsOf(capability: string): number {
    if (this.pullsDirty) {
      this.pullsCache.clear();
      this.pullsDirty = false;
    }
    let total = this.pullsCache.get(capability);
    if (total === undefined) {
      total = 0;
      for (const rt of this.agents.values()) total += rt.attempts.get(capability) ?? 0;
      this.pullsCache.set(capability, total);
    }
    return total;
  }

  /** 平台对 rt 执行 capability 的公开估值（λ 折价前；入口级记忆，见 valueMemo） */
  private valueOf(rt: AgentRuntime, capability: string): number {
    let byCapability = this.valueMemo.get(rt);
    if (!byCapability) {
      byCapability = new Map();
      this.valueMemo.set(rt, byCapability);
    }
    const cached = byCapability.get(capability);
    if (cached !== undefined) return cached;
    const v = socialValueOf(rt, capability, this.totalPullsOf(capability), this.config);
    byCapability.set(capability, v);
    return v;
  }

  // ---------- WDP：最小费用流精确求解 ----------

  /**
   * 求解给定估值折价 λ、成本乘子 μ、给定可用 agent 集合下的仿射最优分配。
   * score = v − λ − μ·b ≤ 0 的组合不建边（免费处置，等价于不分配）。
   * μ=1 且 λ=0 即经典福利最大化；μ>1 为仿射最大化器（markup 几何）。
   */
  private solveWDP(
    capabilities: string[],
    lambda: number,
    excludeAgent?: string,
    mu = 1,
  ): Array<{ taskIdx: number; agentId: string }> {
    const T = capabilities.length;
    if (T === 0 || this.agents.size === 0) return [];
    if (this.wdpEntryMemo?.capabilities !== capabilities) {
      const rows = [...this.agents.values()].map((rt) => {
        const caps = new Set(rt.spec.capabilities),
          bid = this.bidOf(rt),
          eligible: Array<{ taskIdx: number; value: number }> = [];
        for (let taskIdx = 0; taskIdx < T; taskIdx++) {
          const cap = capabilities[taskIdx]!;
          if (caps.has(cap)) eligible.push({ taskIdx, value: this.valueOf(rt, cap) });
        }
        return { agentId: rt.spec.id, capacity: rt.spec.capacity, bid, eligible };
      });
      this.wdpEntryMemo = { capabilities, rows };
    }
    const rts = this.wdpEntryMemo.rows.filter((row) => row.agentId !== excludeAgent);
    if (!rts.length) return [];
    const S = 0;
    const sink = 1 + rts.length + T;
    const mcf = new MinCostFlow(sink + 1);
    for (let a = 0; a < rts.length; a++) {
      mcf.addEdgeIndex(S, 1 + a, rts[a]!.capacity, 0);
    }
    const pairEdges: Array<{ from: number; index: number; taskIdx: number; agentId: string }> = [];
    for (let a = 0; a < rts.length; a++) {
      const row = rts[a]!;
      for (const pair of row.eligible) {
        const score = pair.value - lambda - mu * row.bid;
        if (score <= 0) continue;
        const from = 1 + a,
          index = mcf.addEdgeIndex(from, 1 + rts.length + pair.taskIdx, 1, -score);
        pairEdges.push({ from, index, taskIdx: pair.taskIdx, agentId: row.agentId });
      }
    }
    for (let t = 0; t < T; t++) {
      mcf.addEdgeIndex(1 + rts.length + t, sink, 1, 0);
    }
    mcf.run(S, sink);
    return pairEdges
      .filter((pe) => mcf.edgeOccupiedAt(pe.from, pe.index))
      .map((pe) => ({
        taskIdx: pe.taskIdx,
        agentId: pe.agentId,
      }));
  }

  /** 指定 λ 下的分配福利 Σ(ṽ − b) */
  private welfareOf(
    capabilities: string[],
    pairs: Array<{ taskIdx: number; agentId: string }>,
    lambda: number,
  ): number {
    let w = 0;
    for (const p of pairs) {
      const rt = this.agents.get(p.agentId);
      const cap = capabilities[p.taskIdx]!;
      if (!rt) continue; // 分配对来自本类内部，agent 必然存在；防御性跳过
      w += this.valueOf(rt, cap) - lambda - this.bidOf(rt);
    }
    return w;
  }

  /** 给定 λ 的分配 + bundle 级 Clarke pivot 支付 */
  private solveWithPayments(
    capabilities: string[],
    lambda: number,
  ): {
    pairs: Array<{ taskIdx: number; agentId: string }>;
    payments: Record<string, number>;
    total: number;
  } {
    const pairs = this.solveWDP(capabilities, lambda);
    const W = this.welfareOf(capabilities, pairs, lambda);
    const counts = new Map<string, number>();
    for (const p of pairs) counts.set(p.agentId, (counts.get(p.agentId) ?? 0) + 1);
    const payments: Record<string, number> = {};
    let total = 0;
    for (const agentId of counts.keys()) {
      const rt = this.agents.get(agentId);
      if (!rt) continue;
      const wWithout = this.welfareOf(
        capabilities,
        this.solveWDP(capabilities, lambda, agentId),
        lambda,
      );
      // p_i = b_i·k_i + (W* − W*_{−i})，自动落在 [b_i·k_i, ṽ_i(X_i)] 内
      const pay = this.bidOf(rt) * (counts.get(agentId) ?? 0) + (W - wWithout);
      const rounded = round9(pay);
      setOwnNumber(payments, agentId, rounded);
      total += rounded;
    }
    return { pairs, payments, total };
  }

  // ---------- 对外主接口 ----------

  /**
   * 批量分配 + 定价。
   * budget = 每批现金支付上限 Σp ≤ B（默认 Infinity → 精确 VCG 路径）。
   * 预算紧时按拉格朗日影子价格 λ 对估值折价，二分最小可行 λ。
   * lambdaSolver（R18-I opt-in，缺省 'bisection'）：预算紧路径的 λ 求解器
   * 选择——'secant' 改用分段仿射割线搜索（shadow-price-secant.ts，仿射
   * 段内一步命中、可行性保守）。未传该参时与既有行为完全一致（位同构）。
   */
  allocateBatch(
    capabilities: string[],
    opts: { budget?: number; lambdaSolver?: 'bisection' | 'secant' } = {},
  ): BatchAllocation {
    const budget = opts.budget ?? Infinity;
    // 退化边界具名拒绝：NaN 与任何数的比较恒 false，二分搜索会全程判
    // 「超预算」而静默退化成空分配——一批看起来像「无可负担组合」的
    // 全弃标，而不是调用方的笔误。负预算同理：Σp ≥ 0 恒成立，不存在
    // 可满足它的机制输出。Infinity 是文档化缺省，保持合法。
    if (typeof budget !== 'number' || Number.isNaN(budget) || budget < 0) {
      throw new MechanismError(
        `budget must be a non-negative finite number or Infinity, got ${String(opts.budget)}`,
      );
    }
    // R18-I opt-in：λ 求解器选择（缺省 'bisection' 位同构）。域外值具名
    // 拒绝——静默回退会让调用方拿着「以为在测 secant、实际跑二分」的
    // 数据出 DSIC/性能结论。变量按 string 宽型持有：JS 调用方可传任意
    // 值，类型窄化不能替代运行时校验。
    const lambdaSolver: string = opts.lambdaSolver ?? 'bisection';
    if (lambdaSolver !== 'bisection' && lambdaSolver !== 'secant') {
      throw new MechanismError(
        `lambdaSolver must be 'bisection' or 'secant', got ${String(opts.lambdaSolver)}`,
      );
    }
    this.valueMemo.clear(); // 入口级记忆周期开始（见 valueMemo 字段注释）
    this.wdpEntryMemo = null;
    const exact = this.solveWithPayments(capabilities, 0);
    const maxWelfare = this.welfareOf(capabilities, exact.pairs, 0);

    const build = (
      pairs: Array<{ taskIdx: number; agentId: string }>,
      payments: Record<string, number>,
      lambda: number,
    ): BatchAllocation => {
      const total = Object.values(payments).reduce((a, b) => a + b, 0);
      const realWelfare = this.welfareOf(capabilities, pairs, 0);
      const assignments: BatchAssignment[] = pairs
        .slice()
        .sort((a, b) => a.taskIdx - b.taskIdx)
        .map((p) => ({
          taskId: `t${++this.taskSeq}`,
          agentId: p.agentId,
          capability: capabilities[p.taskIdx]!,
          paymentShare: 0,
        }));
      const byAgent = new Map<string, number>();
      for (const p of pairs) byAgent.set(p.agentId, (byAgent.get(p.agentId) ?? 0) + 1);
      for (const a of assignments) {
        a.paymentShare = (ownNumber(payments, a.agentId) ?? 0) / (byAgent.get(a.agentId) ?? 1);
      }
      // platformTake = Σv − Σp：用 λ=0 的真实估值核算
      let vSum = 0;
      for (const p of pairs) {
        const rt = this.agents.get(p.agentId);
        if (!rt) continue;
        vSum += this.valueOf(rt, capabilities[p.taskIdx]!);
      }
      const alloc: BatchAllocation = {
        assignments,
        payments,
        totalPayment: round9(total),
        welfare: round9(realWelfare),
        maxWelfare: round9(maxWelfare),
        efficiencyLoss: round9(maxWelfare - realWelfare),
        platformTake: round9(vSum - total),
        lambda: round9(lambda),
        droppedTasks: capabilities.length - pairs.length,
        budget,
        exactDSIC: lambda === 0,
      };
      return alloc;
    };

    if (exact.total <= budget + 1e-9) {
      return this.admitSettlement(build(exact.pairs, exact.payments, 0));
    }

    // ---- 预算紧：拉格朗日松弛，二分最小可行 λ ----
    let lambdaMax = 1;
    for (const rt of this.agents.values()) {
      for (const cap of rt.spec.capabilities) {
        lambdaMax = Math.max(lambdaMax, this.valueOf(rt, cap) + 1);
      }
    }
    // R18-I opt-in：λ 割线求解器（缺省 'bisection' 不进本分支——位同构）。
    // solveSecant 的可行性保守性：任何返回路径的 λ 都是实测过支付的点，
    // 故 evaluated 映射必命中（λ=0 复用入口 exact 解，零重算）；终局无需
    // 二分路径的预算复核兜底——返回解本身就是实测 ≤ B + tol 的那个。
    if (lambdaSolver === 'secant') {
      const evaluated = new Map<
        number,
        {
          pairs: Array<{ taskIdx: number; agentId: string }>;
          payments: Record<string, number>;
          total: number;
        }
      >();
      evaluated.set(0, exact);
      const secant = solveSecant({
        evaluate: (lambda) => {
          const cand = lambda === 0 ? exact : this.solveWithPayments(capabilities, lambda);
          evaluated.set(lambda, cand);
          return cand.total;
        },
        budget,
        lambdaMax,
      });
      const cand =
        evaluated.get(secant.lambda) ?? this.solveWithPayments(capabilities, secant.lambda);
      // 报告的 λ 即所行解的真实 λ（cand 在该 λ 实测），口径自洽；
      // 评估计数是 opt-in 路径专属披露键，缺省路径不设置
      const alloc = build(cand.pairs, cand.payments, secant.lambda);
      alloc.lambdaEvaluations = secant.evaluatedLambdas.length;
      return this.admitSettlement(alloc);
    }
    // λ = λmax 时所有组合 score < 0 → 空分配，Σp = 0 ≤ B 恒可行
    let lo = 0; // 不可行
    let hi = lambdaMax; // 可行
    let best = this.solveWithPayments(capabilities, hi);
    const evaluated = new Map<number, typeof exact>([
      [0, exact],
      [hi, best],
    ]);
    for (let iter = 0; iter < 60; iter++) {
      const mid = (lo + hi) / 2;
      let cand = evaluated.get(mid);
      if (cand === undefined) {
        cand = this.solveWithPayments(capabilities, mid);
        evaluated.set(mid, cand);
      }
      if (cand.total <= budget + 1e-9) {
        hi = mid;
        best = cand;
      } else {
        lo = mid;
      }
    }
    // 终局预算复核：Σp(λ) 的单调性未被证明，若收敛点意外超预算，
    // 退回空分配（λ=λmax，恒可行）而不是交出违约批次
    if (best.total > budget + 1e-9) {
      best = this.solveWithPayments(capabilities, lambdaMax);
    }
    return this.admitSettlement(build(best.pairs, best.payments, hi));
  }

  /**
   * 仿射乘子批量分配（μ-VCG）：公开常数 (λ, μ) 下的精确 DSIC 机制。
   *
   * 定理（精确 DSIC + IR）：设 (λ, μ) 不依赖当批报价（公开政策常数、
   * 或由历史批次校准——如 BudgetPacer），则机制
   *     X* = argmax Φ(X)，Φ(X) = Σ(v−λ) − μ·Σb
   *     p_i = b_i·k_i + [Φ(X*) − Φ(X_{−i})] / μ
   * 是占优策略激励相容的，且 p_i ≥ b_i·k_i（IR）。
   *
   * 证明梗概：固定他人报价，令 Ψ(X) = (1/μ)(Σv(X)−λ|X|) − Σ_{j≠i}b_j(X) − c_i(X_i)。
   * 机制选 X* = argmax[Ψ(X) − (b_i−c_i)(X_i)]，支付使 u_i = Ψ(X*) − Φ(X_{−i})/μ。
   * 如实报价（b_i = c_i）时 X* 最大化 Ψ → u_i 取最大值；
   * 任何偏离只能诱导 Ψ 更小的分配 → 无利可图。IR 由 Φ(X*) ≥ Φ(X_{−i})（X_{−i} 的
   * 可行域是 X 的子域）直接得出。∎
   *
   * 注意：若调用方用「当批报价」二分出 μ 再传入，DSIC 保证失效（反馈回路），
   * 此时应使用 allocateBatch 的 λ 路径并在结果中读取 exactDSIC=false。
   */
  allocateAffineBatch(
    capabilities: string[],
    opts: { lambda?: number; mu?: number } = {},
  ): BatchAllocation {
    const lambda = opts.lambda ?? 0;
    // λ 的文档域是 λ ≥ 0（影子价格对估值折价）；非有限 λ 会让所有边费用
    // 变 NaN——MCF 的 dist 比较恒 false、边全部悬空，最终在 round9 处以
    // 不指名输入的 NumericDomainError 崩溃（还泄漏已递增的 taskSeq）。
    if (typeof lambda !== 'number' || !Number.isFinite(lambda) || lambda < 0) {
      throw new MechanismError(
        `affine lambda must be a finite number ≥ 0, got ${String(opts.lambda)}`,
      );
    }
    // μ 的文档域是 μ ≥ 1（markup 族，μ=1 退化为经典 VCG）。此前
    // Math.max(1, μ) 把 μ<1 静默改写成 1——DSIC 实验结论会拿着
    // 「以为在测 μ=0.5、实际跑在 μ=1」的机制得出；NaN 则经 score 污染
    // 全部边费用。域外输入一律具名拒绝。
    const mu = opts.mu ?? 1;
    if (typeof mu !== 'number' || !Number.isFinite(mu) || mu < 1) {
      throw new MechanismError(`affine mu must be a finite number ≥ 1, got ${String(opts.mu)}`);
    }
    this.valueMemo.clear(); // 入口级记忆周期开始（见 valueMemo 字段注释）
    this.wdpEntryMemo = null;
    const pairs = this.solveWDP(capabilities, lambda, undefined, mu);

    const phiOf = (ps: Array<{ taskIdx: number; agentId: string }>): number => {
      let s = 0;
      for (const p of ps) {
        const rt = this.agents.get(p.agentId);
        if (!rt) continue;
        s += this.valueOf(rt, capabilities[p.taskIdx]!) - lambda - mu * this.bidOf(rt);
      }
      return s;
    };
    const phiStar = phiOf(pairs);

    const counts = new Map<string, number>();
    for (const p of pairs) counts.set(p.agentId, (counts.get(p.agentId) ?? 0) + 1);
    const payments: Record<string, number> = {};
    let total = 0;
    for (const agentId of counts.keys()) {
      const rt = this.agents.get(agentId);
      if (!rt) continue;
      const phiWithout = phiOf(this.solveWDP(capabilities, lambda, agentId, mu));
      const pay = this.bidOf(rt) * (counts.get(agentId) ?? 0) + (phiStar - phiWithout) / mu;
      const rounded = round9(pay);
      setOwnNumber(payments, agentId, rounded);
      total += rounded;
    }

    // 真实福利核算（λ=0、μ=1 口径）
    let realWelfare = 0;
    let vSum = 0;
    for (const p of pairs) {
      const rt = this.agents.get(p.agentId);
      if (!rt) continue;
      const v = this.valueOf(rt, capabilities[p.taskIdx]!);
      vSum += v;
      realWelfare += v - this.bidOf(rt);
    }
    const maxWelfare = this.welfareOf(capabilities, this.solveWDP(capabilities, 0), 0);

    const assignments: BatchAssignment[] = pairs
      .slice()
      .sort((a, b) => a.taskIdx - b.taskIdx)
      .map((p) => ({
        taskId: `t${++this.taskSeq}`,
        agentId: p.agentId,
        capability: capabilities[p.taskIdx]!,
        paymentShare: 0,
      }));
    for (const a of assignments) {
      a.paymentShare = (ownNumber(payments, a.agentId) ?? 0) / (counts.get(a.agentId) ?? 1);
    }

    const alloc: BatchAllocation = {
      assignments,
      payments,
      totalPayment: round9(total),
      welfare: round9(realWelfare),
      maxWelfare: round9(maxWelfare),
      efficiencyLoss: round9(maxWelfare - realWelfare),
      platformTake: round9(vSum - total),
      lambda: round9(lambda),
      mu: round9(mu),
      droppedTasks: capabilities.length - pairs.length,
      budget: Infinity,
      exactDSIC: true,
    };
    return this.admitSettlement(alloc);
  }

  /**
   * 逐任务"短视 VCG"基线：按任务贪心 + 单任务 pivot 支付。
   * 忽略批间替代效应，用于对照（低估赢家支付、分配可能次优）。
   */
  allocateMyopic(capabilities: string[]): BatchAllocation {
    this.valueMemo.clear(); // 入口级记忆周期开始（见 valueMemo 字段注释）
    this.wdpEntryMemo = null;
    const remaining = new Map<string, number>();
    for (const rt of this.agents.values()) remaining.set(rt.spec.id, rt.spec.capacity);
    const assignments: BatchAssignment[] = [];
    const payments: Record<string, number> = {};
    let vSum = 0;
    let welfare = 0;

    capabilities.forEach((cap) => {
      const cands = [...this.agents.values()].filter(
        (rt) => rt.spec.capabilities.includes(cap) && (remaining.get(rt.spec.id) ?? 0) > 0,
      );
      if (cands.length === 0) return;
      const scored = cands.map((rt) => {
        const v = this.valueOf(rt, cap);
        return { rt, v, s: v - this.bidOf(rt) };
      });
      scored.sort((a, b) => b.s - a.s || a.rt.spec.id.localeCompare(b.rt.spec.id));
      const winner = scored[0]!; // cands.length > 0 已在上方保证
      const second = scored[1];
      // 逐项 round9（01#17）：与精确 VCG 路径（payments[agentId] = round9(pay)）
      // 同口径——聚合值 round9 不能代替逐项舍入，浮点累加误差会以未舍入
      // 形态渗进 paymentShare 与 platformTake。上界取 max(v, 0)：短视基线
      // 无免费处置（s<0 也强制分配），v<0 时原 min(max(x,0),v) 会输出
      // 负支付（赢家倒贴平台），与「支付 ≥ 0」的口径矛盾
      const pay = round9(Math.min(Math.max(winner.v - (second?.s ?? 0), 0), Math.max(winner.v, 0)));
      setOwnNumber(
        payments,
        winner.rt.spec.id,
        (ownNumber(payments, winner.rt.spec.id) ?? 0) + pay,
      );
      remaining.set(winner.rt.spec.id, remaining.get(winner.rt.spec.id)! - 1);
      assignments.push({
        taskId: `t${++this.taskSeq}`,
        agentId: winner.rt.spec.id,
        capability: cap,
        paymentShare: pay,
      });
      vSum += winner.v;
      welfare += winner.s;
    });

    const total = Object.values(payments).reduce((a, b) => a + b, 0);
    // 与 build/allocateAffineBatch 同口径：maxWelfare 统一 round9，
    // 避免 efficiencyLoss 混用舍入与未舍入操作数
    const maxWelfare = round9(this.welfareOf(capabilities, this.solveWDP(capabilities, 0), 0));
    const welfareRounded = round9(welfare);
    const alloc: BatchAllocation = {
      assignments,
      payments,
      totalPayment: round9(total),
      welfare: welfareRounded,
      maxWelfare,
      efficiencyLoss: round9(maxWelfare - welfareRounded),
      platformTake: round9(vSum - total),
      lambda: 0,
      droppedTasks: capabilities.length - assignments.length,
      budget: Infinity,
      exactDSIC: false,
    };
    return alloc;
  }

  /** 结算上一批分配：更新公开履历（按能力成功率 / 上下文资本 / 声誉） */
  settleBatch(results: Array<{ taskId: string; success: boolean }>): void {
    const allocation = this.lastAllocation;
    if (!allocation) throw new MechanismError('No batch is pending settlement');
    const byTask = new Map(allocation.assignments.map((a) => [a.taskId, a]));

    // 先全景校验、后统一变更（validate-then-mutate，01#13）：此前逐条
    // 变更（履历/声誉/利润）后才检查完整性并 throw——抛出时履历半更新，
    // 补齐缺失任务重调可成功、带上已结算任务则触发 settled-twice，
    // 恢复语义不对称。校验全部前置后，任何拒绝都是零残留。
    if (!Array.isArray(results)) throw new MechanismError('Invalid batch settlement results');
    const admitted = Array.from(results, (r) => {
      const raw: unknown = r;
      if (raw === null || typeof raw !== 'object')
        throw new MechanismError('Invalid batch settlement result');
      return { taskId: r.taskId, success: r.success };
    });
    if (this.lastAllocation !== allocation)
      throw new MechanismError('Batch changed during settlement admission');
    const settled = new Set<string>();
    for (const r of admitted) {
      if (typeof r.success !== 'boolean')
        throw new MechanismError('Boolean settlement outcome required');
      const a = byTask.get(r.taskId);
      if (!a) throw new MechanismError(`Task does not belong to the current batch: ${r.taskId}`);
      if (settled.has(r.taskId)) throw new MechanismError(`Task settled twice: ${r.taskId}`);
      settled.add(r.taskId);
      if (!this.agents.has(a.agentId)) {
        throw new MechanismError(`Unregistered agent in batch: ${a.agentId}`);
      }
    }
    // 部分结算会使未结算任务随 lastAllocation 清空而静默消失——
    // 履历（成功率/资本）由此系统性缺项。要么全结算，要么显式报错
    if (settled.size !== byTask.size) {
      const missing = [...byTask.keys()].filter((id) => !settled.has(id));
      throw new MechanismError(`Incomplete batch settlement, missing tasks: ${missing.join(', ')}`);
    }

    // 全部校验通过：统一变更（此时不可能中途失败）
    // 每 agent 的胜场数（均摊支付的分母）：一次预统计替代逐任务的
    // 全表过滤（O(assignments²) → O(assignments)），计数逐值相同
    const winsByAgent = new Map<string, number>();
    for (const x of allocation.assignments) {
      winsByAgent.set(x.agentId, (winsByAgent.get(x.agentId) ?? 0) + 1);
    }
    const replacements = new Map<AgentRuntime, AgentRuntime>();
    for (const r of admitted) {
      const a = byTask.get(r.taskId)!;
      const rt = this.agents.get(a.agentId)!;
      let next = replacements.get(rt);
      if (next === undefined) {
        next = {
          ...rt,
          attempts: new Map(rt.attempts),
          successes: new Map(rt.successes),
          capital: new Map(rt.capital),
        };
        replacements.set(rt, next);
      }
      recordSettlement(next, a.capability, r.success);
      next.totalAttempts++;
      next.reputation = updateReputation(next.reputation, r.success, this.config.reputationAlpha);
      const pay = ownNumber(allocation.payments, a.agentId) ?? 0;
      next.profit += pay / winsByAgent.get(a.agentId)! - rt.spec.trueCost;
      if (
        !Number.isSafeInteger(next.totalAttempts) ||
        !Number.isFinite(next.reputation) ||
        next.reputation < 0 ||
        next.reputation > 1 ||
        !Number.isFinite(next.profit)
      )
        throw new MechanismError('Invalid or overflowing batch settlement ledger');
    }
    for (const [rt, next] of replacements) Object.assign(rt, next);
    if (replacements.size > 0) this.pullsDirty = true;
    for (const r of admitted) this.history.push(r.success);
    this.lastAllocation = null;
  }

  /** 分配 + 模拟执行 + 结算（读取私有信息，仅实验用）。
   * 传 affine 时走 μ-VCG 路径（公开乘子，精确 DSIC）。 */
  simulateBatch(
    capabilities: string[],
    opts: { budget?: number; affine?: { lambda?: number; mu?: number } } = {},
  ): { allocation: BatchAllocation; settlements: BatchSettlement[]; netWelfare: number } {
    const allocation = opts.affine
      ? this.allocateAffineBatch(capabilities, opts.affine)
      : this.allocateBatch(capabilities, opts);
    const settlements: BatchSettlement[] = [];
    let welfare = 0;
    const results: Array<{ taskId: string; success: boolean }> = [];
    // 每 agent 胜场数（均摊口径与 settleBatch 一致，一次预统计）
    const winsByAgent = new Map<string, number>();
    for (const x of allocation.assignments) {
      winsByAgent.set(x.agentId, (winsByAgent.get(x.agentId) ?? 0) + 1);
    }

    for (const a of allocation.assignments) {
      const rt = this.agents.get(a.agentId);
      if (!rt) throw new MechanismError(`Unregistered agent in batch: ${a.agentId}`);
      const cap = a.capability;
      const k0 = rt.capital.get(cap) ?? 0;
      const base = qualityForCapability(rt.spec.trueQuality, cap, 0);
      const { learningCeiling, learningRate } = this.config;
      const qEff = effectiveQuality(base, k0, learningCeiling, learningRate);
      const success = this.rng() < qEff;
      const penalty = switchCostOf(rt, cap, this.config);
      const actualCost = rt.spec.trueCost * (1 + penalty);
      const pay = (ownNumber(allocation.payments, a.agentId) ?? 0) / winsByAgent.get(a.agentId)!;
      settlements.push({ taskId: a.taskId, agentId: a.agentId, success, payment: pay, actualCost });
      welfare += (success ? this.config.successValue : 0) - actualCost;
      results.push({ taskId: a.taskId, success });
    }
    this.settleBatch(results);
    this.netWelfare += welfare;
    return { allocation, settlements, netWelfare: round2(welfare) };
  }

  /**
   * 实证测量策略性虚报的收益（固定公开履历，只改该 agent 的 markup）。
   * 预算不紧或公开仿射乘子时应为 0（精确 DSIC）；λ-bisection 路径报告偏离幅度。
   * 传 affine 时按 μ-VCG 路径评估。缺省基准为 markup=0 的真实成本报价；
   * 显式 baseline: registered 仅比较当前报价，不等同于 DSIC 证据。
   */
  measureMisreportGain(
    capabilities: string[],
    agentId: string,
    markups: number[],
    opts: {
      budget?: number;
      affine?: { lambda?: number; mu?: number };
      baseline?: 'truthful' | 'registered';
    } = {},
  ): {
    maxGain: number;
    bestMarkup: number;
    truthfulBaseline: boolean;
    baselineMarkup: number;
    details: Array<{ markup: number; utility: number }>;
  } {
    const savedLast = this.lastAllocation;
    // taskSeq 是生产 ID 计数器（01#25）：measureMisportGain 的每轮 run()
    // 都会 ++taskSeq，实验后不还原则对照实验之后的生产任务 ID 整体漂移
    // ——「实验不留生产副作用」契约在 ID 序列上同样成立
    const savedTaskSeq = this.taskSeq;
    const rt = this.agents.get(agentId);
    if (!rt) throw new MechanismError(`Unknown agent: ${agentId}`);
    const savedMarkup = rt.spec.bidMarkup;
    const baselineInput: unknown = opts.baseline;
    if (
      baselineInput !== undefined &&
      baselineInput !== 'truthful' &&
      baselineInput !== 'registered'
    )
      throw new MechanismError('Invalid misreport baseline policy');
    const baselineMarkup = opts.baseline === 'registered' ? (savedMarkup ?? 0) : 0;

    const run = (): BatchAllocation =>
      opts.affine
        ? this.allocateAffineBatch(capabilities, opts.affine)
        : this.allocateBatch(
            capabilities,
            opts.budget !== undefined ? { budget: opts.budget } : {},
          );

    const utilityOf = (alloc: BatchAllocation): number => {
      const k = alloc.assignments.filter((a) => a.agentId === agentId).length;
      return (ownNumber(alloc.payments, agentId) ?? 0) - rt.spec.trueCost * k;
    };

    // 中途任何异常都必须还原调用方的 spec 与平台状态：泄漏的战略 markup
    // 会静默腐蚀后续所有分配与 DSIC 实验结论。首轮（truthful）求值同样
    // 在 try 内——它此前位于 finally 保护之外，入口拒绝类异常会绕过还原
    try {
      rt.spec.bidMarkup = baselineMarkup;
      const baselineUtility = utilityOf(run());
      const details: Array<{ markup: number; utility: number }> = [
        { markup: baselineMarkup, utility: baselineUtility },
      ];
      let maxGain = 0;
      let bestMarkup = baselineMarkup;
      for (const m of markups) {
        rt.spec.bidMarkup = m;
        const u = utilityOf(run());
        details.push({ markup: m, utility: u });
        if (u - baselineUtility > maxGain) {
          maxGain = u - baselineUtility;
          bestMarkup = m;
        }
      }
      return {
        maxGain: round9(maxGain),
        bestMarkup,
        truthfulBaseline: baselineMarkup === 0,
        baselineMarkup,
        details,
      };
    } finally {
      // exactOptionalPropertyTypes：恢复原状时未设置过 markup 的 spec
      // 必须回到"属性缺省"而非"显式 undefined"
      if (savedMarkup === undefined) delete rt.spec.bidMarkup;
      else rt.spec.bidMarkup = savedMarkup;
      this.lastAllocation = savedLast;
      this.taskSeq = savedTaskSeq;
    }
  }

  // ---------- 指标 ----------

  getWindowSuccessRate(from: number, to: number): number {
    return this.history.successRate(from, to);
  }

  getNetWelfare(): number {
    return round2(this.netWelfare);
  }

  getSettledCount(): number {
    return this.history.size;
  }

  getSnapshot(): Array<{
    id: string;
    attempts: Record<string, number>;
    successes: Record<string, number>;
    capital: Record<string, number>;
    reputation: number;
    profit: number;
  }> {
    return [...this.agents.values()].map((rt) => ({
      id: rt.spec.id,
      attempts: Object.fromEntries(rt.attempts),
      successes: Object.fromEntries(rt.successes),
      capital: Object.fromEntries(rt.capital),
      reputation: round3(rt.reputation),
      profit: round2(rt.profit),
    }));
  }
}

/**
 * 预算 pacemaker：用历史批次的公开支付在线校准仿射乘子 μ_t。
 *
 * 更新规则（对数空间对偶上升）：μ_{t+1} = clip(μ_t · (Σp_t / B)^κ)。
 * - 超支（Σp_t > B）→ μ 上升：markup 收紧，支付按 1/μ 压缩、边际任务弃标；
 * - 节余 → μ 向 1 衰减：恢复接近经典 VCG 的支付水平。
 * - κ ∈ (0,1] 为步长阻尼（κ=0.5 经验稳健）。
 *
 * 关键性质：μ_t 只依赖「已结算的过去」→ 对当批报价是公开常数，
 * 因此每批的 μ-VCG 保持精确 DSIC——预算从"机制设计牺牲"降格为"控制问题"。
 * 与广告平台预算 pacing 同构：对偶变量是采购 markup，而非买方出价折扣。
 */
export class BudgetPacer {
  private mu = 1;

  // 04 P2-11（erasableSyntaxOnly）：参数属性改为显式字段 + 构造器赋值
  private readonly budget: number;
  private readonly kappa: number;
  private readonly maxMu: number;

  constructor(budget: number, kappa = 0.5, maxMu = 100) {
    this.budget = budget;
    this.kappa = kappa;
    this.maxMu = maxMu;
    // NaN 预算会击穿 update() 的 `budget <= 0` 惰性守卫（NaN 比较恒
    // false）→ ratio=NaN → μ 永久 NaN（NaN·anything 不再恢复），下游
    // allocateAffineBatch 只能看到一个不指名来源的 mu 拒绝。κ/maxMu
    // 同理：NaN 步长一次就把 pacemaker 状态打成不可逆垃圾。
    if (!Number.isFinite(budget)) {
      throw new MechanismError(`BudgetPacer budget must be finite, got ${String(budget)}`);
    }
    if (!Number.isFinite(kappa) || kappa <= 0) {
      throw new MechanismError(
        `BudgetPacer kappa must be a positive finite number, got ${String(kappa)}`,
      );
    }
    if (!Number.isFinite(maxMu) || maxMu < 1) {
      throw new MechanismError(`BudgetPacer maxMu must be ≥ 1 and finite, got ${String(maxMu)}`);
    }
  }

  /** 当前公开乘子（对当批所有 agent 同时可见、先于报价确定） */
  getMu(): number {
    return this.mu;
  }

  /** 每批结算后调用：spend = 该批实际总支付（Σp ≥ 0） */
  update(spend: number): void {
    // 构造期守卫只挡住了 budget/kappa/maxMu 的 NaN；spend 是同一条污染链
    // 的另一端：NaN 击穿 `spend < 0` 惰性守卫（NaN 比较恒 false）→
    // ratio=NaN → μ 永久 NaN（Math.max/min 不再恢复），下游
    // allocateAffineBatch 只能拿到一个不指名来源的 mu 拒绝。负 spend
    // 同为调用方笔误（Σp ≥ 0 恒成立），一并具名拒绝。
    if (typeof spend !== 'number' || !Number.isFinite(spend) || spend < 0) {
      throw new MechanismError(
        `BudgetPacer.update spend must be a finite non-negative number, got ${String(spend)}`,
      );
    }
    if (this.budget <= 0) return;
    const ratio = spend / this.budget;
    this.mu = Math.min(this.maxMu, Math.max(1, this.mu * Math.pow(ratio, this.kappa)));
  }
}
