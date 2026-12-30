/**
 * engine-orchestrator —— 量子引擎编排器（01#24 拆分）。
 *
 * QuantumScheduler 此前是 ~2000 行的 god class，本模块把其中的量子引擎
 * 路径整块迁出：单任务真量子决策（QAOA/绝热退火）与三种批量联合演化
 * 载体（约束子空间精确 / 全空间态矢量分块 / QPU 后端）及各自的异步
 * 孪生、哈密顿量构建、坍缩解套用与量子引擎统计。迁移是纯委托——方法体
 * 逐字保留（调度器侧的亲和度/候选匹配/决策应用经 ctx 回调），事件名、
 * 错误消息、日志行、种子化随机数抽取序不变；可观测行为除两处**同波次
 * 修复**外不变：01#4 scheduleBatchQuantumQpu 在 await 后按实时并发余量
 * 封顶套用（不再 maxAssign: Infinity 超订），Q6 getBackend 改经 qpu 桶
 * 导入（默认后端注册面的变化，见导入处注释）。
 */

import type { Agent, Task, SchedulingDecision, TaskPriority } from '../types/quantum-types.js';
import { logInfo, logWarn } from '../utils/logger.js';
import { QuantumEngineError } from '../utils/errors.js';
import {
  BRUTE_FORCE_QUBIT_LIMIT,
  FULLSPACE_QUBIT_LIMIT,
  SCHEDULER_QUBIT_CAP,
  SCHEDULER_SUBSPACE_CAP,
  SUBSPACE_QAOA_DIMENSION_LIMIT,
} from './constants.js';
import type { AssignmentProblem, QuantumSolverOptions } from './quantum-optimizer.js';
import {
  qaoaSolve,
  annealSolve,
  defaultPenalties,
  couplingKey,
  isValidAssignment,
  welfareOf,
} from './quantum-optimizer.js';
import {
  buildSubspaceModelOwned,
  qaoaSolveSubspaceOwned,
  annealSolveSubspaceOwned,
  annealSolveSubspaceAsyncOwned,
} from './subspace-optimizer.js';
import type { SubspaceModel, SubspaceSolution } from './subspace-optimizer.js';
import type { QuantumBackend, QpuSolveOptions } from './qpu/quantum-backend.js';
// Q6：getBackend 经 qpu 桶导入——桶是默认后端的唯一注册点（见
// qpu/index.ts）；直接从 quantum-backend.js 取值导入不再隐式注册。
import { getBackend } from './qpu/index.js';
import { solveAssignmentOnBackend } from './qpu/solve.js';
import {
  exactPartialAssignmentWelfare,
  exactQpuWelfareModel,
  exactQpuRatio,
} from './qpu/exact-assignment-welfare.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
import { selectPriorityFeasibleBatch } from './priority-feasible-batch.js';
import { solveFactorizedHardAssignment } from '../research/hard-assignment-factorization.js';
import { evaluateFactorizedQaoaReference } from '../research/factorized-qaoa-reference.js';
import { resolveCommonSolverOptions } from './solver-common.js';
import { selectResourceAwareSubspaceRound } from './subspace-round-admission.js';
import { calibrateAssignmentDyadicPenaltyFrontier } from '../research/assignment-dyadic-penalty.js';
import { certifyAssignmentIsingSeparation } from '../research/assignment-ising-separation.js';
import { validTaskSolverFields, taskSolverFingerprint } from './task-lifecycle-manager.js';
// 01#24：仅类型依赖调度器模块（配置切片/批量报告/算法口径）——无运行时环依赖
import type {
  QuantumAlgorithm,
  QuantumBatchReport,
  QuantumSchedulerConfig,
} from './quantum-scheduler.js';

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/** 决策附带的次优候选数（01#24：单任务决策留在调度器侧，共用此口径） */
export const ALTERNATIVES_COUNT = 2;

/**
 * 01#24：引擎编排器所需的调度器上下文（窄接口，构造注入）。引擎不拥有
 * 注册表/亲和度/任务索引——空闲池快照、能力匹配、亲和度入哈密顿量与
 * 调度决策应用（历史/事件）都经此回调，行为与拆分前的调度器内联调用
 * 逐位一致。
 */
export interface QuantumEngineContext {
  readonly config: QuantumSchedulerConfig;
  /** 空闲池快照的 agent 全集来源 */
  getAgents(): Agent[];
  getAgent(agentId: string): Agent | undefined;
  getAgentRevision(agentId: string): symbol | undefined;
  isAgentAvailable(agentId: string): boolean;
  /** 显式任务 ID 批量的任务查找 */
  getTask(taskId: string): Task | undefined;
  /** 当前占用中的agent数（assigned/running），并发上限背压的读数 */
  activeAssignments(): number;
  /** 前置依赖是否全部完成 */
  dependenciesMet(task: Task): boolean;
  /** 按优先级桶顺序收集依赖已满足的全部挂起任务 */
  collectPendingCandidates(): Task[];
  /** 能力匹配（候选过滤与哈密顿量不合格位共用） */
  checkCapabilityMatch(agent: Agent, task: Task): boolean;
  /** agent-任务亲和度（经典评分四要素的加权和，进入哈密顿量） */
  agentAffinity(agent: Agent, task: Task): number;
  /** 应用一次已生成的调度决策（占用agent、入历史、广播事件） */
  applyAssignmentDecision(
    task: Task,
    decision: SchedulingDecision,
    onCommitted?: () => void,
  ): SchedulingDecision | null;
}

/** 量子引擎编排器：批量联合量子调度（subspace/fullspace/qpu）与单任务真量子决策 */
export class QuantumEngineOrchestrator {
  // 量子引擎统计：真实量子路径的运行计数与Born概率累积
  private quantumSingleDecisions = 0;
  private quantumBatchRuns = 0;
  private quantumBatchAssigned = 0;
  private quantumProbabilitySum = 0;
  private lastOptimalityRatio: number | null = null;

  // 04 P2-11（erasableSyntaxOnly）：参数属性改为显式字段 + 构造器赋值
  private readonly ctx: QuantumEngineContext;

  constructor(ctx: QuantumEngineContext) {
    this.ctx = ctx;
  }

  private buildSolverOptions(): QuantumSolverOptions {
    const q = this.ctx.config.scheduling?.quantum ?? {};
    // exactOptionalPropertyTypes：未配置的旋钮以属性缺省表达，
    // 由求解器缺省解析填充（显式 undefined 不得进入可选属性）
    return {
      ...(q.layers !== undefined ? { layers: q.layers } : {}),
      ...(q.shots !== undefined ? { shots: q.shots } : {}),
      ...(q.select !== undefined ? { select: q.select } : {}),
      ...(q.seed !== undefined ? { seed: q.seed } : {}),
      ...(q.cvarAlpha !== undefined ? { cvarAlpha: q.cvarAlpha } : {}),
      ...(q.angleMode !== undefined ? { angleMode: q.angleMode } : {}),
      ...(q.objectiveModel !== undefined ? { objectiveModel: q.objectiveModel } : {}),
      ...(q.fullspaceObjectivePrecision === undefined
        ? {}
        : { fullspaceObjectivePrecision: q.fullspaceObjectivePrecision }),
      ...(q.maxExactFullspaceCostWork === undefined
        ? {}
        : { maxExactFullspaceCostWork: q.maxExactFullspaceCostWork }),
      ...(q.maxOptimizationEvaluationsPerSolve !== undefined
        ? { maxOptimizationEvaluations: q.maxOptimizationEvaluationsPerSolve }
        : {}),
      ...(q.anneal !== undefined ? { anneal: q.anneal } : {}),
    };
  }

  // ============ 真正的量子调度路径（单任务） ============

