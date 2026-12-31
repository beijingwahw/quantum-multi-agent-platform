import { snapshotMarketRegistration } from './market-estimation.js';
/**
 * CompoundBrain —— 增长复利大脑
 *
 * 世界观：多 Agent 平台不是「把任务发给谁」的调度器，而是一个
 * 管理智力资本组合的投资机构。每个任务的分配同时是两笔决策：
 *   1. 消费决策：谁现在做得最好（当期净价值 v·q̂ − b）；
 *   2. 投资决策：谁值得再积累一单位上下文资本（增长影子价值 g）。
 * 静态批量 VCG 只做 1；CompoundBrain 把 2 写进配置目标本身。
 *
 * ============ 定理（DSIC 保持的增长投资） ============
 *
 * 分配规则（容量约束 WDP，自由处置）：
 *    X* = argmax_X  Σ_{(j,i)∈X} [ v_j·q̂_i(c_j) − b_i ]  +  Σ_{(j,i)∈X} g_i(c_j)
 * 支付（Clarke pivot，对增广福利 W 计价）：
 *    p_i = b_i·k_i + ( W* − W*_{−i} )
 *
 * 关键条件：q̂（含校准学习曲线）与 g（增长影子价值 + 探索期权）都只是
 * 「历史结算 + 公开凭证」的函数——与当批报价 b 无关。
 * 证明（Myerson 型）：机制是仿射最大化器 Σ公共项(X) − Σ b_i·k_i(X)，
 * 公共项对报价独立；如实报价时代理人效用 = W*(真成本) − W*_{−i}，
 * 恰为标准 VCG 效用，虚报不可能改进。∎
 *
 * 经济含义：平台通过目标函数为学习付费（g 项抬高低资本 agent 的配置边际），
 * 而不是通过支付补贴——支付仍是激励相容的 pivot，投资全部发生在
 * 配置边际上。破解「探索必然破坏激励相容」的定式：
 * 探索价值若只依赖公开历史，则与 DSIC 完全正交。
 *
 * ============ 增长影子价值 g 的构造（全部公开量） ============
 *
 *    g_i(c) = v̄_c · [ Q̂_i(c, k_i+H) − Q̂_i(c, k_i) ] · share_i(c) + e_c/√(1+n_i(c)) ]
 *    Q̂_i(c, k+H) − Q̂_i(c, k)：视野累计增益——再积累 H 单位资本的
 *    级数和 Σ_{j<H} dq(k+j) = α(1−base)e^{−βk}(1−e^{−βH})，天然有界
 *    （≤ α(1−base)）。注意不能用边际形式 dq·H：dq 按 e^{−βk} 衰减，
 *    dq·H 高估 βH 倍（H≫1/β 时一个量级），产生野值补贴。
 *
 * - H：剩余视野（该能力预计还要来多少任务）；
 * - share_i：max(历史分派份额 EWMA, 孵化底线 1/(n(1+β̂k)))——资本只有
 *   会被继续使用才有价值。纯 EWMA 会自我强化锁定（在位者 share≈1
 *   补贴微小 dq，挑战者 share≈0 被饿死）；孵化底线给潜力股孵化通道，
 *   且按学习饱和时标衰减保证 bounded damage。注意：闭式相变定律
 *   （K_min/δ_max）不能进入该定价项——孵化可行性含 agent 自身报价，
 *   会破坏 DSIC（见 growthValue 注释）——定律仅作为 advise() 的
 *   信息层输出：「理论做顾问，不定价」；
 * - 探索项：低尝试数 agent 的期权价值，同时是校准的信息引擎
 *   （学习曲线拟合需要低资本观测流，见 growthValue 注释）。
 *
 * ============ 在线校准（理论→机制闭环） ============
 *
 * 每能力用结算流拟合归一化学习曲线 ŝ = (q−base)/(1−base) = α(1−e^{−βk})，
 * 得到 (α̂, β̂, R²)。观测不足时 α̂←0（保守：宁可错失增长，不可虚投）。
 * 校准参数直接驱动 g 与相变定律顾问 advise()——
 * 培训/雇佣的闭式定律（K_min、δ_max、β_min）从论文表格变成实时仪表盘。
 *
 * ============ 诚实的边界 ============
 *
 * - 每批 DSIC 精确成立；跨批动态 DSIC 不保证（share EWMA 由历史分配
 *   决定，理论上存在跨批策略空间）——与增长市场调度器的探索项同款 caveat。
 * - g 的份额加权是保守近似：低估「投资成功后份额跃迁」的期权价值。
 * - 预算：支付含投资成分（可超当期福利），现金流敏感场景应配合
 *   BatchVCGScheduler 的 μ-VCG/BudgetPacer 使用。
 */

import { EventEmitter } from 'events';
import { performance } from 'node:perf_hooks';
import type { FlowEdgeRef } from './min-cost-flow.js';
import { MinCostFlow } from './min-cost-flow.js';
import { MechanismError } from '../utils/errors.js';
import { ownNumber, setOwnNumber } from '../utils/label-record.js';
import { logWarn, logError } from '../utils/logger.js';
// 08#11：模拟（实验）逻辑迁往 CompoundBrainSimulator——本类仅保留
// deprecated simulateBatch 薄委托（见该方法注释），运行时依赖单向
// （模拟器对本类只做 type import，无环）
import { CompoundBrainSimulator } from './compound-brain-simulator.js';

// ----------------------------------------------------------------------------
// 类型
// ----------------------------------------------------------------------------

export interface CompoundAgentSpec {
  id: string;
  capabilities: string[];
  /** 私有：真实单位成本（报价默认等于它；实验可用 CompoundBrainSimulator.misreport 覆盖，08#11） */
  trueCost: number;
  /** 私有：各能力基础质量真相（仅 simulate 结算抽样用，机制不可见） */
  trueQuality: Record<string, number>;
  /** 公开：各能力凭证质量（先验）。缺省 = trueQuality（实验中凭证诚实） */
  credentialQuality?: Record<string, number>;
  capacity?: number;
}

export interface CompoundTaskSpec {
  capability: string;
  /** 平台对该任务的成功估值（公开） */
  value: number;
}

export interface CompoundConfig {
  /** 剩余视野：每能力预计未来的任务数（增长价值的复利基数） */
  growthHorizon: number;
  /** 增长折损 γ∈[0,1]：0 = 退化为静态批量 VCG（对照臂） */
  growthDiscount: number;
  /** 探索期权系数 e_c（按任务价值比例）。校准的信息引擎：保证低资本观测流不断流——学习曲线检出时机是孵化投资盈亏的分水岭（实证：早检出 seed +43，晚检出 seed −48）。对高成本 agent 的误导路由由 gap 自限（explore < gap 时不再路由） */
  exploreCoefficient: number;
  /** 份额 EWMA 平滑系数 */
  shareAlpha: number;
  /** 凭证先验权重（Bayesian 收缩） */
  priorWeight: number;
  /** 触发校准的最少结算观测数（之前 α̂=0）。χ² 门限守卫误报，样本量要求可较低以提前检出（检出时机 = 孵化窗口） */
  minCalibrationAttempts: number;
  /** 默认任务价值（单任务入口 submitTask 用） */
  defaultTaskValue: number;
  /**
   * @deprecated 08#11 实验参数已迁往 CompoundBrainSimulatorOptions——
   * 本字段仅被 CompoundBrain 上保留的 deprecated simulateBatch 委托
   * 路径消费（既有回归测试/示例仍经 config 传入）。新实验代码请直接
   * 构造 CompoundBrainSimulator。真实学习幅度 α（机制不可见）
   */
  simAlpha?: number;
  /** @deprecated 08#11 同 simAlpha：真实学习速率 β（机制不可见） */
  simBeta?: number;
  /**
   * 模拟专用随机种子：08#11 后仅被 deprecated simulateBatch 委托路径
   * 消费；直接使用 CompoundBrainSimulator 时由其 options.seed 提供
   * （缺省同为 42）。机制自身无任何随机性。
   */
  seed: number;
  /**
   * 在途台账积压告警阈值（条数）。达到时发出一次 'backlog_warning' 事件
   * （迟滞：回落到阈值一半以下才重新武装）；0 禁用。仅可观测性——
   * 不影响分配、支付与结算的任何数值。
   */
  pendingBacklogWarnAt?: number;
  /**
   * 单调时钟注入：仅服务内部 allocatedAt/积压滞留时长等可观测性，
   * 绝不进入定价/分配/结算数值路径。测试注入虚拟时钟即可确定性断言
   * 积压告警的时序行为，不必真睡。
   */
  now?: () => number;
  /** 价值 EWMA 平滑系数（08#6：份额侧 shareAlpha 已配置化，价值侧对齐） */
  valueAlpha?: number;
  /** 校准观测 FIFO 封顶（08#7）：每能力/每 agent 历史的上限 */
  observationCap?: number;
  /**
   * 校准 deviance 双门限（08#8）：已检出状态的保持门限与冷启动的
   * 检出门限。缺省值经 20 seed × 150 批实证校准（见 calibrate 注释），
   * 仅在重演同类实证时才应覆盖。
   */
  calibrateKeepDeviance?: number;
  calibrateDetectDeviance?: number;
}

