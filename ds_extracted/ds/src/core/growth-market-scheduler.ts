/**
 * 增长市场调度器（Growth-Maximizing Market Scheduler）
 *
 * 创新定位：现有调度器（含 2026 前沿的 AGENTLANCE / SALE 等市场机制工作）
 * 的目标函数是「当期福利最大化」——在 Agent 能力固定的前提下做最优分配。
 * 本模块把目标函数升级为「当期福利 + 系统智力资本的长期增长」，即：
 *
 *   1. VCG（Clarke pivot）支付规则 —— 成本报价激励相容：
 *      Agent 如实报价是弱占优策略，谎报只会丢掉有利可图的任务或接下亏损任务；
 *   2. 上下文资本 + 学习曲线 —— 每完成一个任务，Agent 在该能力上的
 *      有效质量沿饱和曲线上升（练习效应），上下文被显式定价为资产；
 *   3. UCB 探索项 —— 调度器有原则地"投资"尝试次数少的潜力 Agent，
 *      而不是永远剥削现有强者（探索/利用权衡的形式化）；
 *   4. 切换成本 —— 离开主专业需按已积累的上下文资本付费，
 *      李嘉图比较优势分工作为均衡态内生涌现，而非人为指定。
 *
 * 机制边界约定：分配与支付代码只消费「报价 + 公开履历」
 * （声誉、按能力统计的成功率、上下文资本）；spec 中的 trueCost / trueQuality
 * 属于 Agent 私有信息，仅被 simulateTask 模拟结算读取。
 *
 * 实测校准（2026-09，glm-4-flash 真实模型实验，n=2112，见 experiments/llm-learning-curve/）：
 *   - 隐性技能任务（口径只能从案例学）：α≈0.58、β≈0.09，学习曲线假设成立
 *     （q 从 0.46 升至 0.77，z=2.77）；显式规则已写全的任务 α→0，无学习空间。
 *   - 污染案例库（错误标签入库）使质量坍缩（q: 0.92→0.08）——
 *     资本累积必须经过验证层，未验证的经验是"负资本"。
 *   - α=0（不可学习）时默认探索系数不足，会锁死廉价平庸者、埋没潜在专家
 *     （coder 天赋 0.85 从未被发掘）；探索强度需与可学习性 α 反向匹配
 *     （α=0 时 explore≈3.0 才能恢复福利至 4407）。
 */

/** 分配策略：market = 本机制；greedy / round-robin = 对照基线 */
import { performance } from 'node:perf_hooks';
import { mulberry32 } from '../utils/rng.js';
import { round2, round3 } from '../utils/numeric.js';
import { MechanismError } from '../utils/errors.js';
import {
  bidOf,
  qualityForCapability,
  dominantOf,
  switchCostOf,
  effectiveQuality,
  updateReputation,
  recordSettlement,
  socialValueOf,
  SettlementHistory,
  snapshotMarketRegistration,
} from './market-estimation.js';
export type AllocationPolicy = 'market' | 'greedy' | 'round-robin';

export interface GrowthAgentSpec {
  id: string;
  capabilities: string[];
  /** 私有信息：真实边际成本（机制代码不得读取） */
  trueCost: number;
  /** 私有信息：各能力的基础成功率（机制代码不得读取） */
  trueQuality: Record<string, number>;
  /** Public quality prior, independently snapshotted at registration. */
  credentialQuality?: Record<string, number>;
  /** 报价加成：0 = 如实报价（激励相容均衡）；>0 = 策略性加价 */
  bidMarkup?: number;
}

export interface GrowthSchedulerConfig {
  /** 任务成功的社会价值 V */
  successValue: number;
  /** 无历史记录时的质量先验 */
  priorQuality: number;
  /** 质量先验的虚拟样本权重 k0 */
  priorWeight: number;
  /** 全局声誉 EWMA 系数（仅用于报表，不参与分配） */
  reputationAlpha: number;
  /** UCB 探索系数：越大越愿意投资潜力 Agent */
  exploreCoefficient: number;
  /** 学习天花板 α：练习最多能填补 (1 - 基础质量) 的比例 */
  learningCeiling: number;
  /** 学习速率 β：上下文资本转化为质量的速率 */
  learningRate: number;
  /** 切换成本率 τ：离开主专业时按其上下文资本计费 */
  switchCostRate: number;
  /** 在途任务TTL（毫秒）：超时未结算的任务从内存清除（默认1小时） */
  staleTaskTtlMs?: number;
  /** 模拟结算的随机种子 */
  seed: number;
}