  makeTrueQuantumDecision(
    task: Task,
    agents: Agent[],
    algorithm: 'quantum-qaoa' | 'quantum-annealing',
  ): SchedulingDecision {
    // 单候选：平凡坍缩，无需演化
    if (agents.length === 1) {
      return {
        taskId: task.id,
        agentId: agents[0]!.id,
        probability: 1,
        confidence: 1,
        reasoning: 'trivial collapse: single candidate',
        alternatives: [],
      };
    }

    const priorityWeight = PRIORITY_WEIGHT[task.priority] / 4; // 0.25..1
    const problem: AssignmentProblem = {
      taskIds: [task.id],
      agentIds: agents.map((a) => a.id),
      weights: [agents.map((a) => priorityWeight * this.ctx.agentAffinity(a, task))],
      ineligible: [agents.map(() => false)],
      couplings: new Map(),
      penaltyOneHot: 0,
      penaltyCapacity: 0,
    };
    const penalties = defaultPenalties(problem);
    problem.penaltyOneHot = penalties.oneHot;
    problem.penaltyCapacity = penalties.capacity;

    const quantum = this.ctx.config.scheduling?.quantum;
    const exactCentered = quantum?.subspaceObjectivePrecision === 'exact-centered';
    const laplacian = quantum?.subspaceMixerHamiltonian === 'laplacian';
    const swapTopology = quantum?.subspaceMixerTopology === 'move-and-swap';
    // Direct scheduling must obey the same exponential fullspace resource
    // admission as batch chunks. One task has one feasible basis state per
    // candidate, so a constrained subspace retains every candidate rather
    // than truncating the pool or attempting an oversized allocation.
    const fullspaceCap = Math.min(
      quantum?.qubitCap ?? SCHEDULER_QUBIT_CAP,
      quantum?.fullspaceObjectivePrecision === 'exact-primitive-centered'
        ? 16
        : FULLSPACE_QUBIT_LIMIT,
    );
    const requiresResourceSubspace = agents.length > fullspaceCap;
    if (
      requiresResourceSubspace &&
      !exactCentered &&
      !laplacian &&
      !swapTopology &&
      (quantum?.fullspaceObjectivePrecision === 'exact-primitive-centered' ||
        quantum?.objectiveModel === 'hardware-qubo')
    )
      throw new QuantumEngineError('Requested single-task fullspace model exceeds qubit cap');
    const usesSubspace = exactCentered || laplacian || swapTopology || requiresResourceSubspace;
    let solution;
    if (usesSubspace) {
      const model = buildSubspaceModelOwned(problem, {
        objectivePrecision: exactCentered ? 'exact-centered' : 'legacy-binary64',
        mixerHamiltonian: laplacian ? 'laplacian' : 'adjacency',
        mixerTopology: swapTopology ? 'move-and-swap' : 'legacy',
        ...(quantum?.maxRectangularSwapWork === undefined
          ? {}
          : { maxRectangularSwapWork: quantum.maxRectangularSwapWork }),
        dimensionCap: quantum?.subspaceCap ?? SCHEDULER_SUBSPACE_CAP,
        ...(quantum?.maxExactSubspaceCostWork === undefined
          ? {}
          : { maxExactCostWork: quantum.maxExactSubspaceCostWork }),
      });
      if (model === null)
        throw new QuantumEngineError(
          exactCentered
            ? 'Requested exact-centered single-task subspace unavailable'
            : laplacian
              ? 'Requested Laplacian single-task subspace unavailable'
              : 'Resource-admitted constraint single-task subspace unavailable',
        );
      solution =
        algorithm === 'quantum-qaoa' && model.dimension <= SUBSPACE_QAOA_DIMENSION_LIMIT
          ? qaoaSolveSubspaceOwned(model, this.buildSolverOptions())
          : annealSolveSubspaceOwned(model, this.buildSolverOptions());
    } else {
      solution =
        algorithm === 'quantum-qaoa'
          ? qaoaSolve(problem, this.buildSolverOptions())
          : annealSolve(problem, this.buildSolverOptions());
    }

    const agentIndex = solution.assignment[0] ?? -1;
    const degraded = agentIndex < 0 || !isValidAssignment(problem, solution.assignment);
    const chosenIndex = degraded ? 0 : agentIndex;
    const chosen = agents[chosenIndex]!;
    return {
      taskId: task.id,
      agentId: chosen.id,
      probability: degraded ? 0 : solution.probability,
      confidence: degraded ? 0 : Math.min(1, solution.validMass),
      reasoning: degraded
        ? `${solution.engine}: degenerate solve fell back to first candidate ` +
          `(reported metrics zeroed — decision is not a measurement)`
        : `${solution.engine}${exactCentered ? '/exact-centered subspace' : ''}${laplacian ? '/laplacian subspace' : ''}${swapTopology ? '/move-and-swap subspace' : ''}${requiresResourceSubspace && !exactCentered && !laplacian && !swapTopology ? '/constraint subspace' : ''}${!usesSubspace && quantum?.fullspaceObjectivePrecision === 'exact-primitive-centered' ? '/exact primitive fullspace' : ''}: superposition over ${agents.length} agents, ` +
          `evolution (${solution.layers} ${solution.engine === 'qaoa' ? 'layers' : 'steps'}), ` +
          `Born collapse p=${solution.probability.toFixed(3)}`,
      // The selected Born/shot state need not be the most probable candidate.
      // Keep candidate probability ordering, exclude the actual reservation,
      // and never coerce an invalid decoded candidate into the chosen agent.
      alternatives: solution.candidates
        .filter(
          (c) =>
            c.assignment[0] !== chosenIndex &&
            isValidAssignment(problem, c.assignment) &&
            Number.isFinite(c.probability) &&
            c.probability >= 0,
        )
        .slice(0, ALTERNATIVES_COUNT)
        .map((c) => ({ agentId: agents[c.assignment[0]!]!.id, probability: c.probability })),
    };
  }

  /** Committed decision metrics share the reservation's linearization point. */
  recordCommittedSingle(probability: number): void {
    this.quantumSingleDecisions++;
    this.quantumProbabilitySum += probability;
  }

  private recordCommittedBatch(probability: number): void {
    this.quantumBatchAssigned++;
    this.quantumProbabilitySum += probability;
  }

  // ============ 批量联合量子调度（subspace / fullspace / qpu） ============

  /**
   * 批量联合量子调度（量子态调度的完整形态）：
   * 把一批挂起任务与空闲agent的**联合分配问题**编码为哈密顿量——
   * 所有分配组合同时存在于叠加态中，纠缠的agent对以耦合项进入能量，
   * 演化后测量坍缩得到联合分配。这是逐任务贪心无法表达的联合最优。
   *
   * 同步契约（08#34）：子空间退火演化经 Atomics.wait 阻塞式驱动，求解
   * 期间主线程事件循环停摆（HTTP/WS 心跳、GC 冻结）——脚本与简单确定性
   * 场景可用；长驻服务进程（WS/HTTP）请优先使用异步孪生
   * {@link QuantumEngineOrchestrator.scheduleBatchQuantumAsync}（数值逐位一致）。
   *
   * @param taskIds 指定任务（缺省取全部挂起任务，按优先级）
   */
  scheduleBatchQuantum(taskIds?: string[]): QuantumBatchReport {
    const ctx = this.collectBatchContext(taskIds);
    if (ctx.candidates.length === 0 || ctx.idlePool.length === 0 || ctx.slots === 0) {
      return this.emptyBatchReport(ctx.engineKind);
    }
    if (this.ctx.config.scheduling?.quantum?.factorizedQaoa !== undefined)
      return this.runFactorizedQaoaBatch(ctx);

    // 4) 首选：约束子空间精确引擎（多轮）—— 每轮把至多 min(空闲数, 维度
    //    上限允许的任务数) 个任务联合编码进子空间精确求解。任务多于空闲
    //    agent（m > n）时自动分轮，联合窗口保持最大，不再退化到全空间小分块。
    //    可联合调度的批量远超全空间态矢量（例：8任务×10agent = 181万维
    //    子空间，等效全空间 2^80 维）。
    if (ctx.schedulable.length > 0 && ctx.idlePool.length >= (ctx.requiresSubspace ? 1 : 2)) {
      const subspaceReport = this.runSubspaceRounds(
        ctx.schedulable,
        ctx.algorithm,
        ctx.subspaceCap,
        ctx.maxConcurrent,
      );
      if (subspaceReport) return subspaceReport;
    }

    // 5-6) 回退：全空间态矢量分块路径（子空间超维或不定时使用）
    if (ctx.requiresSubspace && ctx.schedulable.length > 0)
      throw new QuantumEngineError(
        'Requested subspace unavailable; legacy fullspace fallback disabled',
      );
    return this.runFullspaceChunks(ctx);
  }

  /**
   * 批量联合量子调度的异步孪生（08#34 调度器侧收口）。
   *
   * 与 {@link QuantumEngineOrchestrator.scheduleBatchQuantum} 完全同一语义、同一
   * dispatch 序列——**数值逐位一致**（同一问题实例、同一种子时两版的
   * QuantumBatchReport 逐字段相同，由回归测试锚定）。唯一区别：子空间
   * 退火演化走 waitAsync 非阻塞驱动（annealSolveSubspaceAsync），求解
   * 期间主线程事件循环全程存活——WS/HTTP 心跳、GC、immediate 队列照常
   * 运转。长驻服务进程应优先使用本入口；同步版保留给脚本/简单确定性场景。
   *
   * 已知不对称（有意为之）：QAOA 分支（qaoaSolveSubspace）没有异步变体，
   * 两版均同步执行——但调度器仅在子空间维度 ≤ SUBSPACE_QAOA_DIMENSION_LIMIT
   * 时选择 QAOA，其变分训练的阻塞时长有界；真正可达分钟级的退火路径
   * （大维度）已全部 async 化。
   *
   * @param taskIds 指定任务（缺省取全部挂起任务，按优先级）
   */
  async scheduleBatchQuantumAsync(taskIds?: string[]): Promise<QuantumBatchReport> {
    const ctx = this.collectBatchContext(taskIds);
    if (ctx.candidates.length === 0 || ctx.idlePool.length === 0 || ctx.slots === 0) {
      return this.emptyBatchReport(ctx.engineKind);
    }
    if (this.ctx.config.scheduling?.quantum?.factorizedQaoa !== undefined)
      return this.runFactorizedQaoaBatch(ctx);

    if (ctx.schedulable.length > 0 && ctx.idlePool.length >= (ctx.requiresSubspace ? 1 : 2)) {
      const subspaceReport = await this.runSubspaceRoundsAsync(
        ctx.schedulable,
        ctx.algorithm,
        ctx.subspaceCap,
        ctx.maxConcurrent,
      );
      if (subspaceReport) return subspaceReport;
    }

    if (ctx.requiresSubspace && ctx.schedulable.length > 0)
      throw new QuantumEngineError(
        'Requested subspace unavailable; legacy fullspace fallback disabled',
      );
    return this.runFullspaceChunks(ctx);
  }

  /**
   * 批量路径的公共收集段（sync/async 孪生单源）：算法裁决、候选任务、
   * 空闲池、并发余量、能力过滤与子空间上限。两孪生从同一状态快照出发，
   * 位级一致性由结构保证（收集段无副作用）。
   */
  private collectBatchContext(taskIds?: string[]): {
    algorithm: 'quantum-qaoa' | 'quantum-annealing';
    engineKind: 'qaoa' | 'annealing';
    candidates: Task[];
    schedulable: Task[];
    idlePool: Agent[];
    slots: number;
    maxConcurrent: number | null;
    subspaceCap: number;
    requiresSubspace: boolean;
  } {
    const algorithm: 'quantum-qaoa' | 'quantum-annealing' =
      this.ctx.config.scheduling?.quantumAlgorithm === 'quantum-annealing'
        ? 'quantum-annealing'
        : 'quantum-qaoa';
    const engineKind = algorithm === 'quantum-qaoa' ? ('qaoa' as const) : ('annealing' as const);

    // 1) 收集可调度任务：显式ID或按优先级桶顺序的全部挂起任务
    let candidates: Task[];
    if (taskIds) {
      candidates = [...new Set(taskIds)]
        .map((id) => this.ctx.getTask(id))
        .filter(
          (t): t is Task =>
            !!t &&
            t.status === 'pending' &&
            validTaskSolverFields(t) &&
            this.ctx.dependenciesMet(t),
        );
    } else {
      candidates = this.ctx.collectPendingCandidates();
    }

    // 2) 空闲agent池与并发余量
    const idlePool = this.ctx.getAgents().filter((a) => a.state === 'idle');
    const maxConcurrent = this.ctx.config.scheduling?.maxConcurrentTasks;
    const slots =
      maxConcurrent != null ? Math.max(0, maxConcurrent - this.ctx.activeAssignments()) : Infinity;

    // 3) 能力过滤：无可匹配agent的任务出局
    const schedulable = candidates.filter((task) =>
      idlePool.some((agent) => this.ctx.checkCapabilityMatch(agent, task)),
    );

    const precision: unknown =
      this.ctx.config.scheduling?.quantum?.subspaceObjectivePrecision ?? 'legacy-binary64';
    if (precision !== 'legacy-binary64' && precision !== 'exact-centered')
      throw new QuantumEngineError('Invalid scheduler subspace objective precision');
    const exactCentered = precision === 'exact-centered';
    const cap = this.ctx.config.scheduling?.quantum?.subspaceCap ?? SCHEDULER_SUBSPACE_CAP;
    const subspaceCap = exactCentered ? Math.min(cap, 65536) : cap;
    return {
      algorithm,
      engineKind,
      candidates,
      schedulable,
      idlePool,
      slots,
      maxConcurrent: maxConcurrent ?? null,
      subspaceCap,
      requiresSubspace:
        exactCentered ||
        this.ctx.config.scheduling?.quantum?.subspaceMixerHamiltonian === 'laplacian' ||
        this.ctx.config.scheduling?.quantum?.subspaceMixerTopology === 'move-and-swap',
    };
  }