/** CompoundConfig 的全字段缺省（实验对照臂的公共基线；覆盖见各字段注释）。
 * 08#11：simAlpha/simBeta 已移出缺省——机制缺省配置不含实验旋钮，
 * 实验参数经 CompoundBrainSimulatorOptions 显式注入 */
export const DEFAULT_COMPOUND_CONFIG: CompoundConfig = {
  growthHorizon: 60,
  growthDiscount: 1,
  exploreCoefficient: 0.5,
  shareAlpha: 0.1,
  priorWeight: 3,
  minCalibrationAttempts: 10,
  defaultTaskValue: 10,
  seed: 42,
  pendingBacklogWarnAt: 1000,
  valueAlpha: 0.2,
  observationCap: 2000,
  calibrateKeepDeviance: 1.2,
  calibrateDetectDeviance: 6,
};

export interface CompoundAssignment {
  taskId: string;
  agentId: string;
  capability: string;
  payment: number;
  taskValue: number;
  estQuality: number;
  growthValue: number;
}

export interface CompoundAllocation {
  assignments: CompoundAssignment[];
  /** 各 agent 支付总额 */
  payments: Record<string, number>;
  totalPayment: number;
  /** 增广福利 W*（含增长项） */
  welfareAugmented: number;
  /** 当期福利（不含增长项，投资机会成本的账面口径） */
  welfareCurrent: number;
  /** 本批增长投资总额 Σ g·k */
  growthInvestment: number;
  droppedTasks: number;
}

export interface Settlement {
  taskId: string;
  agentId: string;
  capability: string;
  success: boolean;
  /** 结算时该 agent 在该能力上的资本（分配前口径） */
  capitalAtAssignment: number;
}

export interface CalibrationReport {
  capability: string;
  alphaHat: number;
  betaHat: number;
  r2: number;
  attempts: number;
  learnable: boolean;
}

/**
 * learnable 判定的共享门限（08#8）：calibrations() 与 advise() 此前各写
 * 一份 `alphaHat > 0.15 && r2 > 0.15`——两处漂移会让「仪表盘判定」与
 * 「顾问判定」对同一校准状态给出矛盾结论。门限值经 20 seed × 150 批
 * 实证校准（见 calibrate 注释），单点定义后两消费方恒同口径。
 */
const LEARNABLE_ALPHA_MIN = 0.15;
const LEARNABLE_R2_MIN = 0.15;

function isLearnableCalibration(cs: CapabilityState): boolean {
  return cs.alphaHat > LEARNABLE_ALPHA_MIN && cs.r2 > LEARNABLE_R2_MIN;
}

export interface IncubationAdvice {
  agentId: string;
  capital: number;
  base: number;
  qNow: number;
  qHorizon: number;
  /** 反超最佳替代者所需的最小资本（闭式 K_min；null = 投资不可行） */
  kMin: number | null;
  /** 该 agent 可承受的最高凭证劣势（闭式 δ_max） */
  deltaMax: number;
}

export interface CapabilityAdvice {
  capability: string;
  calibration: CalibrationReport;
  incubations: IncubationAdvice[];
}

/**
 * getState() 中 agents 数组元素的精确形状（08#12）：此前返回类型声明为
 * Array<Record<string, unknown>>，消费者只能 any 断言读取。字段与
 * getState 内实际 push 的对象逐字段对应（Map 经 Object.fromEntries 摊平）。
 */
export interface AgentPublicState {
  id: string;
  capabilities: string[];
  /** 能力 → 累计资本（结算入账） */
  capital: Record<string, number>;
  /** 能力 → 尝试次数 */
  attempts: Record<string, number>;
  /** 能力 → 成功次数 */
  successes: Record<string, number>;
}

/**
 * 模拟驱动面快照（08#11）：CompoundBrain.simFacts 的返回形状——真实
 * 成本/真实基准质量/当前资本的只读副本，供 CompoundBrainSimulator
 * 抽样真实动力学（模拟器的「实验输入」），机制数值路径绝不读取。
 */
export interface CompoundSimFacts {
  trueCost: number;
  trueQuality: Record<string, number>;
  capital: Record<string, number>;
}

// ----------------------------------------------------------------------------
// 相变定律（闭式；与 experiments/train-vs-hire-phase/scaling-law.ts 同源）
// ----------------------------------------------------------------------------

function geometricSum(beta: number, T: number): number {
  if (beta < 1e-12) return T;
  // expm1（08#9）：β 极小时 1−e^{−x} 两侧都逼近 x，分子分母 catastrophic
  // cancellation 把 ~15 位有效数字抵消到个位数——S = expm1(−βT)/expm1(−β)
  // 在整个 β 域保满精度（1e-12 早退仅护 β===0 的 0/0）
  return Math.expm1(-beta * T) / Math.expm1(-beta);
}

/** L3：反超凭证劣势 δ 所需的最小孵化资本；不可行返回 null */
export function lawKMin(
  q0: number,
  delta: number,
  alpha: number,
  beta: number,
  T: number,
): number | null {
  if (delta <= 0) return 0;
  if (alpha <= 0 || beta <= 0) return null;
  const S = geometricSum(beta, T);
  const need = delta * (1 + ((1 - alpha) * T) / (alpha * S));
  const frac = need / (1 - q0);
  if (frac >= 1) return null;
  return -Math.log(1 - frac) / beta;
}

/** L4：资本 K 的在位者可承受的最高凭证劣势 */
export function lawDeltaMax(q0: number, K: number, alpha: number, beta: number, T: number): number {
  const S = geometricSum(beta, T);
  const cap = (1 - q0) * (1 - Math.exp(-beta * K));
  return (alpha * cap * S) / ((1 - alpha) * T + alpha * S);
}

// ----------------------------------------------------------------------------
// CompoundBrain
// ----------------------------------------------------------------------------

interface AgentState {
  spec: CompoundAgentSpec;
  bid: number;
  capacity: number;
  capital: Map<string, number>;
  attempts: Map<string, number>;
  successes: Map<string, number>;
  /** 逐观测历史（per 能力）：曲线调整基准估计用（公开量） */
  obsHistory: Map<string, Array<{ k: number; success: boolean }>>;
}

/**
 * 单次 allocateBatch 生命周期内的边估值记忆表：q̂(agent,c,k)、
 * g(agent,c)、能力 c 的具备者数 n(c) 全部与报价无关（DSIC 定理前提），
 * 在完整求解与 (1+赢家数) 次 Clarke pivot 重解中重复求值同一批键——
 * 记忆后求值次数从 O(批次×任务×agent×重解) 压到每 (agent,c) 至多常数次。
 * 缓存值即首次计算的同一 double：纯替换重复求值，数值位级不变。
 * 生命周期严禁跨出 allocateBatch（settle 改 mixture/obsHistory 后必错）。
 */
interface EdgeMemo {
  q: Map<AgentState, Map<string, Map<number, number>>>;
  g: Map<AgentState, Map<string, number>>;
  nCapable: Map<string, number>;
}

interface CurveComponent {
  alpha: number;
  beta: number;
  weight: number;
}

/** fitGrid 的返回形状（缓存条目的载荷，见 fitGridCached） */
interface FitGridResult {
  best: { alpha: number; beta: number; ll: number };
  llNull: number;
  mixture: CurveComponent[];
}

