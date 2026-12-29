/**
 * 市场机制共享估值层
 *
 * GrowthMarketScheduler（单任务市场）与 BatchVCGScheduler（批量 VCG 拍卖）
 * 对「公开履历 → 估值」使用同一套语义：贝叶斯质量估计、UCB 探索奖励、
 * 专业化切换成本、学习曲线有效质量、声誉 EWMA、结算历史窗口。
 * 此前两处各持有一份近似逐字相同的实现，任何修正都要改两遍——
 * 现在统一在这里，机制代码只保留各自的分配与支付逻辑。
 *
 * 口径约定（两个消费方都必须遵守）：
 * - 本层只消费「公开履历 + 报价」，绝不读取 trueQuality/trueCost
 *   （那是 simulate 结算的私有信息通道）；
 * - totalPulls 采用全局口径（不随 VCG 排除集变化），保证支付一致性。
 */

import { MechanismError } from '../utils/errors.js';

export interface EstimatorParams {
  /** 无历史记录时的质量先验 */
  priorQuality: number;
  /** 质量先验的虚拟样本权重 k0 */
  priorWeight: number;
  /** UCB 探索系数 */
  exploreCoefficient: number;
  /** 切换成本率 τ */
  switchCostRate: number;
  /** 任务成功的社会价值 V */
  successValue: number;
}

/** 机制可见的 agent 履历（两个调度器的 AgentRuntime 的公共子集） */
export interface MarketAgentRecord {
  spec: {
    trueCost: number;
    /** 报价加成：0 = 如实报价 */
    bidMarkup?: number;
    /** 可验证凭证（公开信息；缺省回退 priorQuality） */
    credentialQuality?: Record<string, number>;
  };
  attempts: Map<string, number>;
  successes: Map<string, number>;
  capital: Map<string, number>;
}

/** Registration payload admitted once, before any authoritative ID lookup.
 * Nested caller-owned quality and capability data is never retained. */
export interface MarketRegistration {
  id: string;
  capabilities: string[];
  trueCost: number;
  trueQuality: Record<string, number>;
  credentialQuality?: Record<string, number>;
  bidMarkup?: number;
}
export function snapshotMarketRegistration(input: MarketRegistration): MarketRegistration {
  const { id, capabilities, trueCost, trueQuality, credentialQuality, bidMarkup } = input;
  if (
    typeof id !== 'string' ||
    !id ||
    !Array.isArray(capabilities) ||
    !Array.from(capabilities).every((c) => typeof c === 'string' && c.length > 0)
  )
    throw new MechanismError('Invalid market registration identity or capabilities');
  return {
    id,
    capabilities: [...capabilities],
    trueCost,
    trueQuality: { ...trueQuality },
    ...(credentialQuality === undefined ? {} : { credentialQuality: { ...credentialQuality } }),
    ...(bidMarkup === undefined ? {} : { bidMarkup }),
  };
}
/** Read only declared capability entries, never inherited prototype members. */
export function qualityForCapability(
  record: Record<string, number> | undefined,
  capability: string,
  fallback: number,
): number {
  const v =
    record !== undefined && Object.hasOwn(record, capability) ? record[capability] : fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)
    throw new MechanismError('Invalid finite quality probability for capability ' + capability);
  return v;
}

/** Agent 报价：真实成本 × (1 + 加成)。机制不读 trueCost，只读 bid */
export function bidOf(rt: MarketAgentRecord): number {
  const bid = rt.spec.trueCost * (1 + (rt.spec.bidMarkup ?? 0));
  if (!Number.isFinite(bid) || bid < 0)
    throw new MechanismError('Invalid finite nonnegative market bid');
  return bid;
}

/** 贝叶斯质量估计：按能力的历史成功率向（凭证或全局）先验收缩 */
export function estimateQuality(
  rt: MarketAgentRecord,
  capability: string,
  params: EstimatorParams,
): number {
  const n = rt.attempts.get(capability) ?? 0;
  const s = rt.successes.get(capability) ?? 0;
  const prior = qualityForCapability(rt.spec.credentialQuality, capability, params.priorQuality);
  if (
    !Number.isFinite(params.priorWeight) ||
    params.priorWeight < 0 ||
    !Number.isSafeInteger(n) ||
    !Number.isSafeInteger(s) ||
    s < 0 ||
    s > n
  )
    throw new MechanismError('Invalid market quality history or prior weight');
  const denom = n + params.priorWeight;
  // 退化分母（priorWeight=0 且无历史）曾是 0/0=NaN：NaN 会以 NaN 流价
  // 穿透最小费用流的 dist 比较（一切比较为 false），产出无意义分配而非
  // 报错。零信息时退回先验本身；有历史时退回裸频率。
  if (denom <= 0) return n > 0 ? s / n : prior;
  return (s + prior * params.priorWeight) / denom;
}

/** 主专业：上下文资本最高的能力 */
export function dominantOf(rt: MarketAgentRecord): string | null {
  let best: string | null = null;
  let bestCap = 0;
  for (const [cap, value] of rt.capital) {
    if (value > bestCap) {
      bestCap = value;
      best = cap;
    }
  }
  return best;
}