  /** Explicit one-round mean-QAOA product simulation. No truncated agent
   * universe, no cross-component cut, and no silent legacy fallback if the
   * requested exact factor or shared resource budget cannot be proved. */
  private runFactorizedQaoaBatch(ctx: {
    schedulable: Task[];
    idlePool: Agent[];
    slots: number;
    algorithm: 'quantum-qaoa' | 'quantum-annealing';
  }): QuantumBatchReport {
    const q = this.ctx.config.scheduling?.quantum,
      config = q?.factorizedQaoa;
    if (config === undefined || ctx.algorithm !== 'quantum-qaoa')
      throw new QuantumEngineError('Factorized mean QAOA configuration required');
    if (ctx.schedulable.length === 0) return this.emptyBatchReport('qaoa');
    const pool = ctx.idlePool;
    if (pool.length > (config.maxAgents ?? 128))
      throw new QuantumEngineError(
        'Factorized QAOA complete live agent universe exceeds resource cap',
      );
    const round = selectPriorityFeasibleBatch(
      ctx.schedulable,
      pool,
      Math.min(ctx.slots, config.maxTasks ?? 64),
      (t, a) => this.ctx.checkCapabilityMatch(a, t),
    ).selected;
    if (round.length === 0) return this.emptyBatchReport('qaoa');
    const built = this.buildBatchProblem(round, pool),
      options = resolveCommonSolverOptions(this.buildSolverOptions(), 'shots-best');
    if (
      (config.cvar === undefined && options.cvarAlpha !== 1) ||
      (config.cvar !== undefined && options.cvarAlpha >= 1) ||
      options.angleMode !== 'layer' ||
      options.select !== 'shots-best'
    )
      throw new QuantumEngineError(
        'Factorized QAOA requires shared mean or bounded global CVaR objective and actual joint shots',
      );
    const evalLimit = Math.min(
      config.maxEvaluations ?? 128,
      q?.maxOptimizationEvaluationsPerSolve ?? Infinity,
    );
    const factorCap = Math.min(
      config.maxFactorDimension ?? 65536,
      q?.subspaceCap ?? SCHEDULER_SUBSPACE_CAP,
    );
    const result = evaluateFactorizedQaoaReference({
      problem: built.problem,
      gammas: Array.from(
        { length: options.layers },
        (_, i) => ((i + 1) / options.layers) * Math.PI * 0.5,
      ),
      betas: Array.from(
        { length: options.layers },
        (_, i) => (1 - (i + 1) / (options.layers + 1)) * Math.PI * 0.25,
      ),
      mixer: q?.subspaceMixerHamiltonian ?? 'adjacency',
      mixerTopology: q?.subspaceMixerTopology ?? 'legacy',
      ...(q?.maxRectangularSwapWork === undefined
        ? {}
        : { maxRectangularSwapWork: q.maxRectangularSwapWork }),
      ...(q?.maxExactSubspaceCostWork === undefined
        ? {}
        : { maxExactFactorCostWork: q.maxExactSubspaceCostWork }),
      shots: options.shots,
      seed: options.seed,
      maxFactorDimension: factorCap,
      maxTotalFactorStates: config.maxTotalFactorStates ?? 65536,
      maxFiberEntries: config.maxFiberEntries ?? 2_000_000,
      maxProofNodes: config.maxProofNodes ?? 100000,
      maxProofWork: config.maxProofWork ?? 2000000,
      maxWork: config.maxWork ?? 2000000,
      optimization: { maxEvaluations: evalLimit, restarts: options.restarts },
      ...(config.targetProbability === undefined
        ? {}
        : {
            targetProbability: {
              welfareThreshold: config.targetProbability.welfareThreshold,
              ...(config.targetProbability.maxIdealMissProbability === undefined
                ? {}
                : {
                    maxIdealMissProbability: config.targetProbability.maxIdealMissProbability,
                  }),
              maxBins: config.targetProbability.maxBins ?? 4096,
              maxRationalBits: config.targetProbability.maxRationalBits ?? 16384,
              maxConvolutionWorkPerEvaluation:
                config.targetProbability.maxConvolutionWorkPerEvaluation ?? 100000,
            },
          }),
      ...(config.cvar === undefined
        ? {}
        : {
            cvar: {
              alpha: options.cvarAlpha,
              maxBins: config.cvar.maxBins ?? 4096,
              maxRationalBits: config.cvar.maxRationalBits ?? 16384,
              maxConvolutionWorkPerEvaluation:
                config.cvar.maxConvolutionWorkPerEvaluation ?? 100000,
            },
          }),
    });
    if (config.targetProbability !== undefined && result.targetEvidence === undefined)
      throw new QuantumEngineError('Missing global target probability evidence');
    if (
      config.targetProbability?.maxIdealMissProbability !== undefined &&
      result.targetEvidence?.idealMissCertificate?.status !== 'certified-within-tolerance'
    )
      throw new QuantumEngineError('Factorized ideal target miss tolerance not certified');
    if (
      config.targetProbability?.requireSelectedTarget === true &&
      result.targetEvidence?.observedTargetHits === 0
    )
      throw new QuantumEngineError(
        'Factorized target not observed within the actual joint-shot budget',
      );
    const optimization = result.optimizationEvidence,
      optimal = result.proof.optimumUnits;
    if (optimization === undefined || optimal === null || result.proof.modelDigest === null)
      throw new QuantumEngineError('Incomplete factorized QAOA verification evidence');
    const selected = BigInt(result.selectedWelfareUnits),
      welfare = roundExactBinary64Units(selected, 1n);
    if (
      welfare === null ||
      exactPartialAssignmentWelfare(built.problem, result.selectedAssignment) !== selected ||
      selected > BigInt(optimal)
    )
      throw new QuantumEngineError('Factorized QAOA result contradicts hard objective evidence');
    const probability = Math.min(1, Math.exp(result.analyticSelectedLogProbability));
    const mass = result.factors.reduce((v, f) => v * f.observedNormSquared, 1);
    if (!Number.isFinite(mass) || mass <= 0 || !Number.isFinite(probability))
      throw new QuantumEngineError('Invalid factorized QAOA observed probability mass');
    const report: QuantumBatchReport = {
      engine: 'qaoa',
      representation: 'factorized-subspace',
      chunks: 1,
      assigned: 0,
      assignments: [],
      validMass: mass,
      meanProbability: probability,
      entanglementCouplings: built.couplingCount,
      factorizedSubspace: {
        buildEvidence: result.buildEvidence,
        globalFeasibleDimension: result.globalFeasibleDimension,
        sumFactorDimensions: result.sumFactorDimensions,
        componentCount: result.proof.componentCount,
        nominalFullspaceQubits: built.nqubits,
        allCandidateAgentsRetained: true,
        admittedTaskCount: round.length,
        eligibleTaskCount: ctx.schedulable.length,
        globalMixer: result.globalMoveOrSwap,
        analyticSelectedLogProbability: result.analyticSelectedLogProbability,
        normalizedMeanEnergy: result.normalizedMeanEnergy,
        objectiveKind: result.objectiveKind,
        ...(result.targetEvidence === undefined ? {} : { targetEvidence: result.targetEvidence }),
        normalizedObjectiveEnergy: result.normalizedObjectiveEnergy,
        ...(result.cvarEvidence === undefined
          ? {}
          : {
              cvarAlpha: options.cvarAlpha,
              lowerTailCvar: result.cvarEvidence.lowerTailCvar,
              ...(result.cvarConvolutionWork === undefined
                ? {}
                : { cvarConvolutionWork: result.cvarConvolutionWork }),
            }),
        evaluationLimit: optimization.effectiveEvaluationLimit,
        evaluations: optimization.evaluations,
        work: result.work,
      },
      solutions: [
        {
          taskIds: [...built.problem.taskIds],
          welfare,
          probability,
          validMass: mass,
          observedStateNormSquared: mass,
          shotReadoutEvidence: {
            totalReads: result.observedJointReads,
            selectedOccurrences: result.observedSelectedOccurrences,
            observedFrequency: result.observedSelectedFrequency,
          },
          layers: options.layers,
          evaluations: optimization.evaluations,
          solverObjectiveEvidence: {
            referenceStatus: 'exact-factorized',
            selectedUnits: result.selectedWelfareUnits,
            referenceOptimumUnits: optimal,
            exactGapUnits: result.exactGapUnits,
            exponent2: -1074,
            factorization: result.proof,
          },
          ...(q?.subspaceMixerHamiltonian === 'laplacian'
            ? { subspaceMixerHamiltonian: 'laplacian' as const }
            : {}),
          ...(q?.subspaceMixerTopology === 'move-and-swap'
            ? { subspaceMixerTopology: 'move-and-swap' as const }
            : {}),
        },
      ],
    };
    this.applyJointSolution(
      round,
      pool,
      result.selectedAssignment,
      built.problem,
      built.agentRevisions,
      built.taskFingerprints,
      {
        maxAssign: ctx.slots,
        probability,
        confidence: Math.min(1, mass),
        reasoning: () =>
          'factorized-subspace QAOA: ' +
          result.proof.componentCount +
          ' exact additive factors; ' +
          result.globalFeasibleDimension +
          ' feasible joint basis states represented by ' +
          result.sumFactorDimensions +
          ' total factor amplitudes; actual joint shots=' +
          result.observedJointReads,
      },
      report,
    );
    this.assignExactLocalOptimality(report);
    this.finalizeBatchReport(report);
    return report;
  }