interface CapabilityState {
  /** 校准观测：{base, k, success}（base = 观测时点的估计基础质量） */
  observations: Array<{ base: number; k: number; success: boolean }>;
  /**
   * 观测变更计数（08#3）：append 与 OBS_CAP 容量淘汰都递增——fitGrid 缓存
   * 的键。不能用数组长度：淘汰区长度恒定而内容在换（同长度不同内容），
   * 按长度缓存会在淘汰区静默返回过期拟合。
   */
  observationsVersion: number;
  /**
   * fitGrid 精确 memo（08#3）：观测未变 → 复用上次结果（缓存值即首次
   * 计算的同一组 double，bit-identical）；变了 → 重算并覆盖。
   */
  fitCache: { version: number; result: FitGridResult } | null;
  valueEwma: number | null;
  /** 分派份额 EWMA（agentId → 份额） */
  shareEwma: Map<string, number>;
  alphaHat: number;
  betaHat: number;
  r2: number;
  /**
   * 后验混合曲线（定价口径）。门限未通过时为空（严格 null 模型）；
   * 通过时含 α=0 分量——barely 检出时 null 占主导，证据积累后学习
   * 分量权重上升：软门限取代人工置信收缩。
   */
  mixture: CurveComponent[];
}

export class CompoundBrain extends EventEmitter {
  private readonly config: CompoundConfig;
  private readonly agents = new Map<string, AgentState>();
  private readonly caps = new Map<string, CapabilityState>();
  /**
   * 在途任务台账（分配 → 结算）。学习系统的其余结构全部有界
   * （obsHistory/observations FIFO 封顶、计数器 O(1)），这是唯一可无界
   * 增长的结构：结算方晚结算/漏结算（崩溃的流水线阶段、丢失的事件）
   * 会让条目永久滞留，且这些任务的资本/履历永不前进——静默歪曲学习
   * 状态。allocatedAt 仅供 getState 的积压可观测性与告警，绝不进入
   * 定价/分配/结算的任何数值路径（DSIC 域不动一个比特）。
   */
  private readonly pending = new Map<
    string,
    {
      agentId: string;
      capability: string;
      kBefore: number;
      taskValue: number;
      trueCost: number;
      allocatedAt: number;
    }
  >();
  private taskSeq = 0;
  /** 已实现福利累计（结算时按成败与真实成本入账；getState.netWelfare 口径） */
  private netWelfareSum = 0;
  /** 积压告警的迟滞状态：越过阈值只告警一次，回落到半阈值以下才重新武装 */
  private backlogWarned = false;
  /**
   * 兼容模拟器（08#11）：deprecated simulateBatch 的委托目标，惰性构造。
   * RNG 流此前只在 simulateBatch 内被消耗、构造后到首调用之间无 draw，
   * 惰性构造与「构造即建流」产生逐位相同的序列。
   */
  private compatSimulator: CompoundBrainSimulator | null = null;

  constructor(config: Partial<CompoundConfig> = {}) {
    super();
    this.config = { ...DEFAULT_COMPOUND_CONFIG, ...config };
    if (!Number.isFinite(this.config.priorWeight) || this.config.priorWeight < 0)
      throw new MechanismError('CompoundBrain: priorWeight must be finite and nonnegative');
    // 08#11：rngSource 随模拟逻辑迁往 CompoundBrainSimulator（机制自身
    // 无随机性；seed 仅由 deprecated 委托路径的内部模拟器消费）
  }

  /** 统一时钟出口：缺省单调 elapsed clock，测试注入虚拟时钟 */
  private now(): number {
    return this.config.now ? this.config.now() : performance.now();
  }

  /**
   * 监听器异常隔离（与 08#1 'allocated' 的修法、AgentManager 08#41 同款）：
   * settle/allocateBatch 走到 emit 时状态变更已全部落盘（台账出账、
   * 资本/校准/EWMA 已更新），一个坏监听器上抛会让调用方拿到
   * 「状态已提交、结果已丢失」——settle 无法重试（pending 已删，重调恒
   * false）、allocateBatch 的 assignments/taskId 永远拿不到、simulateBatch
   * 中断在半途。事件分发失败记日志，绝不动摇已提交的变更。
   */
  private guardedEmit(event: string, payload: unknown): void {
    try {
      this.emit(event, payload);
    } catch (err) {
      logError('CompoundBrain', `'${event}' listener failed (state change kept):`, err);
    }
  }

  /**
   * 生命周期收尾（08#10）：EventEmitter 的监听器引用链（外部分析器、
   * 仪表盘、模拟驱动）会阻止整个 brain 被 GC——长期运行进程里反复
   * 创建/丢弃 brain 的场景会累积泄漏。dispose 后实例不可再用于分配。
   */
  dispose(): void {
    this.removeAllListeners();
  }

  // ---------- 注册与报价 ----------

  /**
   * 注册 agent（私有真相 + 可选凭证先验与报价）。重复 id 立即抛错：
   * 静默覆盖会清空其学习资本而能力观测史仍残留（状态撕裂）。
   * bid 缺省 = trueCost（如实报价）。
   */
  registerAgent(spec: CompoundAgentSpec, bid?: number): this {
    const capacity = spec.capacity;
    const admitted: CompoundAgentSpec = {
      ...snapshotMarketRegistration(spec),
      ...(capacity === undefined ? {} : { capacity }),
    };
    if (this.agents.has(admitted.id))
      throw new MechanismError(
        `CompoundBrain: agent '${admitted.id}' is already registered (re-registration would wipe its learning capital)`,
      );
    this.agents.set(admitted.id, {
      spec: admitted,
      bid: bid ?? admitted.trueCost,
      capacity: admitted.capacity ?? 1,
      capital: new Map(),
      attempts: new Map(),
      successes: new Map(),
      obsHistory: new Map(),
    });
    for (const c of admitted.capabilities) {
      if (!this.caps.has(c)) {
        this.caps.set(c, {
          observations: [],
          observationsVersion: 0,
          fitCache: null,
          valueEwma: null,
          shareEwma: new Map(),
          alphaHat: 0,
          betaHat: 0,
          r2: 0,
          mixture: [],
        });
      }
    }
    return this;
  }

  /**
   * 报价更新（机制输入面，08#11）：注册后更新报价。报价是机制的公开
   * 输入（DSIC 恰意味着任意报价都被接受），实验中的「虚报」经
   * CompoundBrainSimulator.misreport 表达——misreport 自 CompoundBrain
   * 迁出（原方法零调用方）。未知 id 与 register 的重复注册同类：
   * 都是调用方 bug，静默跳过会让 DSIC 实验带着错误定价跑完全程
   */
  setBid(agentId: string, bid: number): this {
    const a = this.agents.get(agentId);
    if (!a) throw new MechanismError(`Unknown agent: ${agentId}`);
    a.bid = bid;
    return this;
  }

  /**
   * 模拟驱动面（08#11）：只读私有真相快照——真实成本/真实基准质量/
   * 当前资本（副本）。仅供 CompoundBrainSimulator 抽样真实动力学；
   * 机制自身的任何数值路径绝不读取（trueQuality 对机制不可见是
   * DSIC 定理的前提）。未知 id 返回 null（分配产出必为已注册 agent，
   * null 即内部不变量违例，由模拟器抛错暴露）。
   */
  simFacts(agentId: string): CompoundSimFacts | null {
    const a = this.agents.get(agentId);
    if (!a) return null;
    return {
      trueCost: a.spec.trueCost,
      trueQuality: { ...a.spec.trueQuality },
      capital: Object.fromEntries(a.capital),
    };
  }

  /** Experimental read-only facts bound to the authoritative pending task.
   * Concurrent outcomes must use capital at assignment, not sequential
   * settlement order. Missing pending rows are not simulated again. */
  simFactsAtAssignment(taskId: string): {
    agentId: string;
    capability: string;
    trueCost: number;
    trueQuality: number;
    capitalAtAssignment: number;
    taskValue: number;
  } | null {
    const p = this.pending.get(taskId);
    if (!p) return null;
    const a = this.agents.get(p.agentId);
    if (!a) return null;
    return {
      agentId: p.agentId,
      capability: p.capability,
      trueCost: p.trueCost,
      trueQuality: ownNumber(a.spec.trueQuality, p.capability) ?? 0.5,
      capitalAtAssignment: p.kBefore,
      taskValue: p.taskValue,
    };
  }

  // ---------- 公开估计（与报价无关——DSIC 定理的前提） ----------

  /**
   * agent 在能力 c 上的基础质量估计：凭证先验 × 观测收缩（null 模型：q = base）。
   * 凭证锚定同 qHat：小样本时观测均值是纯噪声（1-2 次 Bernoulli 失败
   * 曾把估计毒化到 0.30/0.38，饿死挑战者），λ = n/(n+10) 插值锚定。
   */
  private baseEstimate(a: AgentState, c: string): number {
    const cred = ownNumber(a.spec.credentialQuality, c) ?? ownNumber(a.spec.trueQuality, c) ?? 0.5;
    const n = a.attempts.get(c) ?? 0;
    const s = a.successes.get(c) ?? 0;
    const w = this.config.priorWeight;
    const raw = w + n > 0 ? (w * cred + s) / (w + n) : cred;
    const lambda = n / (n + 10);
    return Math.min(0.98, Math.max(0.02, cred + lambda * (raw - cred)));
  }