/** 切换成本：任务离开主专业时，按主专业已积累资本计费（专业化的机会成本） */
export function switchCostOf(
  rt: MarketAgentRecord,
  capability: string,
  params: EstimatorParams,
): number {
  const dominant = dominantOf(rt);
  if (!dominant || dominant === capability) {
    return 0;
  }
  return params.switchCostRate * (rt.capital.get(dominant) ?? 0);
}

/** UCB 探索奖励：尝试少的 agent 获得原则性的估值加成 */
export function exploreBonus(attempts: number, totalPulls: number, coefficient: number): number {
  return coefficient * Math.sqrt(Math.log(1 + totalPulls) / (1 + attempts));
}

/** 公开社会价值：V·q̂ + UCB 探索奖励 − 切换成本 */
export function socialValueOf(
  rt: MarketAgentRecord,
  capability: string,
  totalPulls: number,
  params: EstimatorParams,
): number {
  const q = estimateQuality(rt, capability, params);
  const n = rt.attempts.get(capability) ?? 0;
  const value =
    params.successValue * q +
    exploreBonus(n, totalPulls, params.exploreCoefficient) -
    switchCostOf(rt, capability, params);
  if (!Number.isFinite(value))
    throw new MechanismError('Nonfinite social value for capability ' + capability);
  return value;
}

/**
 * 学习曲线有效质量（模拟结算的私有信息通道，机制代码不得调用）：
 * qEff = min(1, base + α·(1−base)·(1−e^{−β·capital}))。
 */
export function effectiveQuality(
  base: number,
  capital: number,
  learningCeiling: number,
  learningRate: number,
): number {
  if (
    !Number.isFinite(base) ||
    base < 0 ||
    base > 1 ||
    ![capital, learningCeiling, learningRate].every((v) => Number.isFinite(v) && v >= 0)
  )
    throw new MechanismError('Invalid finite learning model');
  return Math.min(1, base + learningCeiling * (1 - base) * -Math.expm1(-learningRate * capital));
}

/** 声誉 EWMA 更新 */
export function updateReputation(reputation: number, success: boolean, alpha: number): number {
  return reputation * (1 - alpha) + (success ? 1 : 0) * alpha;
}

/** 结算成功后按能力累积履历（attempts/successes/capital 同步 +1） */
export function recordSettlement(
  rt: MarketAgentRecord,
  capability: string,
  success: boolean,
): void {
  const attempts = rt.attempts.get(capability) ?? 0,
    successes = rt.successes.get(capability) ?? 0,
    capital = rt.capital.get(capability) ?? 0;
  if (
    typeof success !== 'boolean' ||
    ![attempts, successes, capital].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    successes > attempts ||
    !Number.isSafeInteger(attempts + 1) ||
    !Number.isSafeInteger(capital + 1)
  )
    throw new MechanismError('Invalid or overflowing settlement ledger');
  rt.attempts.set(capability, attempts + 1);
  rt.successes.set(capability, successes + (success ? 1 : 0));
  rt.capital.set(capability, capital + 1);
}

/** 结算历史环形窗口：滑动统计不需要无限历史，长运行防内存无界增长 */
export class SettlementHistory {
  // 真环形缓冲（01#12）：旧实现是线性数组 + splice(0, overflow)，满员后
  // 每次结算都 O(cap) 搬移整窗（cap=10000 即每结算搬一万元素）——本仓
  // min-cost-flow 的头注释批评过同型模式。物理槽位 Uint8Array（0/1），
  // 逻辑下标 [0, size) 映射 (start + i) % cap，push 均摊 O(1)。
  private readonly slots: Uint8Array;
  private readonly cap: number;
  private start = 0;
  private count = 0;
  private hits = 0;

  constructor(cap = 10000) {
    if (!Number.isSafeInteger(cap) || cap < 1 || cap > 10000000)
      throw new MechanismError('Invalid settlement history capacity');
    this.cap = cap;
    this.slots = new Uint8Array(this.cap);
  }

  push(success: boolean): void {
    if (typeof success !== 'boolean')
      throw new MechanismError('Invalid settlement history outcome');
    const tail = (this.start + this.count) % this.cap;
    if (this.count === this.cap) this.hits -= this.slots[tail]!;
    this.slots[tail] = success ? 1 : 0;
    this.hits += this.slots[tail];
    if (this.count < this.cap) {
      this.count++;
    } else {
      // 满员：写穿最旧元素，窗口整体前移一格
      this.start = (this.start + 1) % this.cap;
    }
  }

  /** [from, to) 窗口内的成功率（按结算顺序） */
  successRate(from: number, to: number): number {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to))
      throw new MechanismError('Invalid settlement history range');
    const lo = Math.max(0, from);
    const hi = Math.min(this.count, to);
    if (lo >= hi) return 0;
    if (lo === 0 && hi === this.count) return this.hits / this.count;
    let hits = 0;
    for (let i = lo; i < hi; i++) {
      hits += this.slots[(this.start + i) % this.cap]!;
    }
    return hits / (hi - lo);
  }

  get size(): number {
    return this.count;
  }
}