  /** 早退空报告（无可调度任务/空闲池空/并发余量为零；不计入运行统计） */
  private emptyBatchReport(engineKind: 'qaoa' | 'annealing'): QuantumBatchReport {
    return {
      engine: engineKind,
      representation: 'fullspace',
      chunks: 0,
      assigned: 0,
      assignments: [],
      validMass: 0,
      meanProbability: 0,
      entanglementCouplings: 0,
      solutions: [],
    };
  }

  /**
   * 全空间态矢量分块回退路径（sync/async 批量调度共用）：分块受 qubitCap
   * 钳制到 FULLSPACE_QUBIT_LIMIT（态矢量内存上限），单块求解时长有界，
   * 因此在异步孪生中也保持同步执行（阻塞可控，无需 async 化）。
   *    任务数×agent数 ≤ qubitCap（超限配置应在配置期报错，而不是让引擎
   *    在调度中段抛出）
   */
  private runFullspaceChunks(ctx: {
    algorithm: 'quantum-qaoa' | 'quantum-annealing';
    engineKind: 'qaoa' | 'annealing';
    candidates: Task[];
    schedulable: Task[];
    idlePool: Agent[];
    slots: number;
    maxConcurrent: number | null;
  }): QuantumBatchReport {
    const { schedulable, idlePool, slots, maxConcurrent, candidates, engineKind } = ctx;
    const qubitCap = Math.min(
      this.ctx.config.scheduling?.quantum?.qubitCap ?? SCHEDULER_QUBIT_CAP,
      this.ctx.config.scheduling?.quantum?.fullspaceObjectivePrecision ===
        'exact-primitive-centered'
        ? 16
        : FULLSPACE_QUBIT_LIMIT,
    );
    // Freeze candidate identities; each actual round admits an injectively
    // matchable priority subset against the live pool and its current qubit cap.
    const candidateIds = schedulable.map((task) => task.id);
    const attempted = new Set<string>();

    // 逐块求解：构建哈密顿量（亲和度+纠缠耦合）→ 演化 → 坍缩
    const report: QuantumBatchReport = {
      engine: engineKind,
      representation: 'fullspace',
      chunks: 0,
      assigned: 0,
      assignments: [],
      validMass: 0,
      meanProbability: 0,
      entanglementCouplings: 0,
      solutions: [],
    };

    const originalAgentIds = new Set(idlePool.map((agent) => agent.id));

    while (attempted.size < candidateIds.length) {
      // R12#1：并发上限以 maxConcurrent 为比较基准——slots 已按入口在役数
      // 预扣（= maxConcurrent − A0），再与含 A0 的 activeAssignments() 比较
      // 是对同批在役任务的二次扣减：A0 ≥ slots（利用率过半）时此处立即
      // break，批量调度静默空转。单任务路径（tryAssign）与 01#4 QPU 修复
      // 的规范公式均为实时余量 maxConcurrent − activeAssignments()。
      if (maxConcurrent != null && this.ctx.activeAssignments() >= maxConcurrent) break;
      // Each solved chunk must encode the live available pool, not the
      // initial array containing agents consumed by earlier chunks.
      const pool = this.ctx
        .getAgents()
        .filter((agent) => originalAgentIds.has(agent.id) && agent.state === 'idle');
      if (pool.length === 0) break;
      const cap = Math.min(
        Math.floor(qubitCap / pool.length),
        slots - report.assigned,
        maxConcurrent === null ? Infinity : maxConcurrent - this.ctx.activeAssignments(),
      );
      if (cap <= 0) {
        if (pool.length > qubitCap)
          logWarn(
            'QuantumScheduler',
            `Skipping batch: ${pool.length} idle agents exceeds qubitCap=${qubitCap}`,
          );
        break;
      }
      const available = candidateIds
        .filter((id) => !attempted.has(id))
        .map((id) => this.ctx.getTask(id))
        .filter(
          (task): task is Task =>
            task?.status === 'pending' &&
            validTaskSolverFields(task) &&
            this.ctx.dependenciesMet(task),
        );
      const chunk = selectPriorityFeasibleBatch(available, pool, cap, (t, a) =>
        this.ctx.checkCapabilityMatch(a, t),
      ).selected;
      if (chunk.length === 0) break;
      for (const task of chunk) attempted.add(task.id);
      report.chunks++;
      const batchAssignBudget = slots;

      const { problem, couplingCount, agentRevisions, taskFingerprints } = this.buildBatchProblem(
        chunk,
        pool,
      );
      report.entanglementCouplings += couplingCount;

      const solverOptions = this.buildSolverOptions();
      const solution =
        ctx.algorithm === 'quantum-qaoa'
          ? qaoaSolve(problem, solverOptions)
          : annealSolve(problem, solverOptions);

      const exactPrimitive = solution.exactPrimitiveObjectiveEvidence;
      let localEvidence: NonNullable<
        QuantumBatchReport['solutions'][number]['solverObjectiveEvidence']
      >;
      if (exactPrimitive?.selectedEnergyUnits != null) {
        const selected = -BigInt(exactPrimitive.selectedEnergyUnits),
          best = exactPrimitive.bestHardFeasibleEnergyUnits;
        if (
          best === null ||
          exactPrimitive.hardFeasibleStates < 1 ||
          !isValidAssignment(problem, solution.assignment) ||
          exactPartialAssignmentWelfare(problem, solution.assignment) !== selected ||
          selected > -BigInt(best)
        )
          throw new QuantumEngineError(
            'Exact primitive solver evidence contradicts hard assignment',
          );
        localEvidence = {
          referenceStatus: 'exact-primitive-centered',
          selectedUnits: selected.toString(),
          referenceOptimumUnits: (-BigInt(best)).toString(),
          exactGapUnits: (-BigInt(best) - selected).toString(),
          exponent2: -1074,
        };
      } else localEvidence = this.localRoundObjective(problem, solution.assignment, 'unavailable');
      report.solutions.push({
        taskIds: [...problem.taskIds],
        objectiveModel: solution.objectiveModel,
        ...(exactPrimitive === undefined
          ? {}
          : { exactPrimitiveObjectiveEvidence: exactPrimitive }),
        solverObjectiveEvidence: localEvidence,
        welfare: solution.welfare,
        probability: solution.probability,
        validMass: solution.validMass,
        ...(solution.observedStateNormSquared === undefined
          ? {}
          : { observedStateNormSquared: solution.observedStateNormSquared }),
        layers: solution.layers,
        evaluations: solution.evaluations,
        ...(solution.optimizationBudget ? { optimizationBudget: solution.optimizationBudget } : {}),
        ...(solution.annealTrotterEvidence === undefined
          ? {}
          : { annealTrotterEvidence: solution.annealTrotterEvidence }),
      });
      report.validMass += solution.validMass;

      // 应用坍缩结果：仍受并发上限约束（R12#1：累计配额见 batchAssignBudget）
      this.applyJointSolution(
        chunk,
        pool,
        solution.assignment,
        problem,
        agentRevisions,
        taskFingerprints,
        {
          maxAssign: batchAssignBudget,
          probability: solution.probability,
          confidence: solution.validMass,
          reasoning: () =>
            `batch ${solution.engine}: joint superposition of ${chunk.length} tasks × ` +
            `${pool.length} agents${couplingCount > 0 ? `, ${couplingCount} entanglement couplings` : ''}, ` +
            `Born collapse p=${solution.probability.toFixed(3)}`,
        },
        report,
      );
    }

    if (report.solutions.length > 0) {
      report.validMass /= report.solutions.length;
      report.meanProbability =
        report.solutions.reduce((s, x) => s + x.probability, 0) / report.solutions.length;
    }
    this.assignExactLocalOptimality(report);
    this.finalizeBatchReport(report);

    logInfo(
      'QuantumScheduler',
      `Quantum batch (${ctx.algorithm}/fullspace): ${report.assigned}/${candidates.length} tasks assigned ` +
        `in ${report.chunks} chunk(s), meanBornP=${report.meanProbability.toFixed(3)}` +
        (report.optimality
          ? `, solver-local optimality=${(report.optimality.ratio * 100).toFixed(1)}%`
          : ''),
    );
    return report;
  }