  /**
   * 后验混合曲线在资本 k 处的（归一化）学习水平：
   *    mixValue(k) = Σ_g w_g · α_g · (1 − e^{−β_g k})
   * 定价用后验均值而非点估计：(α, β) 在小样本下不可辨识（β̂ 在网格
   * 边界 0.50 与 0.03-0.08 间跳变，振幅被系统性低估一半——实证 seed 44：
   * α̂(1−base)=0.19 vs 真值 0.375），点估计外推产生幻想与振荡。混合
   * 定价天然对冲：慢曲线保持 Δq 尾部、快曲线限制早期幅度，且含 α=0
   * 分量——barely 检出时自动向 null 收缩（软门限，取代人工 n/(n+20)）。
   */
  private mixValue(c: string, k: number): number {
    const cs = this.caps.get(c);
    if (!cs || cs.mixture.length === 0) return 0;
    let v = 0;
    for (const g of cs.mixture) v += g.weight * g.alpha * (1 - Math.exp(-g.beta * k));
    return v;
  }

  /**
   * 校准曲线上的质量估计（消除双重计数）。
   *
   * 双重计数陷阱：朴素构造 q̂ = baseEstimate + curve(k) 中，baseEstimate
   * 是观测成功率的 Bayesian 收缩——观测已包含学习水平，再叠加完整曲线
   * 会重复计入，q̂ 系统性高估。一致估计：从每个观测中先减去该时点的
   * 曲线增益（混合曲线口径），再对残差做 Bayesian 收缩得到 base_adj。
   * 在真实模型下 E[残差] = base（无偏），q̂ = base_adj + curve(k) 一致。
   * 未检出（mixture 空）时退化为 null 模型的 baseEstimate。
   *
   * 凭证锚定：校准模型中 base 是已知 nuisance（凭证），base_adj 的残差
   * 重估在 m 小时是纯噪声——2 次 Bernoulli 失败把 base 毒化到 0.30
   * （真值 0.5，实证 seed 33：trainee 被饿死 48 批）。置信插值
   * base = cred + λ·(baseRaw − cred)，λ = m/(m+10)：小样本锚定凭证，
   * 证据积累后收敛到残差一致估计。
   *
   * memo ≠ null 时按 (agentId, capability, k) 记忆：q̂ 与报价无关（DSIC
   * 前提），完整求解与每个 Clarke pivot 重解对同一键取到同一 double，
   * 纯替换重复求值（位级不变）。记忆表生命周期限于单次 allocateBatch
   * 调用——settle 会改 mixture/obsHistory，跨批复用必错。
   */
  private qHat(a: AgentState, c: string, k: number, memo: EdgeMemo | null = null): number {
    if (memo) {
      let byCapability = memo.q.get(a);
      if (!byCapability) {
        byCapability = new Map();
        memo.q.set(a, byCapability);
      }
      let byCapital = byCapability.get(c);
      if (!byCapital) {
        byCapital = new Map();
        byCapability.set(c, byCapital);
      }
      const cached = byCapital.get(k);
      if (cached !== undefined) return cached;
      const v = this.qHatCompute(a, c, k);
      byCapital.set(k, v);
      return v;
    }
    return this.qHatCompute(a, c, k);
  }

  private qHatCompute(a: AgentState, c: string, k: number): number {
    const cs = this.caps.get(c);
    if (!cs || cs.mixture.length === 0) return this.baseEstimate(a, c);
    const cred = ownNumber(a.spec.credentialQuality, c) ?? ownNumber(a.spec.trueQuality, c) ?? 0.5;
    const hist = a.obsHistory.get(c) ?? [];
    const w = this.config.priorWeight;
    let num = w * cred;
    for (const o of hist) {
      const gain = (1 - cred) * this.mixValue(c, o.k);
      num += (o.success ? 1 : 0) - gain;
    }
    const m = hist.length;
    const baseRaw = w + m > 0 ? num / (w + m) : cred;
    const lambda = m / (m + 10);
    const base = Math.min(0.98, Math.max(0.02, cred + lambda * (baseRaw - cred)));
    return base + (1 - base) * this.mixValue(c, k);
  }

  /**
   * 增长影子价值 g（公开量的函数：资本、份额、校准、探索计数）。
   *
   * 视野累计增益 Δq = q̂(k+H) − q̂(k)：再积累 H 单位资本的累计质量增益。
   * 为什么不能用边际形式 dq·H：dq(k) = α(1−base)βe^{−βk} 本身按 e^{−βk}
   * 衰减，dq·H 假设边际增益在整个视野持续，高估因子 ≈ βH（H=80、β=0.12
   * 时 10 倍——实证：校准检出瞬间 g_t=16.8 的野值补贴，昂贵潜力股场景
   * 亏损 49.5）。正确级数和 Σ_{j<H} dq(k+j) = Δq(k,k+H) = α(1−base)e^{−βk}
   * ·(1−e^{−βH}) ≤ α(1−base) 天然有界。
   *
   * (1−base) 因子自带冷启动自愈：早期失败压低 base → 学习余量 (1−base)
   * 变大 → Δq 补偿上升——单次 Bernoulli 失败不再饿死挑战者（旧形式下
   * q̂ 崩到 0.375 后 15 批无法翻身，实证 seed 11）。
   *
   * 份额 = max(历史分派 EWMA, 孵化底线)。纯 EWMA 有自我强化锁定缺陷：
   * 在位者 share≈1 获得巨额补贴，挑战者 share≈0 被饿死。孵化底线
   * 1/(n·(1+β̂k)) 修复之：底线在先验 1/n 起步（任何有学习余量的 agent
   * 都值得孵化尝试），随资本按学习饱和时标 1/β̂ 衰减——Δq 本身也按
   * e^{−β̂k} 衰减，双重衰减保证对不可投资 agent 的补贴损失有界。
   *
   * 为什么相变定律（lawKMin）不能进这里的定价：孵化可行性本质上依赖
   * 净价值比较，含 agent 自身报价 b_i——g 一旦依赖 b_i，仿射最大化器
   * 证明失效（低报可打开「孵化门」换取增长补贴），DSIC 破坏。事实上
   * 可证明 g 必须与全部报价无关（对 j≠i 的 DSIC 要求 g_j 不依赖 b_i，
   * 对 j 自身要求 g_j 不依赖 b_j）。因此 bid-free 的 g 在「公开信息
   * 不可区分」的两个场景（便宜潜力股 vs 昂贵潜力股）中必然行为相同
   * ——对后者适度亏损投资是 DSIC 约束下的结构性代价，由 Δq 与底线的
   * 双重衰减兜底（昂贵场景缺口 ~4，g 包络在 k≈3 处降至缺口以下）。
   * 闭式定律只存在于 advise()（信息层，不参与定价）。
   *
   * 探索项不只是利用-探索权衡，更是校准的信息引擎：学习曲线拟合需要
   * 低资本（k 小）观测流，赢家通吃的流在 k~1/β 后不再产生形状信息
   * （实证：单流 150 观测检出率 5/20，双 agent 交错流 27/30）。
   *
   * γ 门控整体 g（含探索）：探索是信息投资，属于增长预算的一部分——
   * γ=0 时 g≡0，机制严格退化为静态批量 VCG（对照臂纯净性）。
   */
  private growthValue(a: AgentState, c: string, memo: EdgeMemo | null = null): number {
    if (memo) {
      let byCapability = memo.g.get(a);
      if (!byCapability) {
        byCapability = new Map();
        memo.g.set(a, byCapability);
      }
      const cached = byCapability.get(c);
      if (cached !== undefined) return cached;
      const v = this.growthValueCompute(a, c, memo);
      byCapability.set(c, v);
      return v;
    }
    return this.growthValueCompute(a, c, memo);
  }