/** 增长市场调度器的缺省配置（探索/切换成本按 2026-09 实测校准，见文件头） */
export const DEFAULT_GROWTH_CONFIG: GrowthSchedulerConfig = {
  successValue: 10,
  priorQuality: 0.5,
  priorWeight: 3,
  reputationAlpha: 0.15,
  exploreCoefficient: 0.35,
  learningCeiling: 0.6,
  learningRate: 0.15,
  switchCostRate: 0.03,
  seed: 42,
};

export interface TaskAssignment {
  taskId: string;
  capability: string;
  winnerId: string;
  /** 赢家将获得的支付 */
  payment: number;
  /** 调度器对中标者产出的公开估值：V·q̂ + 探索奖励 − 切换成本 */
  socialValue: number;
  policy: AllocationPolicy;
}

export interface SettlementResult {
  taskId: string;
  winnerId: string;
  capability: string;
  success: boolean;
  payment: number;
  /** 模拟口径：真实执行成本（含切换惩罚） */
  actualCost: number;
}

export interface AgentSnapshot {
  id: string;
  wins: number;
  totalAttempts: number;
  reputation: number;
  /** 主专业（上下文资本最高的能力） */
  dominant: string | null;
  /** 主专业占该 Agent 总尝试的比例（专业化程度） */
  dominantShare: number;
  /** 该 Agent 能力分布的香农熵（越低越专业） */
  entropy: number;
  /** 模拟口径：支付 − 真实成本 的累计利润 */
  profit: number;
  capital: Record<string, number>;
}

interface AgentRuntime {
  spec: GrowthAgentSpec;
  reputation: number;
  attempts: Map<string, number>;
  successes: Map<string, number>;
  capital: Map<string, number>;
  totalAttempts: number;
  wins: number;
  profit: number;
}

interface OpenTask {
  assignment: TaskAssignment;
  winner: AgentRuntime;
  /** 进入在途集合的时间（TTL 清理基准） */
  openedAt: number;
}

export class GrowthMarketScheduler {
  private readonly config: GrowthSchedulerConfig;
  private readonly agents = new Map<string, AgentRuntime>();
  private readonly openTasks = new Map<string, OpenTask>();
  /** 模拟口径的结算历史，用于窗口化指标 */
  private readonly history = new SettlementHistory();
  private readonly rng: () => number;
  private taskSeq = 0;
  private rrCursor = 0;
  private netWelfare = 0;
  private lastElapsed = 0;

  constructor(config: Partial<GrowthSchedulerConfig> = {}) {
    this.config = { ...DEFAULT_GROWTH_CONFIG, ...config };
    const ttl = this.config.staleTaskTtlMs;
    if (ttl !== undefined && (!Number.isFinite(ttl) || ttl < 0))
      throw new MechanismError('Invalid finite nonnegative market TTL');
    this.rng = mulberry32(this.config.seed);
  }

  private readElapsed(): number {
    const now = performance.now();
    if (!Number.isFinite(now) || now < this.lastElapsed || now > Number.MAX_SAFE_INTEGER)
      throw new MechanismError('Invalid monotonic market clock');
    this.lastElapsed = now;
    return now;
  }

  register(spec: GrowthAgentSpec): this {
    const admitted = snapshotMarketRegistration(spec);
    if (this.agents.has(admitted.id)) {
      throw new MechanismError(`Agent already registered: ${admitted.id}`);
    }
    this.agents.set(admitted.id, {
      spec: admitted,
      reputation: this.config.priorQuality,
      attempts: new Map(),
      successes: new Map(),
      capital: new Map(),
      totalAttempts: 0,
      wins: 0,
      profit: 0,
    });
    return this;
  }

  // ---------- 机制内部估值（共享估值层，只消费公开信息 + 报价） ----------

  private estimatorParams() {
    return this.config;
  }

  private bidOf(rt: AgentRuntime): number {
    return bidOf(rt);
  }

  private dominantOf(rt: AgentRuntime): string | null {
    return dominantOf(rt);
  }

  // ---------- 分配与支付 ----------