  /**
   * 应用联合坍缩解的公共骨架：逐任务校验（并发余量/pending/资格/空闲）
   * → 构建决策 → 应用 → 记入报告。资格校验对子空间/QPU 路径是冗余的
   * 防御（其解构造上已合法），保留统一校验以挡住求解器实现缺陷。
   */
  private applyJointSolution(
    chunk: Task[],
    pool: Agent[],
    assignment: readonly number[],
    problem: AssignmentProblem,
    agentRevisions: ReadonlyArray<symbol | undefined>,
    taskFingerprints: ReadonlyArray<string | undefined>,
    opts: {
      maxAssign: number;
      probability: number;
      confidence: number;
      reasoning: () => string;
    },
    report: QuantumBatchReport,
  ): void {
    const realized = new Array<number>(chunk.length).fill(-1);
    const appliedAgentIds = new Set<string>();
    const solverWitnessValid = isValidAssignment(problem, [...assignment]);
    const maxConcurrent = this.ctx.config.scheduling?.maxConcurrentTasks;
    for (let t = 0; t < chunk.length; t++) {
      if (
        report.assigned >= opts.maxAssign ||
        (maxConcurrent != null && this.ctx.activeAssignments() >= maxConcurrent)
      )
        break;
      const frozenTaskId = problem.taskIds[t];
      if (frozenTaskId === undefined) continue;
      const task = this.ctx.getTask(frozenTaskId);
      if (
        task?.status !== 'pending' ||
        taskFingerprints[t] === undefined ||
        taskSolverFingerprint(task) !== taskFingerprints[t] ||
        !this.ctx.dependenciesMet(task)
      )
        continue;
      const agentIndex = assignment[t];
      if (
        agentIndex == null ||
        !Number.isSafeInteger(agentIndex) ||
        agentIndex < 0 ||
        agentIndex >= pool.length
      )
        continue;
      if (problem.ineligible[t]?.[agentIndex]) continue;
      const frozenAgentId = problem.agentIds[agentIndex];
      const agent = frozenAgentId === undefined ? undefined : this.ctx.getAgent(frozenAgentId);
      if (
        agent?.state !== 'idle' ||
        !this.ctx.isAgentAvailable(agent.id) ||
        agentRevisions[agentIndex] === undefined ||
        agentRevisions[agentIndex] !== this.ctx.getAgentRevision(agent.id) ||
        appliedAgentIds.has(agent.id) ||
        !this.ctx.checkCapabilityMatch(agent, task)
      )
        continue;

      const applied = this.ctx.applyAssignmentDecision(
        task,
        {
          taskId: task.id,
          agentId: agent.id,
          probability: opts.probability,
          confidence: opts.confidence,
          reasoning: opts.reasoning(),
          alternatives: [],
        },
        () => {
          this.recordCommittedBatch(opts.probability);
        },
      );
      if (applied === null) continue;
      realized[t] = agentIndex;
      appliedAgentIds.add(agent.id);
      report.assigned++;
      report.assignments.push({
        taskId: task.id,
        taskName: task.name,
        agentId: agent.id,
        probability: opts.probability,
      });
    }
    const solution = report.solutions.at(-1);
    if (!solution) throw new Error('Applied round has no solver record');
    const appliedTasks = realized.filter((a) => a >= 0).length;
    solution.application = {
      solverWitnessValid,
      plannedTasks: chunk.length,
      appliedTasks,
      fullyApplied: solverWitnessValid && appliedTasks === chunk.length,
      appliedWelfareOnSolvedModel: welfareOf(problem, realized),
      exactAppliedWelfareUnits: exactPartialAssignmentWelfare(problem, realized).toString(),
      exactAppliedWelfareExponent2: -1074,
    };
  }

  private localRoundObjective(
    problem: AssignmentProblem,
    assignment: readonly number[],
    fallback: 'floating-subspace' | 'unavailable',
    knownSubspaceDimension?: number,
  ): NonNullable<QuantumBatchReport['solutions'][number]['solverObjectiveEvidence']> {
    if (!isValidAssignment(problem, [...assignment]))
      return {
        referenceStatus: 'invalid-witness',
        selectedUnits: null,
        referenceOptimumUnits: null,
        exactGapUnits: null,
        exponent2: -1074,
      };
    const chosen = exactPartialAssignmentWelfare(problem, assignment);
    if (problem.taskIds.length * problem.agentIds.length <= BRUTE_FORCE_QUBIT_LIMIT) {
      const optimum = exactQpuWelfareModel(problem).smallOptimum();
      if (optimum === null || chosen > optimum)
        throw new Error('Selected local assignment contradicts exact small reference');
      return {
        referenceStatus: 'exact-small',
        selectedUnits: chosen.toString(),
        referenceOptimumUnits: optimum.toString(),
        exactGapUnits: (optimum - chosen).toString(),
        exponent2: -1074,
      };
    }
    // An additive factor proof can certify a large sparse round without
    // visiting its Cartesian product of feasible assignments. Capacity
    // edges and every potentially active interaction are retained.
    const maxNodes = 50000,
      maxWork = 500000;
    const factorization =
      problem.taskIds.length > 1
        ? solveFactorizedHardAssignment(problem, { maxNodes, maxWork })
        : null;
    if (factorization?.status === 'infeasible')
      throw new QuantumEngineError(
        'Factorized local reference contradicts feasible solver witness',
      );
    if (factorization?.status === 'exact-factorized') {
      if (factorization.optimumUnits === null || chosen > BigInt(factorization.optimumUnits))
        throw new QuantumEngineError(
          'Selected local assignment contradicts exact factorized reference',
        );
      return {
        referenceStatus: 'exact-factorized',
        selectedUnits: chosen.toString(),
        referenceOptimumUnits: factorization.optimumUnits,
        exactGapUnits: (BigInt(factorization.optimumUnits) - chosen).toString(),
        exponent2: -1074,
        factorization,
      };
    }
    // Fullspace chunks and small known subspaces still admit a shared-budget
    // independent census if the factor proof is not applicable or incomplete.
    const remainingNodes = maxNodes - (factorization?.nodesVisited ?? 0),
      remainingWork = maxWork - (factorization?.work ?? 0);
    if (
      remainingNodes > 0 &&
      remainingWork > 0 &&
      (fallback === 'unavailable' ||
        (knownSubspaceDimension !== undefined && knownSubspaceDimension <= 16384))
    ) {
      const proof = exactQpuWelfareModel(problem).boundedOptimum({
        maxNodes: remainingNodes,
        maxWork: remainingWork,
      });
      const optimum = proof.optimumUnits;
      if (proof.complete && (optimum === null || chosen > optimum))
        throw new QuantumEngineError(
          'Selected local assignment contradicts exact enumerated reference',
        );
      return {
        referenceStatus: optimum === null ? fallback : 'exact-enumerated',
        selectedUnits: chosen.toString(),
        referenceOptimumUnits: optimum?.toString() ?? null,
        exactGapUnits: optimum === null ? null : (optimum - chosen).toString(),
        exponent2: -1074,
        ...(factorization === null ? {} : { factorization }),
        enumeration: {
          complete: proof.complete,
          feasibleAssignments: proof.feasibleAssignments,
          nodesVisited: proof.nodesVisited,
          work: proof.work,
        },
      };
    }
    return {
      referenceStatus: fallback,
      ...(factorization === null ? {} : { factorization }),
      selectedUnits: chosen.toString(),
      referenceOptimumUnits: null,
      exactGapUnits: null,
      exponent2: -1074,
    };
  }
  private assignExactLocalOptimality(report: QuantumBatchReport): boolean {
    const refs = report.solutions.map((s) => s.solverObjectiveEvidence);
    if (
      refs.length === 0 ||
      !refs.every(
        (x) =>
          x?.referenceStatus === 'exact-small' ||
          x?.referenceStatus === 'exact-enumerated' ||
          x?.referenceStatus === 'exact-factorized' ||
          x?.referenceStatus === 'exact-centered' ||
          x?.referenceStatus === 'exact-primitive-centered',
      )
    )
      return false;
    const selected = refs.reduce((a, x) => a + BigInt(x!.selectedUnits!), 0n),
      optimal = refs.reduce((a, x) => a + BigInt(x!.referenceOptimumUnits!), 0n);
    const achievedDisplay = roundExactBinary64Units(selected, 1n),
      optimalDisplay = roundExactBinary64Units(optimal, 1n),
      ratio = exactQpuRatio(selected, optimal);
    if (achievedDisplay !== null && optimalDisplay !== null && ratio !== null)
      report.optimality = { achieved: achievedDisplay, optimal: optimalDisplay, ratio };
    return true;
  }

  /** 批量路径的公共收尾：运行计数与最优率快照 */
  private finalizeBatchReport(report: QuantumBatchReport): void {
    this.quantumBatchRuns++;
    const records = report.solutions.map((solution) => solution.application);
    if (records.length > 0 && records.every((record) => record !== undefined)) {
      const application = records;
      report.optimalityEvidence = {
        scope: 'solved-round-local-objectives',
        solvedRounds: application.length,
        solvedTaskSlots: application.reduce((n, r) => n + r.plannedTasks, 0),
        appliedAssignments: application.reduce((n, r) => n + r.appliedTasks, 0),
        fullyAppliedRounds: application.filter((r) => r.fullyApplied).length,
        appliedWelfareOnSolvedModels: application.reduce(
          (w, r) => w + r.appliedWelfareOnSolvedModel,
          0,
        ),
        exactAppliedWelfareUnits: application
          .reduce((w, r) => w + BigInt(r.exactAppliedWelfareUnits), 0n)
          .toString(),
        exactAppliedWelfareExponent2: -1074,
        solverLocalReferenceAvailable: report.optimality !== undefined,
        exactLocalSolverReferenceComplete: report.solutions.every(
          (s) =>
            s.solverObjectiveEvidence?.referenceStatus === 'exact-small' ||
            s.solverObjectiveEvidence?.referenceStatus === 'exact-enumerated' ||
            s.solverObjectiveEvidence?.referenceStatus === 'exact-factorized' ||
            s.solverObjectiveEvidence?.referenceStatus === 'exact-centered' ||
            s.solverObjectiveEvidence?.referenceStatus === 'exact-primitive-centered',
        ),
        batchGlobalOptimalityProven: false,
      };
    }
    if (report.optimality) {
      this.lastOptimalityRatio = report.optimality.ratio;
    }
  }

  /**
   * 子空间多轮求解（同步驱动）：每轮取至多 P(空闲数, k) ≤ subspaceCap 的
   * 最大 k 个挂起任务，与当前空闲池联合编码进约束子空间精确求解，应用
   * 坍缩结果后进入下一轮（前轮占用的agent自动出池）。任何一轮都不可行
   * 时返回 null 交由调用方回退全空间路径。
   *
   * 轮循环的三个阶段（准备/记录/收尾）与异步孪生 {@link runSubspaceRoundsAsync}
   * 单源共享——两驱动仅在「求解调用」一处分叉（同步阻塞 vs await 异步
   * 演化），位级一致性由结构保证。
   */
  private runSubspaceRounds(
    tasks: Task[],
    algorithm: 'quantum-qaoa' | 'quantum-annealing',
    subspaceCap: number,
    maxConcurrent: number | null,
  ): QuantumBatchReport | null {
    const report = this.initSubspaceReport(algorithm);
    const acc = { achieved: 0, optimal: 0, maxDim: 0, maxQubits: 0 };
    let pending = tasks.filter((t) => t.status === 'pending');
    let anyRound = false;

    while (pending.length > 0) {
      const round = this.prepareSubspaceRound(pending, algorithm, subspaceCap, maxConcurrent);
      if (!round) break;
      const solution = round.useQaoa
        ? qaoaSolveSubspaceOwned(round.model, this.buildSolverOptions())
        : annealSolveSubspaceOwned(round.model, this.buildSolverOptions());
      const progressed = this.recordSubspaceRound(report, round, solution, acc, maxConcurrent);
      anyRound = true;
      if (!progressed) break; // 防御：无进展即退出
      pending = pending.filter((t) => t.status === 'pending');
    }

    if (!anyRound) return null;
    return this.finalizeSubspaceReport(report, acc);
  }