  private growthValueCompute(a: AgentState, c: string, memo: EdgeMemo | null): number {
    const cs = this.caps.get(c);
    if (!cs) return 0;
    if (this.config.growthDiscount <= 0) return 0;
    const vBar = cs.valueEwma ?? this.config.defaultTaskValue;
    const k = a.capital.get(c) ?? 0;
    const dQ = this.qHat(a, c, k + this.config.growthHorizon, memo) - this.qHat(a, c, k, memo);
    const n = this.capableCount(c, memo);
    if (n === 0) return 0;
    // 孵化底线：按学习饱和时标 1/β̂ 随资本衰减（未校准 β̂=0 时底线不衰减，
    // 但此时 Δq=0，无副作用）
    const floorShare = 1 / (n * (1 + cs.betaHat * k));
    const share = Math.max(cs.shareEwma.get(a.spec.id) ?? 1 / n, floorShare);
    const m = a.attempts.get(c) ?? 0;
    const explore = this.config.exploreCoefficient / Math.sqrt(1 + m);
    return vBar * this.config.growthDiscount * (dQ * share + explore);
  }

  /** 具备能力 c 的 agent 总数（公开分母：不随 VCG 排除集变化）。
   * 逐批内为常量，经记忆表 O(1) 复用——替代每边一次的 O(A) 过滤扫描 */
  private capableCount(c: string, memo: EdgeMemo | null = null): number {
    if (memo) {
      const cached = memo.nCapable.get(c);
      if (cached !== undefined) return cached;
    }
    let n = 0;
    for (const x of this.agents.values()) {
      if (x.spec.capabilities.includes(c)) n++;
    }
    if (memo) memo.nCapable.set(c, n);
    return n;
  }

  // ---------- 校准 ----------