  /**
   * 提交任务并立即得到分配结果。
   * - market：按 s_i = v_i − bid_i 择优，支付采用 Clarke pivot：
   *   p_w = clamp(v_w − max_{j≠w} s_j, 0, v_w)。
   *   赢家的支付不依赖自身报价 → 如实报价是弱占优策略。
   *   免费处置（与批量路径 score≤0 不建边同口径）：最优 s < 0（估值不抵
   *   报价）时返回 null 而非强制分配——否则 v_w < 0 会使上面的 clamp
   *   输出负支付（赢家倒贴平台），如实报价者被迫接下亏损任务，违反
   *   本模块头部的 IR/DSIC 声明（Brain 接口文档的 null 语义同样如此）。
   * - greedy：最低价中标，按报价支付（一价拍卖基线；无免费处置，
   *   对照基线保持「总是分配」的既有行为）。
   * - round-robin：轮流坐庄基线（同上，无免费处置）。
   */
  submitTask(capability: string, policy: AllocationPolicy = 'market'): TaskAssignment | null {
    this.sweepExpiredOpenTasks();

    const eligible = [...this.agents.values()].filter((rt) =>
      rt.spec.capabilities.includes(capability),
    );
    if (eligible.length === 0) {
      return null;
    }

    const totalPulls = eligible.reduce((sum, rt) => sum + (rt.attempts.get(capability) ?? 0), 0);
    const scored = eligible.map((rt) => {
      const bid = this.bidOf(rt);
      return { rt, bid, v: socialValueOf(rt, capability, totalPulls, this.estimatorParams()) };
    });

    let winner: (typeof scored)[number];
    let payment: number;

    if (policy === 'greedy') {
      winner = scored.reduce((a, b) => (b.bid < a.bid ? b : a));
      payment = winner.bid;
    } else if (policy === 'round-robin') {
      scored.sort((a, b) => a.rt.spec.id.localeCompare(b.rt.spec.id));
      winner = scored[this.rrCursor++ % scored.length]!;
      payment = winner.bid;
    } else {
      const withScore = scored.map((x) => ({ ...x, s: x.v - x.bid }));
      const best = withScore.reduce((a, b) => (b.s > a.s ? b : a));
      // 免费处置：最优分数为负 = 全员估值不抵报价，弃标（见方法 JSDoc）
      if (best.s < 0) return null;
      winner = best;
      const secondBest = withScore
        .filter((x) => x.rt !== winner.rt)
        .reduce<number | null>((m, x) => (m === null || x.s > m ? x.s : m), null);
      // 无竞争者时垄断者榨取全部估值；有竞争者时支付 = 移除赢家后的最优分数（Clarke pivot）
      payment = Math.min(Math.max(winner.v - (secondBest ?? 0), 0), winner.v);
    }

    const openedAt = this.readElapsed();
    const taskId = `t${++this.taskSeq}`;
    const assignment: TaskAssignment = {
      taskId,
      capability,
      winnerId: winner.rt.spec.id,
      payment,
      socialValue: winner.v,
      policy,
    };
    this.openTasks.set(taskId, { assignment, winner: winner.rt, openedAt });
    // wins 在结算时递增（01#23）：提交即计数会让未结算任务永久虚增
    // 战绩——快照口径（getSnapshot 的 wins）应是「已结算胜场」
    return { ...assignment };
  }

  private sweepExpiredOpenTasks(): void {
    const ttl = this.config.staleTaskTtlMs ?? 3_600_000,
      now = this.readElapsed();
    // Insertion order is chronological on the checked monotonic clock.
    for (const [id, open] of this.openTasks) {
      if (now - open.openedAt <= ttl) break;
      this.openTasks.delete(id);
    }
  }

  getOpenTaskCount(): number {
    this.sweepExpiredOpenTasks();
    return this.openTasks.size;
  }

  /** 结算：请求方报告成败，更新公开履历（声誉 / 按能力成功率 / 上下文资本 / 窗口指标） */
  completeTask(taskId: string, success: boolean): void {
    if (!this.tryCompleteTask(taskId, success))
      throw new MechanismError(`Task not found or already settled: ${taskId}`);
  }