  /**
   * 子空间多轮求解的异步孪生（08#34）：轮结构与同步版逐字相同，唯一
   * 区别是退火求解走 annealSolveSubspaceAsync（waitAsync 非阻塞驱动），
   * 演化期间主线程事件循环存活。QAOA 分支保持同步——调度器仅在
   * dimension ≤ SUBSPACE_QAOA_DIMENSION_LIMIT 时选择 QAOA，变分训练的
   * 阻塞时长有界（真正可达分钟级的是大维度退火路径，已 async 化）。
   */
  private async runSubspaceRoundsAsync(
    tasks: Task[],
    algorithm: 'quantum-qaoa' | 'quantum-annealing',
    subspaceCap: number,
    maxConcurrent: number | null,
  ): Promise<QuantumBatchReport | null> {
    const report = this.initSubspaceReport(algorithm);
    const acc = { achieved: 0, optimal: 0, maxDim: 0, maxQubits: 0 };
    let pending = tasks.filter((t) => t.status === 'pending');
    let anyRound = false;

    while (pending.length > 0) {
      const round = this.prepareSubspaceRound(pending, algorithm, subspaceCap, maxConcurrent);
      if (!round) break;
      const solution = round.useQaoa
        ? qaoaSolveSubspaceOwned(round.model, this.buildSolverOptions())
        : await annealSolveSubspaceAsyncOwned(round.model, this.buildSolverOptions());
      const progressed = this.recordSubspaceRound(report, round, solution, acc, maxConcurrent);
      anyRound = true;
      if (!progressed) break; // 防御：无进展即退出
      pending = pending.filter((t) => t.status === 'pending');
    }

    if (!anyRound) return null;
    return this.finalizeSubspaceReport(report, acc);
  }

  /** 子空间报告的公共初态（两驱动单源） */
  private initSubspaceReport(algorithm: 'quantum-qaoa' | 'quantum-annealing'): QuantumBatchReport {
    return {
      engine: algorithm === 'quantum-qaoa' ? 'qaoa' : 'annealing',
      representation: 'subspace',
      chunks: 0,
      assigned: 0,
      assignments: [],
      validMass: 0, // observed per-round norm is accumulated and averaged
      meanProbability: 0,
      entanglementCouplings: 0,
      solutions: [],
    };
  }

  /**
   * 子空间单轮的准备段（两驱动单源）：空闲池快照、可行性过滤、维度上限
   * 允许的最大联合任务数 k、哈密顿量构建与子空间模型构建。
   * 返回 null 表示本轮不可行（调用方循环退出）。
   */
  private prepareSubspaceRound(
    pending: Task[],
    algorithm: 'quantum-qaoa' | 'quantum-annealing',
    subspaceCap: number,
    maxConcurrent: number | null,
  ): {
    round: Task[];
    pool: Agent[];
    built: {
      problem: AssignmentProblem;
      couplingCount: number;
      nqubits: number;
      agentRevisions: ReadonlyArray<symbol | undefined>;
      taskFingerprints: ReadonlyArray<string | undefined>;
    };
    model: SubspaceModel;
    admissionEvidence: NonNullable<
      QuantumBatchReport['solutions'][number]['subspaceAdmissionEvidence']
    >;
    useQaoa: boolean;
  } | null {
    // R12#1：与全空间分块同修——slots 已按入口在役数预扣，此处与含 A0 的
    // activeAssignments() 比较是二次扣减。规范公式：实时余量
    // maxConcurrent − activeAssignments()（tryAssign 与 01#4 同款）。
    if (maxConcurrent != null && this.ctx.activeAssignments() >= maxConcurrent) return null;
    const pool = this.ctx.getAgents().filter((a) => a.state === 'idle');
    if (pool.length < 1) return null;

    // 本轮可行任务：当前空闲池中至少一个能力匹配的agent
    const feasible = pending.filter(
      (t) =>
        t.status === 'pending' &&
        validTaskSolverFields(t) &&
        this.ctx.dependenciesMet(t) &&
        pool.some((a) => this.ctx.checkCapabilityMatch(a, t)),
    );
    if (feasible.length === 0) return null;

    // Rank the priority-feasible task prefix against the complete live
    // eligibility graph. The unrestricted injection bound can be vastly
    // pessimistic for specialized agents; a product of row degrees is also
    // a sound bound on the actual feasible-basis cardinality.
    const remainingSlots =
      maxConcurrent != null ? Math.max(0, maxConcurrent - this.ctx.activeAssignments()) : Infinity;
    const q = this.ctx.config.scheduling?.quantum;
    const admission = selectResourceAwareSubspaceRound(
      feasible,
      pool,
      subspaceCap,
      remainingSlots,
      (t, a) => this.ctx.checkCapabilityMatch(a, t),
      {
        rectangularSwaps: q?.subspaceMixerTopology === 'move-and-swap',
        ...(q?.maxRectangularSwapWork === undefined
          ? {}
          : { maxRectangularSwapWork: q.maxRectangularSwapWork }),
      },
    );
    const round = admission.selected,
      basisCap = admission.dimensionUpperBound;
    if (round.length === 0 || basisCap === null) return null;

    const built = this.buildBatchProblem(round, pool);
    const precision = this.ctx.config.scheduling?.quantum?.subspaceObjectivePrecision;
    const work = this.ctx.config.scheduling?.quantum?.maxExactSubspaceCostWork;
    const mixer = this.ctx.config.scheduling?.quantum?.subspaceMixerHamiltonian;
    const model = buildSubspaceModelOwned(built.problem, {
      dimensionCap: basisCap,
      ...(mixer === undefined ? {} : { mixerHamiltonian: mixer }),
      ...(q?.subspaceMixerTopology === undefined ? {} : { mixerTopology: q.subspaceMixerTopology }),
      ...(q?.maxRectangularSwapWork === undefined
        ? {}
        : { maxRectangularSwapWork: q.maxRectangularSwapWork }),
      ...(precision === undefined ? {} : { objectivePrecision: precision }),
      ...(work === undefined ? {} : { maxExactCostWork: work }),
    });

    if (!model || model.dimension === 0) {
      if (admission.exactCardinalityCertified)
        throw new QuantumEngineError(
          'Subspace construction contradicts completed eligibility cardinality proof',
        );
      return null;
    }
    if (
      model.dimension > basisCap ||
      (admission.exactCardinalityCertified && model.dimension !== basisCap)
    )
      throw new QuantumEngineError(
        'Subspace basis exceeds its admitted eligibility cardinality bound',
      );

    // QAOA 变分训练成本随维度线性放大，大子空间自动改用退火（一次演化）
    const useQaoa =
      algorithm === 'quantum-qaoa' && model.dimension <= SUBSPACE_QAOA_DIMENSION_LIMIT;
    return {
      round,
      pool,
      built,
      model,
      useQaoa,
      admissionEvidence: {
        basisCapacityUpperBound: basisCap,
        actualDimension: model.dimension,
        exactCardinalityCertifiedBeforeBuild: admission.exactCardinalityCertified,
        permutationUpperBound: admission.permutationBound!,
        eligibilityProductUpperBound: admission.eligibilityProductBound!,
        denseTupleTaskLimit: admission.tupleKeyTaskLimit,
        sparseMixedRadixKeys: admission.usesSparseEligibleKeys,
        cardinalityProofWork: admission.cardinalityProofWork,
      },
    };
  }