  /**
   * 网格 Bernoulli 极大似然拟合：x ∈ {0,1}（成败），
   * p(k) = base + α(1−base)(1−e^{−βk})，base = 时不变凭证基准
   * （per-agent 已知 nuisance）。
   *
   * 为什么用精确对数似然而非高斯 SSE 近似：SSE 口径需要 σ̂²——
   * 实证中 σ̂² 从 null 残差估计（sseNull/(n−1)），把学习信号本身
   * 当噪声计入，σ̂² 系统性膨胀（可学习场景下 mixture 覆盖全部 2091 个
   * 网格点，mixValue 收缩到均匀网格平均≈0.25，学习水平被腰斩——
   * 实证 seed 33：q̂(k=16)=0.69 vs 真值 0.82，trainee 恰在收获期
   * 被饿死）。Bernoulli 似然无需方差估计：
   *    ll = Σ [x·ln p + (1−x)·ln(1−p)]
   * 这是指数族精确似然，小样本下给出最优推断；deviance
   * D = 2(ll_max − ll_0) 在 null 下近似 χ²(2)（2 个自由参数），
   * 检测门限有精确分布理论支撑。
   *
   * 为什么拟合原始单位而非归一化 ŝ=(x−base)/(1−base)：归一化把
   * Bernoulli 噪声按 1/(1−base) 放大（base=0.98 时失败观测 ŝ=−49）。
   *
   * 返回最优拟合、null 对数似然与后验混合分量：
   * w_g ∝ exp(ll_g − ll_max)，仅含「自身通过学习门限」的分量——
   * 2(ll_g − ll₀) ≥ 1.2（与 calibrate 的维持门限一致）。
   * 门限与定价必须自洽：deviance 门限是「拒绝 α=0」的假设检验，
   * 若定价混合再纳入 null/近-null 分量，等于检验后又把被拒绝的
   * 假设请回来——双重收缩把学习水平腰斩（实证 seed 33：混合覆盖
   * 全部 2091 网格点，mv(7)≈0.19 vs 幸存分量均值≈0.45，trainee
   * 恰在收获期被饿死）。定价 = 幸存假设上的后验，推断才是自洽的。
   * 附加截断：ll_max − ll_g > ln(200)（似然比 < 1/200）的分量丢弃。
   *
   * β 网格 [0.001, 0.5]：β→∞ 是曲线的不可识别退化方向（阶跃函数），
   * 且真实 LLM 学习曲线 β∈[0.03, 0.3] 量级——超出即小样本过拟合。
   */
  private fitGrid(obs: Array<{ base: number; k: number; success: boolean }>): FitGridResult {
    let best = { alpha: 0, beta: 0, ll: -Infinity };
    const llGrid: number[] = [];
    const logTerm = (p: number, x: number): number => {
      const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
      return x > 0.5 ? Math.log(q) : Math.log(1 - q);
    };
    // exp(−β·k) 与 α 无关：按 β 预计算一列（51×41 网格点 → 41 列），
    // exp 调用缩减 51 倍。校准在每次 settle 都会重跑，这是经常性 CPU 税；
    // 预计算与内联求值位级相同（同一 double 输入的同一表达式）。
    const n = obs.length;
    const bases = new Float64Array(n);
    const oneMinusBase = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      bases[i] = obs[i]!.base;
      oneMinusBase[i] = 1 - obs[i]!.base;
    }
    const expNegBetaK: Float64Array[] = [];
    for (let bi = 0; bi <= 40; bi++) {
      const beta = Math.pow(10, -3 + (bi * 2.7) / 40);
      const col = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        col[i] = Math.exp(-beta * obs[i]!.k);
      }
      expNegBetaK.push(col);
    }
    for (let ai = 0; ai <= 50; ai++) {
      const alpha = ai / 50;
      for (let bi = 0; bi <= 40; bi++) {
        const col = expNegBetaK[bi]!;
        let ll = 0;
        for (let i = 0; i < n; i++) {
          const p = bases[i]! + alpha * oneMinusBase[i]! * (1 - col[i]!);
          ll += logTerm(p, obs[i]!.success ? 1 : 0);
        }
        llGrid.push(ll);
        if (ll > best.ll + 1e-12) best = { alpha, beta: Math.pow(10, -3 + (bi * 2.7) / 40), ll };
      }
    }
    // null 对数似然（α=0，p = base 精确值，与 β 无关）
    let llNull = 0;
    for (const o of obs) {
      llNull += logTerm(o.base, o.success ? 1 : 0);
    }
    // 后验混合：仅纳入自身通过学习门限（2(ll_g − ll₀) ≥ 1.2，与
    // calibrate 维持门限一致）的分量
    const cutoff = best.ll - Math.log(200);
    const mixture: CurveComponent[] = [];
    let wSum = 0;
    let idx = 0;
    for (let ai = 0; ai <= 50; ai++) {
      const alpha = ai / 50;
      for (let bi = 0; bi <= 40; bi++) {
        const ll = llGrid[idx++]!;
        if (ll < cutoff) continue;
        if (2 * (ll - llNull) < 1.2) continue;
        const weight = Math.exp(ll - best.ll);
        const beta = Math.pow(10, -3 + (bi * 2.7) / 40);
        mixture.push({ alpha, beta, weight });
        wSum += weight;
      }
    }
    for (const g of mixture) g.weight /= wSum;
    return { best, llNull, mixture };
  }

  /**
   * fitGrid 的精确 memo（08#3「经常性 CPU 税」收口）：51×41 网格 × 观测数
   * 的对数似然全量重算（≈百万次对数求值）只在观测真正变更后发生。
   * 键 = 观测变更计数（observationsVersion，append 与容量淘汰都递增）；
   * 命中时返回缓存的原对象——值是首次计算的同一组 double，位级不变
   * （mixture 的权重归一在 fitGrid 返回前完成，此后只读；跨命中复用
   * 同一引用并再次赋给 cs.mixture，数值语义与重算完全相同）。
   * 缓存生命周期 = 该能力的整个学习史（无跨批价问题：观测是唯一的输入，
   * 与 EdgeMemo 的「严禁跨 allocateBatch」约束不同源）。
   */
  private fitGridCached(cs: CapabilityState): FitGridResult {
    if (cs.fitCache?.version === cs.observationsVersion) {
      return cs.fitCache.result;
    }
    const result = this.fitGrid(cs.observations);
    cs.fitCache = { version: cs.observationsVersion, result };
    return result;
  }

  /**
   * 重拟合某能力的 (α̂, β̂)。
   * 估计器：Bernoulli 极大似然 + deviance 显著性门限。
   *   - null 模型：无学习（q = 凭证基准），ll₀；
   *   - D = 2(ll_max − ll₀) 在 null 下近似 χ²(2)（Wilks）；
   *   - D 超过门限才接受学习信号。
   *
   * 滞回门限：进入 6（χ²(2) 上尾 ≈ 5%），维持 1.2。
   * 维持门限必须显著低于进入门限：检出后新的失败观测会同时伤害
   * 曲线似然、帮助 null（失败在 p=0.5 下比 p=0.65 下更可能），
   * deviance 单调下降直至击穿——实证 seed 33：b=25 检出 → b=26-30
   * trainee 获任务 → 2 次失败把 deviance 拖回 2.5 以下 → b=35 丢失
   * 检测 → 饿死 10 批 → b=45 再检出已无回收窗口。粘滞的维持门限
   * 是序贯检测的标准防振荡手段；误报防护主要由进入门限承担。
   * 门限经 20 seed × 150 批不可学习 regime 实证校准。
   *
   * 为什么不用分箱：学习在 k ~ 1/β 处饱和（β=0.15 → k≈20），而资本可
   * 累积到上百——k 等宽分箱把整个学习瞬态压进第一个箱，信号被摧毁。
   *
   * 保守哲学：宁可错失增长，不可虚投。中等信号的漏检是真实的信息论
   * 极限（饱和后观测不携带形状信息）。
   */
  // The one-argument path still recalibrates the current state for the
  // cache probes; settlement passes a staged candidate before ledger commit.
  private calibrate(c: string, cs = this.caps.get(c)!): void {
    const obs = cs.observations;
    if (obs.length < this.config.minCalibrationAttempts) {
      cs.alphaHat = 0;
      cs.betaHat = 0;
      cs.r2 = 0;
      cs.mixture = [];
      return;
    }

    const { best, llNull, mixture } = this.fitGridCached(cs);
    const deviance = 2 * (best.ll - llNull);
    const wasDetected = cs.alphaHat > 0;
    const threshold = wasDetected
      ? (this.config.calibrateKeepDeviance ?? 1.2)
      : (this.config.calibrateDetectDeviance ?? 6);
    if (deviance <= threshold) {
      cs.alphaHat = 0;
      cs.betaHat = 0;
      cs.r2 = 0;
      cs.mixture = [];
      return;
    }
    cs.alphaHat = best.alpha;
    cs.betaHat = best.beta;
    // McFadden 伪 R²：1 − ll/ll₀（两者皆负，比值无量纲）
    cs.r2 = llNull < 0 ? Math.max(0, Math.min(1, 1 - best.ll / llNull)) : 0;
    cs.mixture = mixture;
  }

  // ---------- 核心：批量分配（增长增广 WDP + Clarke pivot） ----------

  /**
   * 求解增广 WDP。excludedAgentId ≠ null 时排除该 agent（重解 W*_{−i}）。
   * memo 为本批共享的边估值记忆表（跨完整求解与全部 pivot 重解复用）。
   * 返回 { W, assignmentEdges }（assignmentEdges 仅在完整求解时填充）。
   */
  private solveWDP(
    tasks: CompoundTaskSpec[],
    excludedAgentId: string | null,
    memo: EdgeMemo,
  ): {
    W: number;
    edges: Array<{ taskIdx: number; agentId: string; edge: FlowEdgeRef; vQ: number; g: number }>;
  } {
    const agentList = [...this.agents.values()].filter((a) => a.spec.id !== excludedAgentId);
    const agentIdx = new Map(agentList.map((a, i) => [a.spec.id, i]));
    // 资格成员测试 O(1) 化：includes 对每个 (task, agent) 对做 O(C) 线性
    // 扫描；本调用内按 spec.capabilities 现值建 Set（A·C）后降为哈希
    // 查询。has/includes 对同一数组内容恒同布尔，边构造序不变，位级不变
    const capSets = new Map<AgentState, Set<string>>();
    for (const a of agentList) capSets.set(a, new Set(a.spec.capabilities));
    const S = 0;
    const taskBase = 1;
    const agentBase = taskBase + tasks.length;
    const T = agentBase + agentList.length;
    const mcf = new MinCostFlow(T + 1);

    for (let j = 0; j < tasks.length; j++) {
      mcf.addEdge(S, taskBase + j, 1, 0);
      mcf.addEdge(taskBase + j, T, 1, 0); // 自由处置：允许弃标
    }
    for (const a of agentList) {
      mcf.addEdge(agentBase + agentIdx.get(a.spec.id)!, T, a.capacity, 0);
    }

    const edges: Array<{
      taskIdx: number;
      agentId: string;
      edge: FlowEdgeRef;
      vQ: number;
      g: number;
    }> = [];
    for (let j = 0; j < tasks.length; j++) {
      const task = tasks[j]!;
      const c = task.capability;
      const cs = this.caps.get(c);
      for (const a of agentList) {
        if (!capSets.get(a)!.has(c)) continue;
        const q = this.qHat(a, c, a.capital.get(c) ?? 0, memo);
        const g = cs ? this.growthValue(a, c, memo) : 0;
        // 费用 = b − v·q̂ − g（福利的相反数）。索引缺位即不变量违例
        // （08#4）：?? 0 静默回退会把该边算到 0 号 agent 头上——错账
        // 无痕。直接抛错让调用方在注入点修复。
        const idx = agentIdx.get(a.spec.id);
        if (idx === undefined) {
          throw new MechanismError(
            `CompoundBrain.welfareOf: agent '${a.spec.id}' missing from index (internal invariant)`,
          );
        }
        const edge = mcf.addEdge(taskBase + j, agentBase + idx, 1, a.bid - task.value * q - g);
        edges.push({ taskIdx: j, agentId: a.spec.id, edge, vQ: task.value * q, g });
      }
    }

    const { cost } = mcf.run(S, T);
    return { W: -cost, edges };
  }

  /**
   * 批量分配 + Clarke pivot 定价（增长增广 WDP）。同一批内 agent 至多承接
   * capacity 个任务；支付按 bundle 计价（p_i = b_i·k_i + W* − W*_{−i}），
   * 报表口径的 per-task payment 为 bundle 支付均摊。弃标任务计入
   * droppedTasks。产出的 taskId 必须经 settle() 结算以驱动学习资本。
   */
  allocateBatch(tasks: CompoundTaskSpec[]): CompoundAllocation {
    if (!Array.isArray(tasks)) throw new MechanismError('Invalid compound task list');
    tasks = Array.from(tasks, (t) => {
      const raw: unknown = t;
      if (raw === null || typeof raw !== 'object')
        throw new MechanismError('Invalid compound task');
      const { capability, value } = t;
      if (typeof capability !== 'string' || !capability || !Number.isFinite(value) || value < 0)
        throw new MechanismError('Invalid compound task value or capability');
      return { capability, value };
    });

    if (tasks.length === 0) {
      return {
        assignments: [],
        payments: {},
        totalPayment: 0,
        welfareAugmented: 0,
        welfareCurrent: 0,
        growthInvestment: 0,
        droppedTasks: 0,
      };
    }

    const allocatedAt = this.now();
    if (!Number.isFinite(allocatedAt) || allocatedAt < 0)
      throw new MechanismError('Invalid compound allocation clock');
    const valueRollback = new Map<CapabilityState, number | null>();
    const sharePlans = new Map<CapabilityState, Map<string, number>>();
    const pendingPlans: Array<{
      id: string;
      entry: {
        agentId: string;
        capability: string;
        kBefore: number;
        taskValue: number;
        trueCost: number;
        allocatedAt: number;
      };
    }> = [];
    let nextTaskSeq = this.taskSeq;
    let result: CompoundAllocation;
    try {
      // 更新各能力价值 EWMA（公开量）。单遍分组：价值 EWMA 与份额 EWMA
      // 两段各自做「按能力过滤 tasks」的 O(T·C) 扫描（外加两次 Set 构建）
      // ——一次 O(T) 遍历同时产出 [首现序能力表, 各能力价值表(任务序),
      // 各能力任务下标表(任务序)]，后续逐能力消费的取值序与原
      // filter/flatMap 逐项相同，位级不变
      const distinctCaps: string[] = [];
      const valuesByCap = new Map<string, number[]>();
      const idxByCap = new Map<string, number[]>();
      for (let j = 0; j < tasks.length; j++) {
        const c = tasks[j]!.capability;
        let values = valuesByCap.get(c);
        if (!values) {
          distinctCaps.push(c);
          values = [];
          valuesByCap.set(c, values);
          idxByCap.set(c, []);
        }
        values.push(tasks[j]!.value);
        idxByCap.get(c)!.push(j);
      }
      for (const c of distinctCaps) {
        const cs = this.caps.get(c);
        if (!cs) continue;
        const values = valuesByCap.get(c)!;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        // 价值 EWMA 系数配置化（08#6）：0.8/0.2 硬编码与 shareAlpha 的
        // 配置面不对称——两条 EWMA 同属「公开平滑量」语义
        const alphaV = this.config.valueAlpha ?? 0.2;
        const next = cs.valueEwma === null ? mean : (1 - alphaV) * cs.valueEwma + alphaV * mean;
        if (!Number.isFinite(next)) throw new MechanismError('Invalid compound value EWMA');
        valueRollback.set(cs, cs.valueEwma);
        cs.valueEwma = next;
      }

      // 完整求解（记忆表生命周期 = 本方法调用：pivot 重解共享同一批边估值）
      const memo: EdgeMemo = { q: new Map(), g: new Map(), nCapable: new Map() };
      const full = this.solveWDP(tasks, null, memo);
      const winners = full.edges.filter((e) => e.edge.cap === 0); // 容量耗尽 = 被占用
      const kOf = new Map<string, number>();
      for (const e of winners) kOf.set(e.agentId, (kOf.get(e.agentId) ?? 0) + 1);

      // Clarke pivot：逐赢家重解 W*_{−i}
      const payments: Record<string, number> = {};
      const assignmentByTask = new Map<number, { agentId: string; vQ: number; g: number }>();
      for (const e of winners)
        assignmentByTask.set(e.taskIdx, { agentId: e.agentId, vQ: e.vQ, g: e.g });

      for (const [agentId, k] of kOf) {
        const a = this.agents.get(agentId)!;
        const without = this.solveWDP(tasks, agentId, memo);
        setOwnNumber(payments, agentId, a.bid * k + (full.W - without.W));
      }

      // 份额 EWMA 更新（公开量：按本批分派比例；分组结构复用上方单遍遍历）
      for (const c of distinctCaps) {
        const cs = this.caps.get(c);
        if (!cs) continue;
        const taskIdxOfCap = idxByCap.get(c)!;
        const winCounts = new Map<string, number>();
        for (const i of taskIdxOfCap) {
          const asg = assignmentByTask.get(i);
          if (asg) winCounts.set(asg.agentId, (winCounts.get(asg.agentId) ?? 0) + 1);
        }
        const shares = new Map(cs.shareEwma);
        for (const a of this.agents.values()) {
          if (!a.spec.capabilities.includes(c)) continue;
          const frac = (winCounts.get(a.spec.id) ?? 0) / taskIdxOfCap.length;
          const prev = cs.shareEwma.get(a.spec.id) ?? 1 / this.capableCount(c, memo);
          const next = (1 - this.config.shareAlpha) * prev + this.config.shareAlpha * frac;
          if (!Number.isFinite(next) || next < 0 || next > 1)
            throw new MechanismError('Invalid compound share EWMA');
          shares.set(a.spec.id, next);
        }
        sharePlans.set(cs, shares);
      }

      // 组装结果
      const assignments: CompoundAssignment[] = [];
      let welfareCurrent = 0;
      let growthInvestment = 0;
      for (let j = 0; j < tasks.length; j++) {
        const asg = assignmentByTask.get(j);
        if (!asg) continue;
        const task = tasks[j]!;
        const a = this.agents.get(asg.agentId)!;
        if (!Number.isSafeInteger(nextTaskSeq + 1))
          throw new MechanismError('Compound task identifier overflow');
        const taskId = `ct-${++nextTaskSeq}`;
        pendingPlans.push({
          id: taskId,
          entry: {
            agentId: asg.agentId,
            capability: task.capability,
            kBefore: a.capital.get(task.capability) ?? 0,
            taskValue: task.value,
            trueCost: a.spec.trueCost,
            allocatedAt,
          },
        });
        // vQ = V·q̂ 已在边上算好，直接取 q̂——除回 task.value 在 value=0 时
        // 产生 0/0=NaN 并渗入分配记录与下游比较
        const estQuality = task.value > 0 ? asg.vQ / task.value : 0;
        assignments.push({
          taskId,
          agentId: asg.agentId,
          capability: task.capability,
          payment: (ownNumber(payments, asg.agentId) ?? 0) / (kOf.get(asg.agentId) ?? 1),
          taskValue: task.value,
          estQuality,
          growthValue: asg.g,
        });
        welfareCurrent += asg.vQ - a.bid;
        growthInvestment += asg.g;
      }

      const totalPayment = Object.values(payments).reduce((x, y) => x + y, 0);
      if (![totalPayment, full.W, welfareCurrent, growthInvestment].every(Number.isFinite))
        throw new MechanismError('Nonfinite compound allocation objective');
      result = {
        assignments,
        payments,
        totalPayment,
        welfareAugmented: full.W,
        welfareCurrent,
        growthInvestment,
        droppedTasks: tasks.length - assignments.length,
      };
    } catch (e) {
      for (const [cs, prior] of valueRollback) cs.valueEwma = prior;
      throw e;
    }
    // All external inputs, solver results and clocks have been admitted.
    for (const [cs, shares] of sharePlans) cs.shareEwma = shares;
    for (const p of pendingPlans) this.pending.set(p.id, p.entry);
    this.taskSeq = nextTaskSeq;
    this.safeWarnBacklogIfNeeded();
    this.guardedEmit('allocated', {
      assignments: result.assignments.map((a) => ({ ...a })),
      payments: { ...result.payments },
    });
    return result;
  }

  /**
   * 在途台账积压告警（迟滞）：越过 pendingBacklogWarnAt 发一次
   * 'backlog_warning' 事件并记警告日志，回落到阈值一半以下才重新武装。
   * 在 allocateBatch 与 settle 尾部各评估一次（计数只经前者上升、
   * 只经后者下降，两处齐备迟滞才能完整闭环）。
   * 纯可观测性钩子——不抛错、不拒绝分配（那会改变机制行为），
   * 也不读取任何进入定价的数值。
   */
  private safeWarnBacklogIfNeeded(): void {
    try {
      this.warnBacklogIfNeeded();
    } catch (e) {
      logError('CompoundBrain', 'backlog diagnostic failed (state change kept):', e);
    }
  }
  private warnBacklogIfNeeded(): void {
    const threshold = this.config.pendingBacklogWarnAt ?? 0;
    if (threshold <= 0) return;
    const count = this.pending.size;
    if (!this.backlogWarned && count >= threshold) {
      this.backlogWarned = true;
      const oldestAgeMs = this.oldestPendingAgeMs();
      logWarn(
        'CompoundBrain',
        `Settlement backlog reached ${count} (threshold ${threshold}); ` +
          `oldest entry ${oldestAgeMs}ms old. Late/missing settle() calls stall ` +
          'learning capital and skew calibration observations.',
      );
      this.guardedEmit('backlog_warning', { count, oldestAgeMs, threshold });
    } else if (this.backlogWarned && count <= threshold / 2) {
      this.backlogWarned = false;
    }
  }

  /** 最老在途条目的滞留毫秒数（空台账为 0） */
  private oldestPendingAgeMs(): number {
    if (this.pending.size === 0) return 0;
    const now = this.now();
    let oldest = Infinity;
    for (const p of this.pending.values()) {
      if (p.allocatedAt < oldest) oldest = p.allocatedAt;
    }
    return now - oldest;
  }

  // ---------- 结算（驱动学习资本与校准） ----------

  /**
   * 结算 allocateBatch 产出的任务：按成败驱动学习资本、校准观测与
   * 已实现福利。返回 false = 台账中无此任务（未知 id 的幂等语义，或
   * 台账与组件状态不一致时发 'settle_skipped' 事件）。同一 taskId
   * 二次结算恒 false（validate-then-mutate，校验失败零残留）。
   */
  settle(taskId: string, success: boolean): boolean {
    if (typeof success !== 'boolean')
      throw new MechanismError('Boolean compound settlement outcome required');
    const p = this.pending.get(taskId);
    if (!p) return false;
    // 先全景校验、后统一变更（validate-then-mutate，08#2）：此前 delete
    // 先于 agent/capability 有效性校验——校验失败时条目已删、结算既未
    // 入账也无法重试（再调 settle 恒 false），静默丢结算。
    const a = this.agents.get(p.agentId);
    const cs = this.caps.get(p.capability);
    if (!a || !cs) {
      // 台账与组件状态不一致（agent 注销/能力撤除）：显式移除滞留条目
      // （否则永久毒化 backlog 健康度指标），但绝不静默——发独立事件留痕
      this.pending.delete(taskId);
      this.guardedEmit('settle_skipped', {
        taskId,
        agentId: p.agentId,
        capability: p.capability,
        reason: !a ? 'agent_missing' : 'capability_missing',
      });
      return false;
    }
    const priorWelfare = this.netWelfareSum,
      priorVersion = cs.observationsVersion;
    const nextWelfare = priorWelfare + ((success ? p.taskValue : 0) - p.trueCost);
    const cred =
      ownNumber(a.spec.credentialQuality, p.capability) ??
      ownNumber(a.spec.trueQuality, p.capability) ??
      0.5;
    const attempts = a.attempts.get(p.capability) ?? 0,
      successes = a.successes.get(p.capability) ?? 0,
      capital = a.capital.get(p.capability) ?? 0;
    if (
      !Number.isFinite(nextWelfare) ||
      !Number.isFinite(cred) ||
      cred < 0 ||
      cred > 1 ||
      ![attempts, successes, capital, p.kBefore, priorVersion].every(
        (v) => Number.isSafeInteger(v) && v >= 0,
      ) ||
      successes > attempts ||
      ![attempts + 1, capital + 1, priorVersion + 1].every(Number.isSafeInteger)
    )
      throw new MechanismError('Invalid numeric compound settlement ledger');
    const hist = [...(a.obsHistory.get(p.capability) ?? []), { k: p.kBefore, success }];
    const nextCs: CapabilityState = {
      ...cs,
      observations: [...cs.observations, { base: cred, k: p.kBefore, success }],
      observationsVersion: priorVersion + 1,
    };
    const OBS_CAP = this.config.observationCap ?? 2000;
    if (OBS_CAP > 0) {
      if (nextCs.observations.length > OBS_CAP)
        nextCs.observations.splice(0, nextCs.observations.length - OBS_CAP);
      if (hist.length > OBS_CAP) hist.splice(0, hist.length - OBS_CAP);
    }
    // Fit the candidate state before any authoritative ledger change.
    this.calibrate(p.capability, nextCs);
    if (![nextCs.alphaHat, nextCs.betaHat, nextCs.r2].every(Number.isFinite))
      throw new MechanismError('Invalid compound calibration result');
    if (
      this.pending.get(taskId) !== p ||
      cs.observationsVersion !== priorVersion ||
      this.netWelfareSum !== priorWelfare
    )
      throw new MechanismError('Compound settlement changed during calibration');
    this.netWelfareSum = nextWelfare;
    a.attempts.set(p.capability, attempts + 1);
    if (success) a.successes.set(p.capability, successes + 1);
    a.capital.set(p.capability, capital + 1);
    a.obsHistory.set(p.capability, hist);
    Object.assign(cs, nextCs);
    this.pending.delete(taskId);
    this.guardedEmit('settled', {
      taskId,
      agentId: p.agentId,
      capability: p.capability,
      success,
      capitalAtAssignment: p.kBefore,
    } satisfies Settlement);
    // 结算使积压下降——迟滞释放判定必须在此评估（否则计数经 settle
    // 回落后，下一次越限永远等不到重新武装：释放检查只在 allocate
    // 尾部跑，而 allocate 只升不降）
    this.safeWarnBacklogIfNeeded();
    return true;
  }

  // ---------- 模拟（实验用：已迁 CompoundBrainSimulator，08#11） ----------

  /**
   * @deprecated 08#11 实验逻辑已迁 CompoundBrainSimulator——机制类不再
   * 实现模拟（真实动力学抽样与 RNG 流全部移出）。本方法是为既有调用方
   * （回归测试/示例）保留的薄委托：按 config.simAlpha/simBeta/seed 构造
   * 内部模拟器并复用，RNG 流与迁移前逐位一致。新代码请直接
   * `new CompoundBrainSimulator(brain, options)`。
   */
  simulateBatch(tasks: CompoundTaskSpec[]): {
    allocation: CompoundAllocation;
    settlements: Settlement[];
    realizedWelfare: number;
  } {
    this.compatSimulator ??= new CompoundBrainSimulator(this, {
      simAlpha: this.config.simAlpha ?? 0,
      simBeta: this.config.simBeta ?? 0,
      seed: this.config.seed,
    });
    return this.compatSimulator.simulateBatch(tasks);
  }

  // ---------- 相变定律顾问 ----------

  /** 各能力的在线校准快照：(α̂, β̂, 伪 R²) 与 learnable 综合判定 */
  calibrations(): CalibrationReport[] {
    return [...this.caps.entries()].map(([c, cs]) => ({
      capability: c,
      alphaHat: cs.alphaHat,
      betaHat: cs.betaHat,
      r2: cs.r2,
      attempts: cs.observations.length,
      learnable: isLearnableCalibration(cs), // 08#8：与 advise() 共享单点门限
    }));
  }

  /**
   * 组合顾问：对每个能力给出孵化状态（K_min 进度）与可承受凭证劣势（δ_max）。
   * 闭式定律直接来自培训/雇佣相变理论——校准参数实时代入。
   */
  advise(): CapabilityAdvice[] {
    const out: CapabilityAdvice[] = [];
    for (const [c, cs] of this.caps) {
      const capable = [...this.agents.values()].filter((a) => a.spec.capabilities.includes(c));
      if (capable.length === 0) continue;
      const T = this.config.growthHorizon;
      // baseEstimate 预计算：原实现对每个 a 重算全部其他 agent 的
      // baseEstimate（O(A²) 次含双 Map 查找的估值）。单次 advise 内
      // attempts/successes/credential 不变，预计算数组按 capable 同序
      // 取同一 double；delta 用 Math.max 链式折叠（与 Math.max(0, ...)
      // 展开在数值上逐位一致，含 NaN 传播与 ±0 取大）
      const ests = capable.map((a) => this.baseEstimate(a, c));
      const incubations: IncubationAdvice[] = capable.map((a, i) => {
        const k = a.capital.get(c) ?? 0;
        const base = ests[i]!;
        // 最佳替代者的凭证优势（相对于 a）
        let delta = 0;
        for (let j = 0; j < capable.length; j++) {
          if (j === i) continue;
          delta = Math.max(delta, ests[j]! - base);
        }
        const kMin = lawKMin(base, delta, cs.alphaHat, cs.betaHat, T);
        const deltaMax = lawDeltaMax(base, k, cs.alphaHat, cs.betaHat, T);
        return {
          agentId: a.spec.id,
          capital: k,
          base,
          qNow: this.qHat(a, c, k),
          qHorizon: this.qHat(a, c, k + T),
          kMin,
          deltaMax,
        };
      });
      out.push({
        capability: c,
        calibration: {
          capability: c,
          alphaHat: cs.alphaHat,
          betaHat: cs.betaHat,
          r2: cs.r2,
          attempts: cs.observations.length,
          learnable: isLearnableCalibration(cs), // 08#8：与 calibrations() 共享单点门限
        },
        incubations,
      });
    }
    return out;
  }

  // ---------- 单任务入口（插件 Brain 接口兼容） ----------

  submitTask(capability: string): {
    taskId: string;
    winnerId: string;
    capability: string;
    payment: number;
    socialValue: number;
  } | null {
    const alloc = this.allocateBatch([{ capability, value: this.config.defaultTaskValue }]);
    if (alloc.assignments.length === 0) return null;
    const a = alloc.assignments[0]!;
    return {
      taskId: a.taskId,
      winnerId: a.agentId,
      capability,
      payment: a.payment,
      socialValue: a.taskValue * a.estQuality,
    };
  }

  settleTask(taskId: string, success: boolean): boolean {
    return this.settle(taskId, success);
  }

  /** 公开状态（插件规则可用 brain.* 字段读取） */
  getState(): {
    settledCount: number;
    openTasks: number;
    successRate: number | null;
    netWelfare: number;
    /** 在途台账积压：漏结算的量与最长滞留时长（健康管道应接近 0） */
    pendingBacklog: { count: number; oldestAgeMs: number };
    /** 08#12：元素形状精化（原 Array<Record<string, unknown>>） */
    agents: AgentPublicState[];
  } {
    let attempts = 0;
    let successes = 0;
    for (const a of this.agents.values()) {
      attempts += [...a.attempts.values()].reduce((x, y) => x + y, 0);
      successes += [...a.successes.values()].reduce((x, y) => x + y, 0);
    }
    const agents = [...this.agents.values()].map((a) => ({
      id: a.spec.id,
      capabilities: [...a.spec.capabilities],
      capital: Object.fromEntries(a.capital),
      attempts: Object.fromEntries(a.attempts),
      successes: Object.fromEntries(a.successes),
    }));
    return {
      settledCount: attempts,
      openTasks: this.pending.size,
      // settledCount=0 时为 null：「无数据」不得报告为「全成功」
      successRate: attempts > 0 ? successes / attempts : null,
      netWelfare: this.netWelfareSum,
      pendingBacklog: { count: this.pending.size, oldestAgeMs: this.oldestPendingAgeMs() },
      agents,
    };
  }
}