  /** Shared authoritative TTL settlement for adapters (unknown/expired => false). */
  tryCompleteTask(taskId: string, success: boolean): boolean {
    if (typeof success !== 'boolean')
      throw new MechanismError('Boolean settlement outcome required');
    this.sweepExpiredOpenTasks();
    const open = this.openTasks.get(taskId);
    if (!open) return false;
    const { assignment, winner } = open;
    const cap = assignment.capability;
    const totalAttempts = winner.totalAttempts + 1,
      wins = winner.wins + (success ? 1 : 0),
      reputation = updateReputation(winner.reputation, success, this.config.reputationAlpha);
    if (
      !Number.isSafeInteger(totalAttempts) ||
      !Number.isSafeInteger(wins) ||
      !Number.isFinite(reputation) ||
      reputation < 0 ||
      reputation > 1
    )
      throw new MechanismError('Invalid or overflowing growth settlement ledger');
    recordSettlement(winner, cap, success);
    winner.totalAttempts = totalAttempts;
    winner.reputation = reputation;
    winner.wins = wins;
    this.openTasks.delete(taskId);
    // 真实结算同样计入窗口指标（修复：此前仅 simulateTask 记账，
    // completeTask 路径的结算对 getSettledCount/getWindowSuccessRate 不可见）
    this.history.push(success);
    return true;
  }

  // ---------- 模拟结算（仅基准/测试使用，读取私有信息） ----------

  /**
   * 提交 + 模拟执行 + 结算一条龙。
   * 有效质量沿学习曲线饱和：qEff = base + α·(1−base)·(1−e^{−β·capital})。
   */
  simulateTask(capability: string, policy: AllocationPolicy = 'market'): SettlementResult | null {
    const assignment = this.submitTask(capability, policy);
    if (!assignment) {
      return null;
    }
    try {
      const rt = this.agents.get(assignment.winnerId)!;
      const cap = assignment.capability;

      // 结算前的资本决定本次执行的有效质量与切换惩罚
      const capitalBefore = rt.capital.get(cap) ?? 0;
      const base = qualityForCapability(rt.spec.trueQuality, cap, 0);
      const { learningCeiling, learningRate } = this.config;
      const qEff = effectiveQuality(base, capitalBefore, learningCeiling, learningRate);

      const switchPenalty = switchCostOf(rt, cap, this.config);
      const actualCost = rt.spec.trueCost * (1 + switchPenalty);

      const nextProfit = rt.profit + (assignment.payment - actualCost);
      if (!Number.isFinite(actualCost) || !Number.isFinite(nextProfit))
        throw new MechanismError('Invalid growth simulation cost ledger');
      const success = this.rng() < qEff;
      const nextWelfare = this.netWelfare + ((success ? this.config.successValue : 0) - actualCost);
      if (!Number.isFinite(nextWelfare))
        throw new MechanismError('Invalid growth simulation welfare ledger');
      this.completeTask(assignment.taskId, success);
      rt.profit = nextProfit;
      this.netWelfare = nextWelfare;

      return {
        taskId: assignment.taskId,
        winnerId: assignment.winnerId,
        capability: cap,
        success,
        payment: assignment.payment,
        actualCost,
      };
    } catch (e) {
      this.openTasks.delete(assignment.taskId);
      throw e;
    }
  }

  // ---------- 指标 ----------

  /** [from, to) 窗口内的成功率（按结算顺序） */
  getWindowSuccessRate(from: number, to: number): number {
    return this.history.successRate(from, to);
  }

  /** 净福利 = Σ(成功价值) − Σ(真实执行成本)，模拟口径 */
  getNetWelfare(): number {
    return round2(this.netWelfare);
  }

  getSettledCount(): number {
    return this.history.size;
  }

  getSnapshot(): AgentSnapshot[] {
    return [...this.agents.values()].map((rt) => {
      const capital = Object.fromEntries(rt.capital);
      const dominant = this.dominantOf(rt);
      let dominantShare = 0;
      let entropy = 0;
      if (rt.totalAttempts > 0) {
        // dominantShare 与循环变量无关（dominant 在循环内不变），循环外一次算清
        if (dominant !== null) {
          dominantShare = (rt.attempts.get(dominant) ?? 0) / rt.totalAttempts;
        }
        for (const n of rt.attempts.values()) {
          const p = n / rt.totalAttempts;
          entropy -= p * Math.log2(p);
        }
      }
      return {
        id: rt.spec.id,
        wins: rt.wins,
        totalAttempts: rt.totalAttempts,
        reputation: round3(rt.reputation),
        dominant,
        dominantShare: round3(dominantShare),
        entropy: round3(entropy),
        profit: round2(rt.profit),
        capital,
      };
    });
  }
}