  /**
   * 子空间单轮的记录与应用段（两驱动单源）：解入报告、记账、应用联合
   * 坍缩结果。返回本轮是否有分配进展（false = 调用方循环退出）。
   */
  private recordSubspaceRound(
    report: QuantumBatchReport,
    round: {
      round: Task[];
      pool: Agent[];
      built: {
        problem: AssignmentProblem;
        couplingCount: number;
        nqubits: number;
        agentRevisions: ReadonlyArray<symbol | undefined>;
        taskFingerprints: ReadonlyArray<string | undefined>;
      };
      model: SubspaceModel;
      admissionEvidence: NonNullable<
        QuantumBatchReport['solutions'][number]['subspaceAdmissionEvidence']
      >;
    },
    solution: SubspaceSolution,
    acc: { achieved: number; optimal: number; maxDim: number; maxQubits: number },
    maxConcurrent: number | null,
  ): boolean {
    const { round: roundTasks, pool, built, model } = round;
    report.engine = solution.engine;
    report.chunks++;
    report.entanglementCouplings += built.couplingCount;
    acc.achieved += solution.welfare;
    acc.optimal += model.optimalWelfare;
    acc.maxDim = Math.max(acc.maxDim, model.dimension);
    acc.maxQubits = Math.max(acc.maxQubits, roundTasks.length * pool.length);
    const exact = solution.exactObjectiveEvidence;
    let localEvidence: NonNullable<
      QuantumBatchReport['solutions'][number]['solverObjectiveEvidence']
    >;
    if (exact !== undefined) {
      const selected = BigInt(exact.selectedWelfareUnits),
        optimal = BigInt(exact.optimalWelfareUnits);
      if (
        !isValidAssignment(built.problem, solution.assignment) ||
        exactPartialAssignmentWelfare(built.problem, solution.assignment) !== selected ||
        selected > optimal
      )
        throw new QuantumEngineError('Exact-centered solver evidence contradicts hard assignment');
      localEvidence = {
        referenceStatus: 'exact-centered',
        selectedUnits: selected.toString(),
        referenceOptimumUnits: optimal.toString(),
        exactGapUnits: (optimal - selected).toString(),
        exponent2: -1074,
      };
    } else
      localEvidence = this.localRoundObjective(
        built.problem,
        solution.assignment,
        'floating-subspace',
        model.dimension,
      );
    report.solutions.push({
      taskIds: [...built.problem.taskIds],
      solverObjectiveEvidence: localEvidence,
      subspaceAdmissionEvidence: round.admissionEvidence,
      ...(solution.mixerHamiltonian === undefined
        ? {}
        : { subspaceMixerHamiltonian: solution.mixerHamiltonian }),
      ...(solution.mixerTopology === undefined
        ? {}
        : { subspaceMixerTopology: solution.mixerTopology }),
      ...(exact === undefined
        ? {}
        : { exactCenteredPhaseResolutionCollisions: exact.phaseResolutionCollisions }),
      welfare: solution.welfare,
      probability: solution.probability,
      validMass: solution.validMass,
      ...(solution.observedStateNormSquared === undefined
        ? {}
        : { observedStateNormSquared: solution.observedStateNormSquared }),
      ...(solution.shotReadoutEvidence === undefined
        ? {}
        : { shotReadoutEvidence: solution.shotReadoutEvidence }),
      layers: solution.layers,
      evaluations: solution.evaluations,
      ...(solution.optimizationBudget ? { optimizationBudget: solution.optimizationBudget } : {}),
      ...(solution.annealTrotterEvidence === undefined
        ? {}
        : { annealTrotterEvidence: solution.annealTrotterEvidence }),
    });

    // R12#2（01#4 同族的 await 窗口复查）：异步孪生的演化 await
    // （serialAnnealEvolveAsync 的 setImmediate 让出 / waitAsync）期间，
    // 事件路径（completeTask→重调度、并发 scheduleTask）可能已消耗并发位
    // ——此前 maxAssign: Infinity 全量套用会超订 maxConcurrentTasks。
    // 求解后按实时余量封顶；applyJointSolution 的 maxAssign 与**累计**
    // 已派数（report.assigned，本批口径）比较，故配额 = 实时余量 + 本批
    // 已派数。同步驱动无 await 窗口（Δ=0），该值恒等于入口余量上限、
    // 不小于本轮规模（轮切片已按同一实时余量截断）——对同步路径零漂移。
    report.validMass += solution.validMass;
    const assignedBefore = report.assigned;
    const maxAssign =
      maxConcurrent != null
        ? Math.max(0, maxConcurrent - this.ctx.activeAssignments() + report.assigned)
        : Infinity;
    this.applyJointSolution(
      roundTasks,
      pool,
      solution.assignment,
      built.problem,
      built.agentRevisions,
      built.taskFingerprints,
      {
        maxAssign,
        probability: solution.probability,
        confidence: Math.min(1, solution.validMass),
        reasoning: () =>
          `subspace ${solution.engine}: exact evolution over ${model.dimension} eligible assignments` +
          ` (unrestricted P(${pool.length},${roundTasks.length}); nominal ${roundTasks.length * pool.length} qubits full space)` +
          `${built.couplingCount > 0 ? `, ${built.couplingCount} entanglement couplings` : ''}, ` +
          `Born collapse p=${solution.probability.toExponential(2)}`,
      },
      report,
    );
    return report.assigned > assignedBefore;
  }

  /** 子空间报告的公共收尾（两驱动单源）：均值/最优率/子空间信息/统计/日志 */
  private finalizeSubspaceReport(
    report: QuantumBatchReport,
    acc: { achieved: number; optimal: number; maxDim: number; maxQubits: number },
  ): QuantumBatchReport {
    if (report.solutions.length > 0) {
      report.validMass /= report.solutions.length;
      report.meanProbability =
        report.solutions.reduce((s, x) => s + x.probability, 0) / report.solutions.length;
    }
    if (
      !this.assignExactLocalOptimality(report) &&
      report.solutions.every(
        (s) => s.solverObjectiveEvidence?.referenceStatus !== 'invalid-witness',
      ) &&
      Number.isFinite(acc.optimal) &&
      Number.isFinite(acc.achieved) &&
      acc.achieved <= acc.optimal &&
      acc.optimal > 0
    ) {
      report.optimality = {
        achieved: acc.achieved,
        optimal: acc.optimal,
        ratio: acc.achieved / acc.optimal,
      };
    }
    report.subspace = { dimension: acc.maxDim, equivalentQubits: acc.maxQubits };

    this.finalizeBatchReport(report);

    logInfo(
      'QuantumScheduler',
      `Quantum batch (${report.engine}/subspace, ${report.chunks} round(s)): ` +
        `${report.assigned} tasks, maxDim=${acc.maxDim} (equiv ${acc.maxQubits} qubits)` +
        (report.optimality
          ? `, solver-local optimality=${(report.optimality.ratio * 100).toFixed(1)}%`
          : ''),
    );
    return report;
  }

  /**
   * 批量哈密顿量构建（子空间与全空间两条路径共用）：
   * 福利权重 = 优先级 × 亲和度；能力不符 → 不合格；
   * 纠缠agent对 → 二次耦合福利加成（物理意义上的哈密顿量耦合项）。
   */
  private buildBatchProblem(
    chunk: Task[],
    idlePool: Agent[],
  ): {
    problem: AssignmentProblem;
    couplingCount: number;
    nqubits: number;
    agentRevisions: ReadonlyArray<symbol | undefined>;
    taskFingerprints: ReadonlyArray<string | undefined>;
  } {
    const agentRevisions = idlePool.map((a) => this.ctx.getAgentRevision(a.id));
    const taskFingerprints = chunk.map(taskSolverFingerprint);
    const entanglementBonus = this.ctx.config.scheduling?.quantum?.entanglementBonus ?? 0.15;
    const problem: AssignmentProblem = {
      taskIds: chunk.map((t) => t.id),
      agentIds: idlePool.map((a) => a.id),
      weights: [],
      ineligible: [],
      couplings: new Map(),
      penaltyOneHot: 0,
      penaltyCapacity: 0,
    };
    const nqubits = chunk.length * idlePool.length;

    // 福利权重：优先级 × 亲和度；能力不符 → 不合格
    for (const task of chunk) {
      const pw = PRIORITY_WEIGHT[task.priority] / 4;
      problem.weights.push(idlePool.map((agent) => pw * this.ctx.agentAffinity(agent, task)));
      problem.ineligible.push(idlePool.map((agent) => !this.ctx.checkCapabilityMatch(agent, task)));
    }

    // 纠缠耦合：任意两任务落在纠缠agent对上 → 福利加成（哈密顿量的物理耦合项）
    // R13（P3 循环不变量外提）： ineligible[t1][a1] 与纠缠数组引用对 a2
    // 不变——外提为 a2 循环前的守卫与一次引用读取。条件是纯谓词 &&
    // 短路重排不改变任何 (t1,t2,a1,a2) 组合的判定结果；couplings 的
    // 插入序与键值逐项不变（原序 = 通过判定的组合的 (t1,t2,a1,a2)
    // 字典序，被跳过的 a1 本就不产生任何插入）。
    let couplingCount = 0;
    // Iterate only eligible cells in their original ascending index order;
    // specialized-agent problems otherwise spend O(m² n²) scanning cells
    // whose contributions are prohibited before evaluating any coupling.
    const eligibleByTask = problem.ineligible.map((row) => {
      const indices: number[] = [];
      for (let a = 0; a < row.length; a++) if (!row[a]) indices.push(a);
      return indices;
    });
    for (let t1 = 0; t1 < chunk.length; t1++) {
      for (let t2 = t1 + 1; t2 < chunk.length; t2++) {
        const pwMin =
          Math.min(PRIORITY_WEIGHT[chunk[t1]!.priority], PRIORITY_WEIGHT[chunk[t2]!.priority]) / 4;
        for (const a1 of eligibleByTask[t1]!) {
          const entanglementOfA1 = idlePool[a1]!.quantumEntanglement;
          const key1 = t1 * idlePool.length + a1;
          if (entanglementOfA1.length === 0) continue;
          for (const a2 of eligibleByTask[t2]!) {
            if (a1 === a2) continue;
            if (entanglementOfA1.includes(idlePool[a2]!.id)) {
              problem.couplings.set(
                couplingKey(key1, t2 * idlePool.length + a2, nqubits),
                entanglementBonus * pwMin,
              );
              couplingCount++;
            }
          }
        }
      }
    }

    // 全空间路径需要罚项（子空间路径忽略罚项——约束内建于子空间本身）
    const penalties = defaultPenalties(problem);
    problem.penaltyOneHot = penalties.oneHot;
    problem.penaltyCapacity = penalties.capacity;

    return { problem, couplingCount, nqubits, agentRevisions, taskFingerprints };
  }

  /**
   * 在真实量子硬件上执行批量联合调度（异步——云端 QPU 是网络调用）：
   * 联合分配编码为 Ising → 提交 D-Wave Leap（或其它 QuantumBackend）→
   * 采样 → 合法性校验 → 与本地精确最优对照 → 应用分配。
   * 后端缺省自动选择：有 DWAVE_API_TOKEN 凭据时用真 QPU，否则本地精确引擎。
   * 真实硬件噪声由三道闸门兜底（非法样本丢弃 / 能量核对 / 最优率报告）。
   */
  async scheduleBatchQuantumQpu(
    backend?: QuantumBackend,
    options: QpuSolveOptions = {},
  ): Promise<QuantumBatchReport> {
    const engine = backend ?? getBackend();
    const requestedBackendName = engine.name;

    // 收集可调度任务（与 scheduleBatchQuantum 相同语义：优先级桶顺序）
    const candidates = this.ctx.collectPendingCandidates();
    const idlePool = this.ctx.getAgents().filter((a) => a.state === 'idle');
    const maxConcurrent = this.ctx.config.scheduling?.maxConcurrentTasks;
    const slots =
      maxConcurrent != null ? Math.max(0, maxConcurrent - this.ctx.activeAssignments()) : Infinity;

    if (candidates.length === 0 || idlePool.length === 0 || slots === 0) {
      return {
        engine: 'qpu',
        representation: 'qpu',
        chunks: 0,
        assigned: 0,
        assignments: [],
        validMass: 0,
        meanProbability: 0,
        entanglementCouplings: 0,
        solutions: [],
      };
    }

    const feasible = candidates.filter((task) =>
      idlePool.some((agent) => this.ctx.checkCapabilityMatch(agent, task)),
    );
    // 真 QPU 不受本地态矢量内存限制（Ising 变量数即规模），一轮吃满空闲池
    //（slots 为 Infinity 时 Math.min 收敛到池大小）
    const round = selectPriorityFeasibleBatch(feasible, idlePool, slots, (t, a) =>
      this.ctx.checkCapabilityMatch(a, t),
    ).selected;
    if (round.length === 0)
      return {
        engine: 'qpu',
        representation: 'qpu',
        chunks: 0,
        assigned: 0,
        assignments: [],
        validMass: 0,
        meanProbability: 0,
        entanglementCouplings: 0,
        solutions: [],
      };

    const built = this.buildBatchProblem(round, idlePool);
    const penaltyPolicy = this.ctx.config.scheduling?.quantum?.certifiedQpuPenaltyCalibration;
    let certifiedPenaltyCalibration: NonNullable<
      QuantumBatchReport['executionEvidence']
    >['certifiedPenaltyCalibration'];
    if (penaltyPolicy !== undefined) {
      const originalOneHot = built.problem.penaltyOneHot,
        originalCapacity = built.problem.penaltyCapacity;
      const calibration = calibrateAssignmentDyadicPenaltyFrontier(built.problem, penaltyPolicy);
      if (calibration.status !== 'exact-primitive-and-compiled-separation')
        throw new QuantumEngineError(
          'Certified QPU penalty calibration withheld backend call: ' + calibration.status,
        );
      built.problem = calibration.calibrated;
      const isingProof = certifyAssignmentIsingSeparation(built.problem, penaltyPolicy);
      if (isingProof.status !== 'complete')
        throw new QuantumEngineError(
          'Certified QPU Ising separation withheld backend call: ' + isingProof.status,
        );
      if (!isingProof.allNearGroundHardFeasible)
        throw new QuantumEngineError(
          'Certified QPU Ising separation withheld backend call: rounded Ising invalid-state margin insufficient',
        );
      if (!isingProof.allFeasibleGroundStatesHardOptimal)
        throw new QuantumEngineError(
          'Certified QPU Ising separation withheld backend call: rounded Ising ground-state hard-welfare ambiguity',
        );

      certifiedPenaltyCalibration = {
        originalOneHot,
        originalCapacity,
        selectedOneHot: built.problem.penaltyOneHot,
        selectedCapacity: built.problem.penaltyCapacity,
        compiledProblemDigest: calibration.calibratedProblemDigest,
        isingModelDigest: isingProof.isingModelDigest,
        isingMarginNumerator: isingProof.marginNumerator,
        isingAllFeasibleMinimizersHardOptimal: isingProof.allFeasibleGroundStatesHardOptimal,
        isingRelativeEnergyErrorMaxNumerator: isingProof.relativeEnergyErrorMaxNumerator,

        primitiveMarginNumerator: calibration.primitiveMarginNumerator,
        compiledMarginNumerator: calibration.compiledMarginNumerator,
        toleranceNumerator: calibration.toleranceNumerator,
        exponent2: -1074,
        statesVisited: calibration.statesVisited,
        compiledVerificationCount: calibration.verificationCount,
        scope: 'exact-host-penalty-calibration-not-analog-precision',
      };
    }
    const result = await solveAssignmentOnBackend(built.problem, engine, options);

    const report: QuantumBatchReport = {
      engine: 'qpu',
      representation: 'qpu',
      ...(result.objectiveDigest === undefined || result.welfareEvidence === undefined
        ? {}
        : {
            qpuObjectiveEvidence: {
              objectiveDigest: result.objectiveDigest,
              ...result.welfareEvidence,
            },
          }),
      executionEvidence: {
        requestedBackend: requestedBackendName,
        executedBackend: result.backend,
        declaredRealHardware: result.realHardware,
        ...(result.executionOrigin === undefined
          ? {}
          : { executionOrigin: result.executionOrigin }),
        ...(result.programmingEvidence === undefined
          ? {}
          : { programmingEvidence: result.programmingEvidence }),
        ...(result.embeddingEvidence === undefined
          ? {}
          : { embeddingEvidence: result.embeddingEvidence }),
        solver: result.solver,
        ...(certifiedPenaltyCalibration === undefined ? {} : { certifiedPenaltyCalibration }),
        ...(result.productSupportEvidence === undefined
          ? {}
          : { productSupportEvidence: result.productSupportEvidence }),
        ...(result.observedSampleOccurrences === undefined
          ? {}
          : {
              readoutEvidence: {
                totalReads: result.totalReads,
                selectedOccurrences: result.observedSampleOccurrences,
                invalidSamples: result.invalidSamples,
                ...(result.analyticBornProbability === undefined
                  ? {}
                  : { analyticBornProbability: result.analyticBornProbability }),
              },
            }),
        ...(result.assignmentTiming === undefined
          ? {}
          : { assignmentTiming: result.assignmentTiming }),
        ...(result.assignmentSolveBudget === undefined
          ? {}
          : { assignmentSolveBudget: result.assignmentSolveBudget }),
        ...(result.executionTier ? { executionTier: result.executionTier.tier } : {}),
        ...(result.executionTier?.surfaceScalingAudit === undefined
          ? {}
          : {
              surfaceScalingEvidence: {
                codeId: result.executionTier.surfaceScalingAudit.estimate.code.id,
                baselineMeetsBudget: result.executionTier.surfaceScalingAudit.estimate.meetsBudget,
                conditionalErrorMeetsBudget:
                  result.executionTier.surfaceScalingAudit.conditionalErrorMeetsBudget,
                echoThermalMeetsBudget:
                  result.executionTier.surfaceScalingAudit.scenario.withinThermalBudget,
                conditionalCircuitErrorModel: {
                  ...result.executionTier.surfaceScalingAudit.conditionalCircuitErrorModel,
                },
                scope: result.executionTier.surfaceScalingAudit.scope,
                ...(result.executionTier.surfaceScalingSearch === undefined
                  ? {}
                  : {
                      checkedSurfaceDistances:
                        result.executionTier.surfaceScalingSearch.candidates.length,
                      scanStatus: result.executionTier.surfaceScalingSearch.status,
                    }),
              },
            }),
      },
      chunks: 1,
      assigned: 0,
      assignments: [],
      validMass: 1 - result.invalidSamples / Math.max(1, result.totalReads),
      meanProbability: result.sampleFrequency,
      entanglementCouplings: built.couplingCount,
      solutions: [
        {
          taskIds: [...built.problem.taskIds],
          welfare: result.welfare,
          probability: result.sampleFrequency,
          validMass: 1 - result.invalidSamples / Math.max(1, result.totalReads),
          // layers 语义是电路层数 p；QPU 采样路径无层数概念，恒 0
          // （读取次数见 reasoning 与 totalReads——此前把 totalReads
          // 塞进 layers 是字段挪用）
          layers: 0,
          evaluations: 1,
        },
      ],
    };
    if (result.optimality) {
      report.optimality = result.optimality;
    }

    // 01#4: await 窗口后的并发重查——slots/预算在 await 前计算，期间
    // completeTask→reschedule 等事件路径可能已消耗预算（activeAssignments
    // 增长），此前以 maxAssign: Infinity 全量套用 QPU 解会超订并发上限。
    // 按 await 后的实时余量封顶（0 = 本轮放弃套用，任务留 pending）；
    // 单 agent 空闲重查（applyJointSolution 内）保持不变。
    const maxAssign =
      maxConcurrent != null ? Math.max(0, maxConcurrent - this.ctx.activeAssignments()) : Infinity;

    this.applyJointSolution(
      round,
      idlePool,
      result.assignment,
      built.problem,
      built.agentRevisions,
      built.taskFingerprints,
      {
        maxAssign,
        probability: result.sampleFrequency, // 采样频率 = 量子分布的频率估计
        confidence: report.validMass,
        reasoning: () =>
          `${result.backend}${result.executionOrigin !== undefined ? ' (' + result.executionOrigin + ')' : result.realHardware ? ' (declared QPU)' : ''}: solver=${result.solver}, ` +
          `${result.totalReads} reads, sample frequency=${(result.sampleFrequency * 100).toFixed(2)}%` +
          (result.optimality
            ? `, solver-local optimality=${(result.optimality.ratio * 100).toFixed(1)}%`
            : ''),
      },
      report,
    );

    this.finalizeBatchReport(report);

    logInfo(
      'QuantumScheduler',
      `Quantum batch on ${result.backend}${result.executionOrigin !== undefined ? ' [' + result.executionOrigin + ']' : result.realHardware ? ' [declared QPU]' : ' [unattributed non-hardware]'}: ` +
        `${report.assigned} tasks, solver=${result.solver}, ` +
        `invalidSamples=${result.invalidSamples}/${result.totalReads}` +
        (report.optimality
          ? `, solver-local optimality=${(report.optimality.ratio * 100).toFixed(1)}%`
          : ''),
    );
    return report;
  }

  /** 量子引擎运行统计 */
  getQuantumMetrics(): {
    algorithm: QuantumAlgorithm;
    singleDecisions: number;
    batchRuns: number;
    batchAssigned: number;
    meanProbability: number | null;
    lastOptimalityRatio: number | null;
  } {
    const total = this.quantumSingleDecisions + this.quantumBatchAssigned;
    return {
      algorithm: this.ctx.config.scheduling?.quantumAlgorithm ?? 'hybrid',
      singleDecisions: this.quantumSingleDecisions,
      batchRuns: this.quantumBatchRuns,
      batchAssigned: this.quantumBatchAssigned,
      meanProbability: total > 0 ? this.quantumProbabilitySum / total : null,
      lastOptimalityRatio: this.lastOptimalityRatio,
    };
  }
}
