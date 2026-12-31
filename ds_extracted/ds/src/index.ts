import type { QuantumAlgorithm, QuantumEngineConfig } from './core/quantum-scheduler.js';
import { QuantumScheduler } from './core/quantum-scheduler.js';
import { AgentManager } from './core/agent-manager.js';
import { QuantumBus } from './communication/quantum-bus.js';
import { DSHIntegration } from './dsh/dsh-integration.js';
import { EventEmitter } from 'events';
import type { LogLevel } from './utils/logger.js';
import { setLogLevel, logInfo, logWarn, logError } from './utils/logger.js';
import { ConfigurationError, MessageValidationError, StateError } from './utils/errors.js';
import type {
  Agent,
  AgentType,
  TaskPriority,
  Task,
  TaskRequirement,
} from './types/quantum-types.js';

/**
 * 递归可选：用户配置只需覆盖关心的字段，其余保留默认值。
 * 数组元素的完整性（08#51 余项）：deepMerge 对数组**整体替换**（见下），
 * 不逐元素合并——因此覆盖数组时元素必须是完整形状（U[]），不允许
 * 半指定元素。此前的同态映射碰巧把部分性传播进元素（partial 元素可
 * 编译），运行时却被原样替换进配置——类型承诺了不会发生的合并，
 * 半合并产物是静默垃圾。显式条件分支取代隐式行为；MAX_MERGE_DEPTH
 * 运行时深度上限不变。
 */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? U[]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

// 原型污染防护：这些键出现在用户配置（可能来自 JSON.parse 的任意输入）里时
// 会触发 Object.prototype 的 setter，必须整体拒绝
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// 控制台 submit_task 的合法优先级（R13）：成员测试走常量 Set——此前每条
// 命令都新建数组字面量再线性扫描，纯热路径分配
const CONSOLE_PRIORITIES = new Set(['low', 'medium', 'high', 'critical']);

// 递归深度上限：防御病态嵌套配置导致的栈溢出（含循环引用的配置对象）
const MAX_MERGE_DEPTH = 10;

// 深合并配置：保留各层级默认值，仅覆盖用户显式传入的字段。
// 数组整体替换（不逐元素合并——元素语义未知，半合并产物更危险）。
// 类型边界说明：override 声明为 DeepPartial<T>，运行时按键读取需要
// 走 Record<string, unknown> 视图，出口一次性收敛回 T——这是本函数
// 唯一的类型断言点（此前双 as 在入口/出口各散一处）。
function deepMerge<T extends object>(
  defaults: T,
  override: DeepPartial<T> | undefined,
  depth = 0,
): T {
  if (depth > MAX_MERGE_DEPTH) {
    throw new ConfigurationError(`Configuration nesting exceeds depth limit ${MAX_MERGE_DEPTH}`);
  }
  const result = { ...defaults };
  if (!override) return result;
  const target = result as Record<string, unknown>;
  for (const key of Object.keys(override) as Array<keyof T & string>) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new ConfigurationError(`Configuration key '${key}' is not allowed`);
    }
    const overrideValue: unknown = (override as Record<string, unknown>)[key];
    const defaultValue: unknown = (defaults as Record<string, unknown>)[key];
    const bothArePlainObjects =
      overrideValue !== null &&
      typeof overrideValue === 'object' &&
      !Array.isArray(overrideValue) &&
      defaultValue !== null &&
      typeof defaultValue === 'object' &&
      !Array.isArray(defaultValue);
    if (bothArePlainObjects) {
      target[key] = deepMerge(defaultValue, overrideValue, depth + 1);
    } else if (overrideValue !== undefined) {
      target[key] = overrideValue;
    }
  }
  return result;
}

/**
 * 平台配置（DEFAULT_CONFIG 的完整形状；用户侧传 DeepPartial）。
 * 历史上的 dsh.* / messageTtl / quantumRange / maxAgentCount / taskQueueSize /
 * loadBalancingStrategy 字段从未被任何组件消费，已删除——配置面只声明
 * 真实生效的开关（运行时多余字段会被 deepMerge 安全忽略，旧配置仍可用）。
 */
export interface PlatformConfig {
  logLevel: LogLevel;
  scheduling: {
    quantumAlgorithm: QuantumAlgorithm;
    maxConcurrentTasks: number;
    taskTimeout: number;
    sweepInterval: number;
    maxHistorySize: number;
    pendingTimeoutMs?: number;
    failFastUnsatisfiable?: boolean;
    autoSchedule?: boolean;
    pendingMatchingSweepMaxChecks?: number;
    quantum?: QuantumEngineConfig;
  };
  communication: {
    heartbeatInterval: number;
    maxMessageSize: number;
    maxQueuedMessages: number;
    port: number;
    /** 设置后 WebSocket 控制台协议要求令牌鉴权 */
    authToken?: string;
    maxSubscriptions?: number;
    /** 心跳 ping 间隔（毫秒） */
    heartbeatIntervalMs?: number;
    /** 心跳过期阈值（毫秒） */
    heartbeatTimeoutMs?: number;
    /**
     * 监听地址（默认 '127.0.0.1'）。无 authToken 的本地开发模式绝不
     * 暴露到网络接口；LAN 部署显式传入（如 '0.0.0.0'）并务必配置 authToken
     */
    host?: string;
    /** 最大并发连接数（默认 256），超出即以 1013 拒绝新连接 */
    maxConnections?: number;
  };
  performance: {
    metricsInterval: number;
    retentionDays: number;
    retentionMs: number;
  };
}

const DEFAULT_CONFIG: PlatformConfig = {
  logLevel: 'info',
  scheduling: {
    quantumAlgorithm: 'hybrid',
    maxConcurrentTasks: 100,
    taskTimeout: 30000,
    sweepInterval: 5000,
    maxHistorySize: 10000,
  },
  communication: {
    heartbeatInterval: 5000,
    maxMessageSize: 1048576,
    maxQueuedMessages: 1000,
    port: 8080,
  },
  performance: {
    metricsInterval: 10000,
    retentionDays: 30,
    retentionMs: 30 * 24 * 3600 * 1000,
  },
};

/** 控制台快照（buildConsoleSnapshot 返回结构） */
export interface ConsoleSnapshot {
  timestamp: string;
  agents: Array<{
    id: string;
    name: string;
    type: string;
    state: string;
    load: number;
    capabilities: string[];
    entanglementCount: number;
  }>;
  tasks: Array<{
    id: string;
    name: string;
    type: string;
    status: string;
    priority: string;
    assignedAgentId: string | null;
    createdAt: Date;
  }>;
  metrics: PlatformSystemMetrics;
}

/** 平台级系统指标聚合（getSystemMetrics 返回结构） */
export interface PlatformSystemMetrics {
  /**
   * 聚合采集时刻（ISO-8601，08#54）：五组件按固定顺序顺序拉取、非事务性
   * 快照——本时间戳标记聚合起点，同一份报告内各子报告的数字来自
   * [collectedAt, 聚合完成] 窗口内的不同内部时刻。消费方（控制台/日志）
   * 据此界定数字的新鲜度；组件级原子快照属后续演进项。
   */
  collectedAt: string;
  scheduler: ReturnType<QuantumScheduler['getSystemMetrics']>;
  agents: ReturnType<AgentManager['getAgentMetrics']>;
  bus: ReturnType<QuantumBus['getMetrics']>;
  dsh: ReturnType<DSHIntegration['getMetrics']>;
  health: ReturnType<AgentManager['checkSystemHealth']>;
}

/**
 * 控制台 submit_task 的 requirements 校验（08#49 余项）：与
 * {@link QuantumScheduler.submitTask} 的需求契约同口径——本调度器只强制
 * 'capability'（其余类型提交期拒绝，见 01#7），故控制台载荷也只接受
 * capability 元素；name 非空字符串、weight 有限数。畸形远程输入抛
 * ConfigurationError，由 handleConsoleCommand 的 catch 走 console error
 * 日志路径（与 priority 校验同一处置），不静默降级为无约束任务。
 */
function parseConsoleRequirements(raw: unknown): TaskRequirement[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ConfigurationError("'requirements' must be an array");
  }
  return raw.map((item, i) => {
    if (typeof item !== 'object' || item === null) {
      throw new ConfigurationError(`requirements[${i}] must be an object`);
    }
    const r = item as Record<string, unknown>;
    if (r.type !== 'capability') {
      throw new ConfigurationError(
        `requirements[${i}].type '${String(r.type)}' is not enforced by this scheduler ` +
          `(only 'capability' is supported)`,
      );
    }
    if (typeof r.name !== 'string' || !r.name) {
      throw new ConfigurationError(`requirements[${i}].name must be a non-empty string`);
    }
    if (typeof r.weight !== 'number' || !Number.isFinite(r.weight)) {
      throw new ConfigurationError(`requirements[${i}].weight must be a finite number`);
    }
    const req: TaskRequirement = { type: 'capability', name: r.name, weight: r.weight };
    if (r.value !== undefined) req.value = r.value;
    return req;
  });
}

/**
 * 量子多agent调度平台：装配 QuantumScheduler / AgentManager / QuantumBus /
 * DSHIntegration 四组件并编排跨组件事件（任务生命周期广播、控制台协议、
 * 指标上报）。start() 逆序回滚保证失败路径零残留；stop() 保留监听以支持
 * 重启，dispose() 彻底解除监听。
 */
export class QuantumMultiAgentPlatform extends EventEmitter {
  public readonly scheduler: QuantumScheduler;
  public readonly agentManager: AgentManager;
  public readonly quantumBus: QuantumBus;
  public readonly dshIntegration: DSHIntegration;
  public readonly config: PlatformConfig;
  private isRunning = false;
  private disposed = false;
  private startPromise: Promise<void> | null = null;
  private startupGeneration: symbol | null = null;
  private readonly systemAgentIds = new Map<string, string>();
  private metricsInterval: NodeJS.Timeout | null = null;
  private snapshotTimer: NodeJS.Timeout | null = null;

  constructor(config: DeepPartial<PlatformConfig> = {}) {
    super();

    this.config = deepMerge(DEFAULT_CONFIG, config);
    const metricsInterval = this.config.performance.metricsInterval;
    if (
      !Number.isSafeInteger(metricsInterval) ||
      metricsInterval < 1 ||
      metricsInterval > 2 ** 31 - 1
    )
      throw new ConfigurationError('Invalid platform metrics interval');
    setLogLevel(this.config.logLevel);

    // Validate inactive components before constructing the scheduler's timer.
    this.agentManager = new AgentManager(this.config);
    this.quantumBus = new QuantumBus(this.config);
    this.dshIntegration = new DSHIntegration(this.config);
    this.scheduler = new QuantumScheduler(this.config);

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    // Agent管理事件
    this.agentManager.on('agent_registered', (agent: Agent) => {
      this.scheduler.registerAgent(agent);
      this.quantumBus.createBroadcastMessage(
        agent.id,
        'agent_status',
        {
          agentId: agent.id,
          name: agent.name,
          status: 'registered',
        },
        'low',
      );
    });

    this.agentManager.on('agent_unregistered', (agent: Agent) => {
      this.scheduler.unregisterAgent(agent.id);
      this.quantumBus.createBroadcastMessage(
        agent.id,
        'agent_status',
        {
          agentId: agent.id,
          name: agent.name,
          status: 'unregistered',
        },
        'low',
      );
    });

    // AgentManager mutates the shared object in place. Synchronize indexes,
    // eligibility and frozen solver revisions at the actual mutation events;
    // heartbeat timers themselves do not touch the scheduling model.
    this.agentManager.on('agent_updated', (agent: Agent) => {
      this.scheduler.updateAgent(agent);
    });
    this.agentManager.on('agent_state_changed', ({ agentId }: { agentId: string }) => {
      const agent = this.agentManager.getAgent(agentId);
      if (agent) this.scheduler.updateAgent({ id: agent.id, state: agent.state, load: agent.load });
    });
    this.agentManager.on('agent_load_changed', (agent: Agent) => {
      this.scheduler.updateAgent({ id: agent.id, state: agent.state, load: agent.load });
    });
    this.agentManager.on(
      'entanglement_created',
      ({ agentId1, agentId2 }: { agentId1: string; agentId2: string }) => {
        this.scheduler.invalidateAgentSchedulingModel(agentId1);
        this.scheduler.invalidateAgentSchedulingModel(agentId2);
      },
    );
    this.agentManager.on('agent_models_changed', (ids: readonly string[]) => {
      for (const id of ids) this.scheduler.invalidateAgentSchedulingModel(id);
    });

    // Task调度事件（负载已由调度器维护，此处仅通知）
    this.scheduler.on(
      'task_assigned',
      ({ taskId, agentId }: { taskId: string; agentId: string }) => {
        // 定向投递给被分配的agent（第4参是目标；错放source位会广播全文）
        this.quantumBus.createMessage(
          'scheduler',
          'task_assignment',
          {
            taskId,
            message: 'New task assigned',
          },
          agentId,
        );
        this.broadcastConsoleSnapshot();
      },
    );

    this.scheduler.on('task_completed', ({ taskId, task }: { taskId: string; task: Task }) => {
      this.quantumBus.createBroadcastMessage('scheduler', 'task_completed', {
        taskId,
        taskName: task.name,
        duration: task.actualDuration,
      });
      this.broadcastConsoleSnapshot();
    });

    this.scheduler.on('task_failed', ({ taskId, task }: { taskId: string; task: Task }) => {
      this.quantumBus.createBroadcastMessage('scheduler', 'task_failed', {
        taskId,
        taskName: task.name,
      });
      this.broadcastConsoleSnapshot();
    });

    // DSH集成事件
    this.dshIntegration.on('initialized', () => {
      logInfo('QuantumPlatform', 'DSH Integration initialized');
    });

    // 控制台协议：快照查询与远程命令
    this.quantumBus.on('console_query', ({ respond }: { respond: (content: unknown) => void }) => {
      respond(this.buildConsoleSnapshot());
    });

    this.quantumBus.on(
      'console_command',
      ({ action, payload }: { action: string; payload?: unknown }) => {
        this.handleConsoleCommand(action, payload);
      },
    );
  }

  // 控制台协议实现
  buildConsoleSnapshot(): ConsoleSnapshot {
    // 任务只取最近一批：广播成本不随历史任务总量增长
    const recentTasks = this.getTasks().slice(-200);
    return {
      timestamp: new Date().toISOString(),
      agents: this.getAgents().map((agent) => ({
        id: agent.id,
        name: agent.name,
        type: agent.type,
        state: agent.state,
        load: agent.load,
        capabilities: agent.capabilities,
        entanglementCount: agent.quantumEntanglement.length,
      })),
      tasks: recentTasks.map((task) => ({
        id: task.id,
        name: task.name,
        type: task.type,
        status: task.status,
        priority: task.priority,
        assignedAgentId: task.assignedAgentId ?? null,
        createdAt: task.createdAt,
      })),
      metrics: this.getSystemMetrics(),
    };
  }

  broadcastConsoleSnapshot(): void {
    if (!this.quantumBus.isStarted()) return;

    // 节流：高吞吐下生命周期事件密集触发，100ms内合并为一次广播，
    // console_query应答路径不受影响（始终即时构建新鲜快照）
    if (this.snapshotTimer) return;

    this.snapshotTimer = setTimeout(() => {
      this.snapshotTimer = null;
      if (this.quantumBus.isStarted()) {
        this.quantumBus.createBroadcastMessage(
          'platform',
          'status_update',
          this.buildConsoleSnapshot(),
        );
      }
    }, 100);

    // 不阻止进程退出
    this.snapshotTimer.unref();
  }

  handleConsoleCommand(action: string, payload: unknown): void {
    try {
      switch (action) {
        case 'submit_task': {
          const p = (payload ?? {}) as Record<string, unknown>;
          const priority = p.priority;
          if (
            priority !== undefined &&
            (typeof priority !== 'string' || !CONSOLE_PRIORITIES.has(priority))
          ) {
            throw new ConfigurationError(`Invalid priority '${JSON.stringify(priority)}'`);
          }
          // type 可由调用方指定（协议与 SDK 的 submitTask 能力对齐，
          // 不再硬编码 'console'——任务类型是下游能力匹配的输入）
          const taskType = typeof p.type === 'string' && p.type ? p.type : 'console';
          // requirements 可由调用方指定（08#49 余项：此前硬编码 []，控制台
          // 任务永远表达不出能力约束）。校验与 submitTask 的需求契约同口径
          const task = this.submitTask({
            name: typeof p.name === 'string' && p.name ? p.name : 'Console Task',
            type: taskType,
            priority: (priority ?? 'medium') as TaskPriority,
            requirements: parseConsoleRequirements(p.requirements),
          });
          logInfo('QuantumPlatform', `Console command: task submitted (${task.id})`);
          break;
        }
        case 'add_agent': {
          const p = (payload ?? {}) as Record<string, unknown>;
          const capabilities = Array.isArray(p.capabilities)
            ? p.capabilities.map(String)
            : ['custom_task'];
          const agent = this.registerAgent({
            name:
              typeof p.name === 'string' && p.name ? p.name : `Console Agent ${Date.now() % 10000}`,
            type: 'custom',
            capabilities,
          });
          logInfo('QuantumPlatform', `Console command: agent added (${agent.name})`);
          break;
        }
        case 'complete_task': {
          const p = (payload ?? {}) as Record<string, unknown>;
          if (typeof p.taskId !== 'string' || !p.taskId) {
            // 与 submit_task 的 priority 校验同口径：畸形远程输入显式报错，
            // 而不是静默吞掉（调用方无法得知命令未生效）
            throw new ConfigurationError("complete_task requires a non-empty 'taskId'");
          }
          // success 严格布尔口径（R15-P2）：此前 `p.success !== false` 把任何
          // 非 false 值（"no"、0）都按成功结算——远程输入的畸形标志静默变成
          // 成功口径，与 submit_task 的严格校验不对称。镜像 priority 的校验
          // 形状：undefined 放行（默认成功，合法载荷行为不变），其余非布尔
          // 一律具名拒绝
          if (p.success !== undefined && typeof p.success !== 'boolean') {
            throw new MessageValidationError(`Invalid success flag '${JSON.stringify(p.success)}'`);
          }
          this.completeTask(p.taskId, p.success !== false);
          break;
        }
        default:
          logWarn('QuantumPlatform', `Unknown console command: ${action}`);
      }
    } catch (error) {
      // 控制台命令是远程输入：失败必须被平台消化并向日志报告，
      // 而不是沿事件链抛回总线处理器
      logError(
        'QuantumPlatform',
        `Console command '${action}' failed:`,
        error instanceof Error ? error.message : error,
      );
    } finally {
      // 命令执行后广播最新快照，所有已连接的控制台同步刷新
      this.broadcastConsoleSnapshot();
    }
  }

  start(): Promise<void> {
    if (this.disposed) return Promise.reject(new StateError('Platform is disposed'));
    if (this.startPromise) return this.startPromise;
    if (this.isRunning) return Promise.resolve();
    const generation = Symbol('startup');
    this.startupGeneration = generation;
    const pending = this.startInternal(generation);
    this.startPromise = pending;
    const clear = () => {
      if (this.startPromise === pending) this.startPromise = null;
    };
    void pending.then(clear, clear);
    return pending;
  }

  private async startInternal(generation: symbol): Promise<void> {
    const assertStarting = () => {
      if (this.startupGeneration !== generation || this.disposed)
        throw new StateError('Platform startup cancelled by stop or disposal');
    };
    const priorSystemIds = new Set(this.systemAgentIds.values());
    try {
      logInfo('QuantumPlatform', 'Starting Quantum Multi-Agent Platform...');
      await this.quantumBus.start();
      assertStarting();
      await this.dshIntegration.initialize();
      assertStarting();
      this.scheduler.resumeSweeps();
      this.agentManager.resumeHeartbeats();
      this.registerSystemAgents(assertStarting);
      assertStarting();
      const interval = this.config.performance.metricsInterval;
      if (!Number.isSafeInteger(interval) || interval < 1 || interval > 2 ** 31 - 1)
        throw new ConfigurationError('Invalid platform metrics interval');
      this.metricsInterval = setInterval(() => {
        this.reportMetrics();
      }, interval);
      this.isRunning = true;
      this.startupGeneration = null;
      this.emitLifecycle('started');
      logInfo('QuantumPlatform', 'Quantum Multi-Agent Platform started successfully');
    } catch (error) {
      logError('QuantumPlatform', 'Failed to start:', error);
      this.startupGeneration = null;
      this.isRunning = false;
      // A component may have acquired resources before its initialization
      // promise rejected. Always clean every component, not just fulfilled stages.
      this.stopComponents();
      for (const [key, id] of this.systemAgentIds) {
        if (!priorSystemIds.has(id)) {
          this.agentManager.unregisterAgent(id);
          this.scheduler.unregisterAgent(id);
          this.systemAgentIds.delete(key);
        }
      }
      throw error;
    }
  }

  private emitLifecycle(event: 'started' | 'stopped'): void {
    try {
      this.emit(event);
    } catch (error) {
      logError('QuantumPlatform', `Lifecycle listener '${event}' failed:`, error);
    }
  }

  private stopComponents(): void {
    if (this.metricsInterval) {
      clearInterval(this.metricsInterval);
      this.metricsInterval = null;
    }
    if (this.snapshotTimer) {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = null;
    }
    for (const stop of [
      () => {
        this.quantumBus.shutdown();
      },
      () => {
        this.agentManager.shutdown();
      },
      () => {
        this.scheduler.shutdown();
      },
      () => {
        this.dshIntegration.shutdown();
      },
    ]) {
      try {
        stop();
      } catch (error) {
        logError('QuantumPlatform', 'Component shutdown failed:', error);
      }
    }
  }

  stop(): void {
    const wasRunning = this.isRunning;
    this.startupGeneration = null;
    this.isRunning = false;
    // The scheduler and registrations may have live timers before start.
    this.stopComponents();
    if (wasRunning) {
      this.emitLifecycle('stopped');
      logInfo('QuantumPlatform', 'Quantum Multi-Agent Platform stopped');
    }
  }

  /**
   * 彻底销毁平台。stop() 只收尾运行态（定时器/总线/管理器），不解除
   * setupEventHandlers 注册的跨组件监听——组件引用互相滞留，同进程
   * 重建平台（测试/热重启）时监听器持续累积、旧实例无法被 GC。
   * dispose 在 stop 基础上解除全部监听；平台对象此后不可复用。
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.agentManager.removeAllListeners();
    this.scheduler.removeAllListeners();
    this.quantumBus.removeAllListeners();
    this.dshIntegration.removeAllListeners();
    this.removeAllListeners();
  }

  private registerSystemAgents(assertStarting: () => void): void {
    const ensure = (key: string, config: Parameters<AgentManager['registerAgent']>[0]): Agent => {
      assertStarting();
      const prior = this.systemAgentIds.get(key);
      const existing = prior === undefined ? undefined : this.agentManager.getAgent(prior);
      if (existing) return existing;
      const agent = this.agentManager.registerAgent(config);
      this.systemAgentIds.set(key, agent.id);
      assertStarting();
      return agent;
    };
    const link = (a: Agent, b: Agent): void => {
      assertStarting();
      if (
        !this.agentManager
          .getEntanglements(a.id)
          .some((e) => e.agentId1 === b.id || e.agentId2 === b.id)
      )
        this.agentManager.createEntanglement(a.id, b.id);
    };
    // 注册开发agent
    const developerAgent = ensure('developer', {
      name: 'Quantum Developer',
      type: 'developer',
      capabilities: ['code_analysis', 'debugging', 'refactoring', 'testing'],
      position: { x: 0, y: 0, z: 0 },
    });

    // 注册测试agent
    const testerAgent = ensure('tester', {
      name: 'Quantum Tester',
      type: 'tester',
      capabilities: ['unit_testing', 'integration_testing', 'performance_testing', 'debugging'],
      position: { x: 1, y: 0, z: 0 },
    });

    // 部署agent
    const deployerAgent = ensure('deployer', {
      name: 'Quantum Deployer',
      type: 'deployer',
      capabilities: ['deployment', 'monitoring', 'rollback', 'scaling'],
      position: { x: 0, y: 1, z: 0 },
    });

    // 监控agent
    const monitorAgent = ensure('monitor', {
      name: 'Quantum Monitor',
      type: 'monitor',
      capabilities: ['performance_monitoring', 'health_check', 'alerting', 'logging'],
      position: { x: 1, y: 1, z: 0 },
    });

    // 创建量子纠缠
    link(developerAgent, testerAgent);
    link(testerAgent, deployerAgent);
    link(deployerAgent, monitorAgent);

    logInfo('QuantumPlatform', 'System agents registered');
  }

  // Public API
  submitTask(task: {
    name: string;
    type: string;
    priority: TaskPriority;
    requirements?: TaskRequirement[];
    dependencies?: string[];
    estimatedDuration?: number;
  }): Task {
    // id/时间戳/量子态由调度器统一生成（种子化 RNG，可复现）；
    // 此前这里手工构建的 quantumState 会被调度器整个丢弃
    return this.scheduler.submitTask({
      ...task,
      requirements: task.requirements ?? [],
      dependencies: task.dependencies ?? [],
      estimatedDuration: task.estimatedDuration ?? 60000,
      actualDuration: 0,
      status: 'pending',
    });
  }

  // 任务完成/失败的统一入口
  completeTask(taskId: string, success = true, result?: unknown): boolean {
    return this.scheduler.completeTask(taskId, success, result);
  }

  /**
   * 批量联合量子调度：一批挂起任务 × 空闲agent 的联合分配编码为哈密顿量，
   * 叠加态上演化（QAOA/绝热退火）后测量坍缩。纠缠agent对以耦合项进入能量。
   * 返回报告含 Born 概率与（规模允许时的）穷举最优对照。
   *
   * 同步契约（08#34）：求解期间主线程事件循环停摆——服务进程请优先使用
   * {@link scheduleBatchQuantumAsync}（数值逐位一致，事件循环全程存活）。
   */
  scheduleBatchQuantum(taskIds?: string[]) {
    return this.scheduler.scheduleBatchQuantum(taskIds);
  }

  /**
   * 批量联合量子调度的异步孪生（08#34）：与 {@link scheduleBatchQuantum}
   * 同一语义、同一 dispatch 序列，数值逐位一致；子空间退火演化走
   * waitAsync 非阻塞驱动，求解期间 WS/HTTP 心跳、GC、immediate 队列
   * 照常运转。长驻服务进程（WebSocket 控制台等）应优先使用本入口。
   */
  async scheduleBatchQuantumAsync(taskIds?: string[]) {
    return await this.scheduler.scheduleBatchQuantumAsync(taskIds);
  }

  /** 量子引擎运行统计（真实量子路径的决策数、Born概率、最优率） */
  getQuantumMetrics() {
    return this.scheduler.getQuantumMetrics();
  }

  registerAgent(agent: {
    name: string;
    type: AgentType;
    capabilities: string[];
    position?: { x: number; y: number; z: number };
  }): Agent {
    return this.agentManager.registerAgent(agent);
  }

  async executeDSHTool(
    toolName: string,
    parameters: Record<string, unknown>,
    agentId?: string,
  ): Promise<unknown> {
    return await this.dshIntegration.executeTool(toolName, parameters, agentId);
  }

  async executeDSHWorkflow(
    workflowId: string,
    agentId?: string,
  ): Promise<Array<[string, unknown]>> {
    return await this.dshIntegration.executeWorkflow(workflowId, agentId);
  }

  // Monitoring and Metrics
  /**
   * 平台级系统指标聚合。
   * 注意：五组件按固定顺序顺序拉取，非事务性快照——高并发下同一份
   * 报告内的数字可能来自不同的内部时刻（如 scheduler 已记账而 bus
   * 计数未更新）。组件级原子快照需要各组件提供一致版本号，属后续
   * 演进项；当前消费方（控制台/日志）对此精度已足够。
   */
  getSystemMetrics(): PlatformSystemMetrics {
    return {
      // 08#54：additive 采集时刻——标记非事务性聚合的起点（见接口注释），
      // 全部既有字段保持不变
      collectedAt: new Date().toISOString(),
      scheduler: this.scheduler.getSystemMetrics(),
      agents: this.agentManager.getAgentMetrics(),
      bus: this.quantumBus.getMetrics(),
      dsh: this.dshIntegration.getMetrics(),
      health: this.agentManager.checkSystemHealth(),
    };
  }

  getAgents(): Agent[] {
    return this.agentManager.getAgents();
  }

  getTasks(): Task[] {
    return this.scheduler.getTasks();
  }

  private reportMetrics(): void {
    const metrics = this.getSystemMetrics();
    logInfo('QuantumPlatform', 'Metrics:', {
      timestamp: new Date().toISOString(),
      agents: metrics.agents,
      tasks: metrics.scheduler,
      health: metrics.health,
    });
    this.broadcastConsoleSnapshot();
  }
}

// 导出主要类和接口。
// 桶文件决策（08#52）：单一根出口是刻意设计——本库的唯一重依赖是 ws
//（通信层），其余域零外部依赖，ESM 按需 tree-shaking 已足够；子路径
// 分桶（./core、./qpu …）会新增一层必须长期维护的 API 面，收益不成
// 比例。knip 将本文件锚定为 entry（I9），公共 API 面由此处显式声明。
export { QuantumScheduler } from './core/quantum-scheduler.js';
export type {
  QuantumSchedulerConfig,
  QuantumAlgorithm,
  QuantumEngineConfig,
  FactorizedQaoaConfig,
  QuantumBatchReport,
} from './core/quantum-scheduler.js';
export {
  QuantumStateVector,
  qaoaSolve,
  annealSolve,
  bruteForceOptimum,
  defaultPenalties,
  couplingKey,
  toIsing,
  toAssignmentQubo,
  computeEnergies,
  computeExactPrimitiveCenteredEnergies,
  decodeAssignment,
  isValidAssignment,
  validateAssignmentProblem,
  assignmentObjectiveDigest,
  qaoaCircuitDigest,
  welfareOf,
} from './core/quantum-optimizer.js';
export type {
  AssignmentProblem,
  QuantumSolverOptions,
  QuantumSolution,
  QuantumCandidate,
  QuantumEngineKind,
  FullspaceObjectiveModel,
  FullspaceObjectivePrecision,
  ExactPrimitiveObjectiveEvidence,
  QaoaCircuitProvenance,
  CollapseMode,
  ProblemEnergies,
  IsingModel,
  AssignmentQubo,
  BruteForceResult,
} from './core/quantum-optimizer.js';
export {
  buildSubspaceModel,
  qaoaSolveSubspace,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
  SubspaceState,
} from './core/subspace-optimizer.js';
export type {
  SubspaceModel,
  SubspaceSolution,
  SubspaceBuildOptions,
} from './core/subspace-optimizer.js';
export { hungarianAssignment, localSearchAssignment } from './core/classical-baselines.js';
// —— R14 创新波 opt-in 模块（未接入默认调度路径，显式导入使用）——
export { composeBatches } from './core/entanglement-batch-composer.js';
export type {
  EntangledAgentPair,
  ComposerTask,
  BatchComposition,
  ComposerOptions,
} from './core/entanglement-batch-composer.js';
export { MinCostFlowPotentials } from './core/min-cost-flow-potentials.js';
export type { SspMetrics } from './core/min-cost-flow-potentials.js';
export { ShadowPriceAdmissionController, extractCapacityDuals } from './core/admission-control.js';
export type {
  AgentCapacityUsage,
  AgentShadowPrice,
  CapacityDualReport,
  AdmissionControlConfig,
  AdmissionCandidate,
  AdmissionEvaluation,
  AdmissionDecision,
  AdmissionCertificate,
  AdmissionReason,
} from './core/admission-control.js';
// —— R18 创新波 opt-in 模块（未接入默认调度路径，显式导入使用）——
export { solveSecant } from './core/shadow-price-secant.js';
export type {
  PaymentEvaluator,
  SecantSearchInput,
  SecantSearchResult,
} from './core/shadow-price-secant.js';
export { classifyPendingTask, classifyPendingBucket } from './core/pending-reachability.js';
export type {
  ReachabilityAgentView,
  ReachabilityTaskView,
  ReachabilityClass,
  ReachabilityVerdict,
} from './core/pending-reachability.js';
export {
  analyzeGammaSpectrum,
  buyoutGammaCurve,
  gammaCurveValueAt,
  gammaCurveDerivativeAt,
  minimizeGammaCurve,
  refineGammaByTrigBuyout,
} from './core/gamma-spectrum-buyout.js';
export type {
  GammaSpectrumOptions,
  GammaSpectrum,
  GammaSpectrumFailure,
  GammaSpectrumResult,
  BuyoutOptions,
  GammaCurveBuyout,
  GammaMinimizeOptions,
  GammaMinCertificate,
  GammaBuyoutRefineOptions,
  GammaBuyoutRow,
  GammaBuyoutRefineResult,
} from './core/gamma-spectrum-buyout.js';
// —— R19 创新波 opt-in 模块（未接入默认调度路径，显式导入使用）——
export { refineAnglesByGammaBetaAlternation } from './core/gamma-beta-alternating.js';
export type {
  GammaBetaAlternatingOptions,
  GammaBetaAlternatingResult,
} from './core/gamma-beta-alternating.js';
export {
  analyzeNonuniformSpectrum,
  nonuniformCurveValueAt,
  nonuniformCurveDerivativeAt,
  buyoutGammaCurveNonuniform,
  minimizeNonuniformGammaCurve,
  refineGammaByNonuniformBuyout,
} from './core/nonuniform-gamma-buyout.js';
export type {
  NonuniformSpectrumOptions,
  NonuniformSpectrum,
  NonuniformSpectrumFailure,
  NonuniformSpectrumResult,
  NonuniformBuyoutOptions,
  NonuniformGammaBuyout,
  NonuniformMinimizeOptions,
  NonuniformMinCertificate,
  NonuniformBuyoutRefineOptions,
  NonuniformBuyoutRow,
  NonuniformBuyoutRefineResult,
} from './core/nonuniform-gamma-buyout.js';
export {
  buildCapabilityInvertedIndex,
  classifyTaskIndexed,
  classifyBucketIndexed,
  registerIndexedAgent,
  unregisterIndexedAgent,
  setIndexedAgentState,
  setIndexedAgentCapabilities,
  snapshotIndexedAgents,
  readIndexStats,
  resetIndexStats,
  mutationDirtiness,
} from './core/capability-inverted-index.js';
export type {
  IndexedAgentView,
  IndexedTaskView,
  IndexedReachabilityClass,
  IndexedReachabilityVerdict,
  DirtinessLevel,
  RegistryMutation,
  CapabilityInvertedIndex,
} from './core/capability-inverted-index.js';
export { deriveMinimalGrants } from './dsh/minimal-grant-derivation.js';
export type {
  GrantWorkflow,
  DerivationOptions,
  StepProjection,
  GrantCoverage,
  DerivedGrantFace,
} from './dsh/minimal-grant-derivation.js';
export {
  LocalQuantumBackend,
  registerBackend,
  getBackend,
  listBackends,
} from './core/qpu/quantum-backend.js';
export type {
  QuantumBackend,
  QpuSampleSet,
  QpuSolveOptions,
  QpuExecutionOrigin,
} from './core/qpu/quantum-backend.js';
export { DWaveBackend } from './core/qpu/dwave-backend.js';
export type { DWaveConfig, DWaveStructuredTarget } from './core/qpu/dwave-backend.js';
export { solveAssignmentOnBackend } from './core/qpu/solve.js';
export type { QpuAssignmentResult, QpuWelfareEvidence } from './core/qpu/solve.js';
export {
  surfaceCode,
  grossCode,
  logicalErrorPerRound,
  logicalErrorAcrossRounds,
  blocksFor,
  estimateFtCircuit,
  selectFtCode,
  DEFAULT_FT_ASSUMPTIONS,
} from './core/qpu/ft-estimate.js';
export type {
  FtCodeSpec,
  FtEstimate,
  FtEstimateAssumptions,
  TFactoryAssumptions,
  LogicalCircuitProfile,
} from './core/qpu/ft-estimate.js';
export { decideExecutionTier, DEFAULT_NISQ_PROFILE } from './core/qpu/execution-tier.js';
export type {
  NisqProfile,
  ExecutionTier,
  ExecutionTierRequest,
  ExecutionTierDecision,
  ExecutionTierRouting,
  SurfaceScenarioRouting,
} from './core/qpu/execution-tier.js';
export {
  toQiskitProgram,
  toQiskitProgramFromSolution,
  toQiskitProgramFromExactPrimitiveSolution,
  auditQiskitRelativeCostPhases,
} from './core/qpu/qiskit-export.js';
export type { QiskitExportOptions, QiskitRelativePhaseAudit } from './core/qpu/qiskit-export.js';
// R14 创新波 opt-in：跨后端结果融合与读出误差缓解
export {
  crossBackendConsensus,
  wilsonInterval,
  WILSON_Z_95,
} from './core/qpu/cross-backend-consensus.js';
export type {
  BackendSampleReport,
  WilsonInterval,
  CrossBackendOptions,
  CrossBackendHardQualityOptions,
  CrossBackendHardQuality,
  BackendAgreementStats,
  PairwiseAgreement,
  ConsensusResult,
} from './core/qpu/cross-backend-consensus.js';
export {
  hammingBlockCosts,
  mapDecodeAssignment,
  mitigateReadout,
} from './core/qpu/readout-mitigation.js';
export type {
  MapDecodeResult,
  MitigatedCandidate,
  MitigationReport,
  MitigateReadoutOptions,
} from './core/qpu/readout-mitigation.js';
// R18 创新波 opt-in：噪声感知后端选择器与对易性感知 FT 并行画像
export {
  oneHotRetentionRate,
  betaAdvantageProbability,
  noiseAwarePrior,
  noiseAwareInjectivePrior,
  NoiseAwareBackendSelector,
} from './core/qpu/noise-aware-backend-selector.js';
export type {
  SelectorArmInit,
  InjectiveReadoutPriorEvidence,
  SelectionRule,
  ArmPosterior,
  SelectionDecision,
  SelectorOptions,
} from './core/qpu/noise-aware-backend-selector.js';
export {
  matchingLowerBound,
  interactionIsBipartite,
  verifyMatchingPartition,
  parallelizeLayer,
  parallelEstimateFtCircuit,
} from './core/qpu/commutation-ft.js';
export type {
  CouplingEdge,
  LayerGroup,
  LayerPartition,
  ParallelizeOptions,
  ParallelFtEstimate,
} from './core/qpu/commutation-ft.js';
// R19 创新波 opt-in：执行层级双画像与 Misra-Gries 分解
export { decideExecutionTierDual } from './core/qpu/execution-tier-dual.js';
export type {
  ExecutionTierDualRequest,
  ExecutionTierFtDual,
  ExecutionTierDualDecision,
} from './core/qpu/execution-tier-dual.js';
export { misraGriesLayerPartition } from './core/qpu/misra-gries-partition.js';
export type { MisraGriesPartition, MisraGriesOptions } from './core/qpu/misra-gries-partition.js';
export { AgentManager } from './core/agent-manager.js';
export {
  PlatformError,
  SecurityViolationError,
  ConfigurationError,
  StateError,
  SchedulingError,
  MechanismError,
  InfeasibleProblemError,
  QuantumEngineError,
  BackendError,
  ToolError,
  FtqcDeferredError,
  QuantumEstimateError,
  NumericDomainError,
  MessageValidationError,
  DateValidationError,
} from './utils/errors.js';
export { QuantumBus } from './communication/quantum-bus.js';
export { DSHIntegration } from './dsh/dsh-integration.js';
// 命令策略门面：宿主扩展白名单/收紧超时无需深路径导入 system-tools
export {
  configureCommandPolicy,
  resetCommandPolicy,
  getCommandPolicy,
  execute_command_argv,
} from './tools/system-tools.js';
export { GrowthMarketScheduler, DEFAULT_GROWTH_CONFIG } from './core/growth-market-scheduler.js';
export type {
  GrowthAgentSpec,
  GrowthSchedulerConfig,
  AllocationPolicy,
  TaskAssignment,
  SettlementResult,
  AgentSnapshot,
} from './core/growth-market-scheduler.js';
export {
  BatchVCGScheduler,
  BudgetPacer,
  DEFAULT_BATCH_CONFIG,
} from './core/batch-vcg-scheduler.js';
export {
  CompoundBrain,
  DEFAULT_COMPOUND_CONFIG,
  lawKMin,
  lawDeltaMax,
} from './core/compound-brain.js';
export type {
  CompoundAgentSpec,
  CompoundTaskSpec,
  CompoundConfig,
  CompoundAllocation,
  CompoundAssignment,
  Settlement,
  CalibrationReport,
  CapabilityAdvice,
  IncubationAdvice,
  AgentPublicState,
  CompoundSimFacts,
} from './core/compound-brain.js';
// 08#11：CompoundBrain 的实验驱动器（simulateBatch/misreport 的实验
// 面迁出核心机制类后的正式入口）
export { CompoundBrainSimulator } from './core/compound-brain-simulator.js';
export type { CompoundBrainSimulatorOptions } from './core/compound-brain-simulator.js';
// —— R14 创新波 opt-in：优化器精确梯度族与机制变体 ——
export {
  twoEigenvalueShift,
  perQubitShiftedBetas,
  fullspaceLayerMixerGradient,
  subspaceMixerGap,
  refineAnglesByExactGradient,
} from './core/parameter-shift.js';
export type {
  MixerAngleSpec,
  GradientRefineOptions,
  GradientRefineResult,
} from './core/parameter-shift.js';
export {
  DEFAULT_NATURAL_DAMPING,
  fubiniStudyMetric,
  dampedNaturalDirection,
  refineAnglesByNaturalGradient,
} from './core/natural-gradient.js';
// R16：精确余弦坐标极小化（两值谱混合器的单余弦定理——三点定弦、闭式全局
// 极小、零步长超参；opt-in，未接默认求解路径）
export {
  refineAnglesByExactCosine,
  fitCosine,
  cosineSampleBetas,
  cosineMinimumInBounds,
  cosineValueAt,
} from './core/exact-cosine-coordinate.js';
export type {
  CosineFit,
  SamplePlacement,
  ExactCosineOptions,
  ExactCosineResult,
} from './core/exact-cosine-coordinate.js';
export type {
  StateAmplitudes,
  NaturalMixerSpec,
  FubiniStudyMetricResult,
  NaturalGradientOptions,
  NaturalGradientResult,
} from './core/natural-gradient.js';
export { allocateWithReserve, reserveOfCapability } from './core/reserve-price-vcg.js';
export type {
  ReservePriceAgent,
  ReserveSchedule,
  ReservePriceAllocation,
} from './core/reserve-price-vcg.js';
export {
  BayesianHireBrain,
  DEFAULT_BAYESIAN_HIRE_CONFIG,
} from './proactive-intelligence/bayesian-hire-brain.js';
export {
  lgamma,
  logBeta,
  betaCdf,
  betaQuantile,
} from './proactive-intelligence/beta-distribution.js';
// R18 创新波 opt-in：混合 SPRT 序贯校准门与证据门控探索系数反馈环
export {
  SprtCalibrationGate,
  DEFAULT_SPRT_COMPONENTS,
  DEFAULT_SPRT_GATE_CONFIG,
  bonferroniTypeOne,
  sprtTypeOneUpperBound,
} from './proactive-intelligence/sprt-calibration-gate.js';
export type {
  SprtComponent,
  SprtGateConfig,
  SprtDecision,
  SprtGateSnapshot,
} from './proactive-intelligence/sprt-calibration-gate.js';
export {
  EvidenceGatedExploration,
  ExplorationBudgetLedger,
  sigmaBound,
  explorationBudgetBound,
  DEFAULT_EVIDENCE_GATED_EXPLORATION_CONFIG,
} from './proactive-intelligence/evidence-gated-exploration.js';
export type {
  EvidenceGatedExplorationConfig,
  ExplorationFeedbackInputs,
  ExplorationCoefficient,
} from './proactive-intelligence/evidence-gated-exploration.js';
// R19 创新波 opt-in：联合后验 sd 探索系数与逐能力序贯雇佣审计
export {
  JointPosteriorExploration,
  JointExplorationBudgetLedger,
  sigmaJointAt,
  certifiedEnvelope,
  jointBudgetBound,
  DEFAULT_JOINT_EXPLORATION_CONFIG,
} from './proactive-intelligence/joint-posterior-exploration.js';
export type {
  JointGridComponent,
  JointExplorationConfig,
  JointFeedbackInputs,
  JointExplorationCoefficient,
  CertifiedEnvelopeFace,
  JointBudgetCertificate,
} from './proactive-intelligence/joint-posterior-exploration.js';
export {
  SequentialHiringAudit,
  DEFAULT_HIRING_AUDIT_CONFIG,
} from './proactive-intelligence/sequential-hire-audit.js';
export type {
  HiringAuditConfig,
  HireAuditCellSnapshot,
} from './proactive-intelligence/sequential-hire-audit.js';
export { ToolCapabilityPolicy } from './tools/tool-capability-policy.js';
export type {
  CapabilityKind,
  ToolCapability,
  ToolCapabilityDeclaration,
  CapabilityDecision,
} from './tools/tool-capability-policy.js';
export { GrowthSchedulerBrain } from './proactive-intelligence/brain.js';
export type { BrainState } from './proactive-intelligence/brain.js';
export { ProactiveIntelligencePlugin } from './proactive-intelligence/index.js';
export type {
  MonitorEvent,
  DecisionContext,
  Rule,
  Condition,
  Action,
  ActionExecution,
  PolicyConfig,
  Metrics,
} from './proactive-intelligence/index.js';
export type {
  BatchAgentSpec,
  BatchVCGConfig,
  BatchAllocation,
  BatchAssignment,
  BatchSettlement,
} from './core/batch-vcg-scheduler.js';

// 导出类型
export type {
  Agent,
  AgentType,
  Task,
  TaskPriority,
  TaskRequirement,
  QuantumMessage,
} from './types/quantum-types.js';
// Date 字段的入站复活帮助函数（DTO 语义见 quantum-types.ts 文件头）：
// WebSocket/HTTP 边界反序列化后 timestamp 等字段运行时是 string，
// 需要真实 Date 的消费方经此复活
export { reviveDate, reviveDateRequired } from './types/quantum-types.js';
export type { DateLike } from './types/quantum-types.js';

// CLI 入口已抽离至 src/cli.ts（08#53）：本文件是纯库出口（零进程
// 副作用——import 本模块不再携带信号监听/argv 探测面），可执行装配
// （bin / npm start）在 cli.ts。

export default QuantumMultiAgentPlatform;

// Frontier theory control plane: hypotheses remain falsifiable and separate
// from production policy until reproducible observations support promotion.
export { FrontierResearchEngine, DEFAULT_HYPOTHESES } from './research/frontier-research.js';
export type {
  FrontierTrackId,
  HypothesisStatus,
  FrontierHypothesis,
  ResearchObservation,
  HypothesisSnapshot,
  ResearchUpdate,
  ResearchExperiment,
} from './research/frontier-research.js';

export { diagnoseMixerReachability, planLocalGroverPartitions } from './core/mixer-diagnostics.js';
export type {
  MixerGraph,
  ReachabilityDiagnostics,
  LocalGroverPartition,
} from './core/mixer-diagnostics.js';

export type { OptimizationBudgetReport } from './core/solver-common.js';

export { runAdaptiveDepth, transferLayerAngles } from './core/adaptive-depth.js';
export type {
  AdaptiveDepthResources,
  AdaptiveDepthEvaluation,
  AdaptiveDepthConfig,
  AdaptiveDepthTransferMode,
  AdaptiveDepthStep,
  AdaptiveDepthResult,
} from './core/adaptive-depth.js';

export { groupInteractionAngles, expandGroupedAngles } from './core/k-interaction-angle.js';
export type { InteractionTerm, GroupedInteractionAngles } from './core/k-interaction-angle.js';

export {
  evaluateFaultTolerantGate,
  evaluateFaultTolerantEnvelope,
  validateFaultTolerantCostProfile,
  evaluateFaultTolerantModelDisagreement,
} from './core/ft-cost-gate.js';
export type {
  FaultTolerantCostProfile,
  FaultTolerantBudget,
  FaultTolerantGateDecision,
  FaultTolerantCostEnvelope,
  FaultTolerantEnvelopeDecision,
  FaultTolerantModelSnapshot,
  FaultTolerantModelDisagreement,
  DistributedFtNetworkProfile,
  DistributedFtNetworkDecision,
} from './core/ft-cost-gate.js';
export { evaluateDistributedFtNetwork } from './core/ft-cost-gate.js';

export {
  buildFaultTolerantResourceLedger,
  compareFaultTolerantResourceLedgers,
} from './research/ft-resource-ledger.js';
export type {
  CompilerResourceStage,
  FaultTolerantResourceLedger,
  FaultTolerantResourceMetric,
  FaultTolerantLedgerComparison,
} from './research/ft-resource-ledger.js';

export { evaluateFaultTolerantCycleBudget } from './research/ft-cycle-budget.js';
export { evaluateFaultTolerantPipelineBudget } from './research/ft-pipeline-budget.js';
export {
  evaluateHvecRepetition,
  evaluateHvecCorrelatedRepetition,
} from './research/hvec-repetition-model.js';
export { compareHvecSameRawBudget } from './research/hvec-same-budget.js';
export { planHvecTwoBasisPortfolio } from './research/hvec-two-basis-portfolio.js';
export type { HvecTwoBasisPortfolioRequest } from './research/hvec-two-basis-portfolio.js';
export type { HvecSameBudgetRequest } from './research/hvec-same-budget.js';
export { evaluateHvecJointEvidence } from './research/hvec-joint-estimator.js';
export type { HvecJointEvidence } from './research/hvec-joint-estimator.js';
export type {
  HvecPauliSite,
  HvecRepetitionRequest,
  HvecCorrelatedRepetitionRequest,
} from './research/hvec-repetition-model.js';
export { evaluateCommitDeadlineCohort } from './research/workload-commit-deadline.js';
export { certifyStabilizerMeasurementMenu } from './research/stabilizer-measurement-menu.js';
export { synthesizeStabilizerMenuCandidate } from './research/stabilizer-menu-synthesis.js';
export type { StabilizerMenuSynthesisRequest } from './research/stabilizer-menu-synthesis.js';
export { planStabilizerDiagonalMeasurements } from './research/stabilizer-diagonal-plan.js';
export type { StabilizerDiagonalPlanRequest } from './research/stabilizer-diagonal-plan.js';
export type { StabilizerMeasurementMenuRequest } from './research/stabilizer-measurement-menu.js';
export type { CommitDeadlineCohort } from './research/workload-commit-deadline.js';
export { evaluateCommitTraceCohort } from './research/commit-trace-cohort.js';
export type { CommitTraceCohortRequest } from './research/commit-trace-cohort.js';
export {
  digestCommitArbitrationPolicy,
  digestCommitSyndromeRecords,
  digestCommitEstimate,
  verifyCommitArbitrationTrace,
} from './research/commit-arbitration-trace.js';
export type {
  CommitArbitrationPolicy,
  CommitSyndromeRecord,
  CommitArbitrationEvent,
  CommitArbitrationRequest,
} from './research/commit-arbitration-trace.js';

export type {
  FaultTolerantPipelineBatch,
  FaultTolerantPipelineProfile,
  FaultTolerantPipelineBudget,
  FaultTolerantPipelineDecision,
} from './research/ft-pipeline-budget.js';
export type {
  FaultTolerantCycleProfile,
  FaultTolerantCycleBudget,
  FaultTolerantCycleDecision,
} from './research/ft-cycle-budget.js';

export {
  scheduleEventDrivenOperations,
  verifyEventDrivenSchedule,
  evaluateEventScheduleGap,
  eventScheduleProblemDigest,
} from './research/event-driven-scheduling.js';
export type {
  EventDrivenOperation,
  EventDrivenScheduledOperation,
  EventDrivenSchedule,
  EventDrivenScheduleVerification,
  EventScheduleResourceBound,
  EventScheduleGapEvidence,
} from './research/event-driven-scheduling.js';

export { selectDistributedExecutionPlan } from './research/distributed-scheduling.js';
export type {
  DistributedExecutionMode,
  DistributedExecutionCandidate,
  DistributedSchedulingBudget,
  DistributedObservableBudget,
  DistributedExecutionRejection,
  DistributedSchedulingDecision,
} from './research/distributed-scheduling.js';

export { estimateRoutingSwapLowerBound, evaluateRoutingSwapGap } from './research/routing-cost.js';
export type {
  RoutingCostMapping,
  RoutingCostOperation,
  RoutingCostEstimate,
  RoutingSwapGap,
} from './research/routing-cost.js';

export { validateControlFlowReconciliation } from './research/dynamic-routing.js';
export type {
  DynamicPathMappingEntry,
  DynamicPathMapping,
  ControlFlowBoundary,
  ControlFlowReconciliationValidation,
} from './research/dynamic-routing.js';

export {
  validateQuantumProvenance,
  compareQuantumProvenance,
  compareQuantumArtifactIdentity,
} from './research/quantum-provenance.js';
export type {
  QuantumEvidenceOrigin,
  QuantumProvenanceRecord,
  QuantumProvenanceComparison,
} from './research/quantum-provenance.js';

export {
  improveJobShopSchedule,
  propagateJobShopWindows,
  validateJobShopSchedule,
} from './core/job-shop-windows.js';
export type {
  JobShopImprovement,
  JobShopOperation,
  JobShopProposal,
  JobShopStartWindow,
  JobShopWindows,
} from './core/job-shop-windows.js';

export {
  compareCategoricalDistributions,
  compareCategoricalFixtureSuite,
  compareCategoricalSamples,
  compareCategoricalUnderRelabeling,
  compareSchedulingCompilers,
  evaluateDifferentialExecutionGate,
  evaluateCompilerPassContract,
  validateQubitRoutingCertificate,
} from './research/compiler-ablation.js';
export type {
  CategoricalDistributionComparison,
  CategoricalFixtureSuiteComparison,
  CategoricalSampleComparison,
  CompilerMetricKey,
  CompilerPassContractDecision,
  SchedulingCompilerFinding,
  SchedulingCompilerMetrics,
  SchedulingCompilerRun,
  SchedulingCompilerStrategy,
  SchedulingSemanticSample,
  DifferentialExecutionProfile,
  DifferentialExecutionBudget,
  DifferentialExecutionDecision,
  QubitRoutingMapEntry,
  RoutedTwoQubitOperation,
  QubitRoutingCertificate,
  QubitRoutingValidation,
} from './research/compiler-ablation.js';

export {
  evaluateObservableErrorBudget,
  estimateBoundedObservable,
  selectObservableResourcePlan,
} from './research/observable-error-budget.js';
export type {
  ObservableErrorKind,
  ObservableErrorEvidence,
  ObservableErrorContribution,
  ObservableErrorProfile,
  SignedObservableSampling,
  BoundedObservableSample,
  BoundedObservableEstimate,
  ObservableErrorBudget,
  ObservableErrorDecision,
  ObservableResourceCandidate,
  ObservableResourceFinding,
  ObservableResourcePlanDecision,
} from './research/observable-error-budget.js';

export { estimateMagicProxy, estimateAnticommutingMagicWitness } from './research/magic-proxy.js';
export type {
  MagicProxyEstimate,
  AnticommutingMagicWitness,
  PauliMeasurementCounts,
} from './research/magic-proxy.js';

export { decideHybridRefinement } from './core/hybrid-refinement-gate.js';
export type {
  RefinementGateConfig,
  RefinementGateDecision,
  RefinementGateInput,
} from './core/hybrid-refinement-gate.js';

export { evaluatePenaltySchedule } from './core/penalty-schedule.js';
export type { PenaltySchedule, PenaltySchedulePoint } from './core/penalty-schedule.js';

export { summarizePenaltyTransfer } from './research/penalty-transfer.js';
export type {
  PenaltyTransferObservation,
  PenaltyTransferSummary,
} from './research/penalty-transfer.js';

export { certifyCssDiagonalAction } from './research/css-diagonal-certificate.js';
export type {
  CssDiagonalPhaseTerm,
  CssDiagonalCertificateRequest,
  CssDiagonalCertificate,
} from './research/css-diagonal-certificate.js';

export { reduceAffineZPhases } from './research/affine-z-phase.js';
export type {
  AffineZSupport,
  AffineZPhaseTerm,
  AffineZPhaseBudget,
  AffineZPhaseReduction,
} from './research/affine-z-phase.js';

export { classifyAffineZStabilizerAction } from './research/affine-z-stabilizer.js';
export type { AffineZStabilizerCertificate } from './research/affine-z-stabilizer.js';

export {
  certifyPureStabilizerAffineSupport,
  classifyStabilizerTableauZAction,
} from './research/stabilizer-affine-tableau.js';
export type {
  SignedStabilizerGenerator,
  PureStabilizerAffineCertificate,
} from './research/stabilizer-affine-tableau.js';

export {
  evaluateAffineZStabilizerPurity,
  evaluateStabilizerTableauZPurity,
} from './research/affine-z-stabilizer-purity.js';
export type {
  AffineZPurityBudget,
  AffineZPurityPlan,
  ExactStabilizerPurity,
  AffineZPurityResult,
} from './research/affine-z-stabilizer-purity.js';

export { boundPauliStabilizerPurity } from './research/pauli-purity-interval.js';
export type {
  ContextPauliCounts,
  PauliPurityIntervalRequest,
  PauliPurityInterval,
} from './research/pauli-purity-interval.js';

export {
  fuseExactPauliPhases,
  fuseCommutingPauliPhases,
  verifyPhaseRewrite,
} from './research/exact-phase-rewrite.js';
export type {
  PauliTerm,
  ExactPhaseRotation,
  OpaquePhaseOperation,
  PhaseOperation,
  PhaseRewriteStep,
  PhaseRewrite,
  CommutingPhaseRewrite,
} from './research/exact-phase-rewrite.js';

export { planPhaseCommunicationSchedule } from './research/phase-communication-schedule.js';
export type {
  PhaseCommunicationTiming,
  PhaseCommunicationRequest,
  PhaseCommunicationSchedule,
  PhaseCommunicationPlan,
} from './research/phase-communication-schedule.js';

export { verifyDynamicDecoderTrace } from './research/dynamic-decoder-trace.js';
export type {
  DecoderControlTransition,
  DecoderControlNode,
  DynamicDecoderProgram,
  DynamicDecoderEvent,
  DynamicDecoderTraceBudget,
  DynamicDecoderViolationReason,
  DynamicDecoderTraceDecision,
} from './research/dynamic-decoder-trace.js';

export { composeDetectorModel } from './research/composed-detector-model.js';
export type {
  DetectorFaultProbability,
  DetectorFaultFragment,
  DetectorComponentIdentity,
  DetectorComponent,
  ComposedDetectorModelRequest,
  ExactDetectorMechanism,
  ComposedDetectorModel,
} from './research/composed-detector-model.js';

export { evaluateNativeGateBreakEven } from './research/native-gate-break-even.js';
export type {
  LogicalFailureArm,
  NativeGateBreakEvenStudy,
  LogicalFailureInterval,
  NativeGateBreakEvenFinding,
  NativeGateBreakEvenDecision,
} from './research/native-gate-break-even.js';

export { analyzeJointErasurePauliChannel } from './research/joint-erasure-pauli-channel.js';
export type {
  JointPauliSite,
  JointPauliSiteMarginal,
  JointErasurePauliOutcome,
  JointErasurePauliRequest,
  ExactProbabilityRecord,
  JointErasurePauliReport,
} from './research/joint-erasure-pauli-channel.js';

export { certifyCssHadamardPermutation } from './research/css-hadamard-permutation.js';
export type {
  CssLogicalBasis,
  CssHadamardPermutationRequest,
  CssHadamardPermutationCertificate,
} from './research/css-hadamard-permutation.js';

export { boundSingleToneEnergyGap } from './research/single-tone-gap.js';
export type {
  QuadratureShotCounts,
  ComplexShotSample,
  SingleToneTimePair,
  SingleToneGapRequest,
  SingleToneGapReport,
} from './research/single-tone-gap.js';

export { optimizeSpectralLinearFilter } from './research/spectral-linear-filter.js';
export type {
  SpectralEnergyWeight,
  SpectralLinearFilterResult,
} from './research/spectral-linear-filter.js';

export { planAdaptiveSpectralFilter } from './research/spectral-root-adaptation.js';
export type {
  SpectralRootAdaptationRequest,
  SpectralRootUpdate,
  SpectralRootAdaptationReport,
} from './research/spectral-root-adaptation.js';

export { solveExactEventSchedule } from './research/exact-event-scheduling.js';
export type {
  ExactEventSchedulingRequest,
  ExactEventSchedulingReport,
} from './research/exact-event-scheduling.js';

export {
  evaluateQubitBuresRate,
  evaluateQubitBuresTrajectory,
} from './research/qubit-bures-trajectory.js';
export type {
  BlochVector,
  QubitBuresRate,
  QubitTrajectoryPoint,
  QubitBuresTrajectoryReport,
} from './research/qubit-bures-trajectory.js';

export { evaluateDiagonalBuresRate } from './research/diagonal-bures-rate.js';
export type { DiagonalBuresRateReport } from './research/diagonal-bures-rate.js';

export { evaluateLossExclusivityFactor } from './research/loss-exclusivity-factor.js';
export type {
  LossEnvelopeClass,
  LossMechanismEvidence,
  LossExclusivityRequest,
  LossBitMessage,
  LossExclusivityReport,
} from './research/loss-exclusivity-factor.js';

export { deriveDelayedLossPriors } from './research/delayed-loss-priors.js';
export type {
  RationalHazard,
  LossTimeHazard,
  DelayedLossPriorRequest,
  DelayedLossClassPrior,
  DelayedLossPriorReport,
} from './research/delayed-loss-priors.js';

export { evaluateExactLossSyndrome } from './research/exact-loss-syndrome.js';
export type {
  LossPosteriorMechanism,
  ExactLossPosteriorClass,
  ExactLossPosteriorFlag,
  ExactLossSyndromeRequest,
  ExactLossSyndromeReport,
} from './research/exact-loss-syndrome.js';

export {
  digestRevocableDecoderRound,
  verifyRevocableDecoderTrace,
} from './research/revocable-decoder-trace.js';
export type {
  DecoderHardDecision,
  RevocableDecoderCheck,
  RevocableDecoderEvent,
  RevocableDecoderTraceRequest,
  RevocableDecoderTraceReport,
} from './research/revocable-decoder-trace.js';

export { compareEventQuantumSchedule } from './research/event-quantum-comparison.js';
export type {
  EventQuantumComparisonRequest,
  EventQuantumComparisonReport,
} from './research/event-quantum-comparison.js';

export { verifyEventMilpBaseline } from './research/event-milp-evidence.js';
export type {
  EventMilpArtifact,
  VerifiedEventMilpEvidence,
} from './research/event-milp-evidence.js';

export { evaluateLossDecoderDecision } from './research/exact-decoder-decision.js';
export type {
  LossDecoderPrediction,
  LossDecoderDecisionReport,
} from './research/exact-decoder-decision.js';

export { evaluateTreeLossBeliefs } from './research/tree-loss-belief.js';
export type {
  TreeBinaryVariable,
  TreeBinaryFactor,
  TreeLossBeliefRequest,
  TreeLossBeliefReport,
} from './research/tree-loss-belief.js';

export { evaluateMergedLossForest } from './research/merged-loss-forest.js';
export type { MergedLossForestReport } from './research/merged-loss-forest.js';

export { evaluatePatchNoiseIdentifiability } from './research/patch-noise-identifiability.js';
export type {
  PatchNoiseMechanism,
  NoiseIdentificationPatch,
  PatchNoiseIdentifiabilityRequest,
  PatchNoiseIdentifiabilityReport,
} from './research/patch-noise-identifiability.js';

export { boundPatchNoiseMoments } from './research/patch-noise-moments.js';
export type {
  PatchSyndromeCount,
  PatchNoiseMomentRequest,
  PatchNoiseMomentReport,
} from './research/patch-noise-moments.js';

export { boundPatchNoiseParameters } from './research/patch-noise-parameter-bounds.js';
export type {
  PatchNoiseObservation,
  PatchNoiseParameterBoundsRequest,
  PatchNoiseParameterInterval,
  PatchNoiseParameterBoundsReport,
} from './research/patch-noise-parameter-bounds.js';

export { evaluateSpectralBanditProfile } from './research/spectral-bandit-profile.js';
export type {
  SpectralBand,
  SpectralBanditRequest,
  SpectralBanditProfile,
  LogScalingInterval,
} from './research/spectral-bandit-profile.js';

export { evaluatePhaseOraclePrecision } from './research/phase-oracle-precision-ledger.js';
export type {
  PhaseOracleCallKind,
  PhaseOracleCallBudget,
  PhaseOracleStage,
  PhaseOraclePrecisionRequest,
  PhaseOraclePrecisionReport,
} from './research/phase-oracle-precision-ledger.js';

export { evaluatePauliFoldingStudy } from './research/pauli-folding-study.js';
export type {
  FoldingPauliFault,
  FoldingNoisePlacement,
  FoldingPauliRotation,
  FoldingObservable,
  PauliFoldingRequest,
  PauliFoldingObservableReport,
  PauliFoldingReport,
} from './research/pauli-folding-study.js';

export { evaluateRichardsonGroupBudget } from './research/richardson-group-budget.js';
export type {
  WeightedPopulationOutcome,
  RichardsonGroupedPopulation,
  RichardsonGroupBudgetRequest,
  GroupShotAllocation,
  GroupBudgetError,
  GroupBudgetProtocol,
  RichardsonGroupBudgetReport,
} from './research/richardson-group-budget.js';

export { evaluateKernelGeometry } from './research/kernel-geometry.js';
export type {
  KernelGeometryPoint,
  KernelGeometryRequest,
  KernelGeometryReport,
} from './research/kernel-geometry.js';

export { auditFrozenBandwidthSweep } from './research/frozen-bandwidth-audit.js';
export type {
  BandwidthSplit,
  BandwidthScore,
  FrozenBandwidthModel,
  FrozenBandwidthAuditRequest,
  FrozenBandwidthAuditReport,
} from './research/frozen-bandwidth-audit.js';

export {
  prepareAssignmentQuboMilp,
  evaluateAssignmentQuboBits,
  verifyAssignmentQuboMilp,
} from './research/assignment-qubo-milp-evidence.js';
export type {
  QuboPairCoefficient,
  AssignmentQuboMilpModel,
  AssignmentQuboMilpArtifact,
  AssignmentQuboBitWitness,
  AssignmentQuboWitnessReport,
} from './research/assignment-qubo-milp-evidence.js';

export { liftCoarseSlotSchedule, verifyCoarseSlotLift } from './research/coarse-slot-lift.js';
export type {
  FineSlotTask,
  CoarseSlotBucket,
  CoarseSlotAllocation,
  CoarseSlotLiftRequest,
  FineSlotAssignment,
  CoarseSlotCutWitness,
  CoarseSlotLiftReport,
} from './research/coarse-slot-lift.js';
export { evaluateAssignmentPenaltyEnvelope } from './research/assignment-penalty-envelope.js';
export type {
  PenaltyViolationClass,
  ExactUniformPenaltyThreshold,
  AssignmentPenaltyEnvelopeReport,
} from './research/assignment-penalty-envelope.js';

export {
  verifyPauliGeneratorCircuits,
  selectVerifiedPauliCompilerCandidate,
} from './research/pauli-generator-verifier.js';
export type {
  RationalPauliRotation,
  CliffordTPauliRotation,
  PauliVerificationRotation,
  PauliGeneratorVerificationRequest,
  PauliGeneratorMismatch,
  PauliGeneratorVerificationReport,
  PauliCompilerCandidate,
  PauliCompilerSelectionRequest,
  PauliCompilerCandidateDecision,
  PauliCompilerSelectionReport,
} from './research/pauli-generator-verifier.js';
export {
  scheduleMagicRotationBatches,
  verifyMagicRotationBatches,
} from './research/magic-batch-schedule.js';
export type {
  MagicRotation,
  MagicBatchScheduleRequest,
  MagicRotationBatch,
  MagicBatchScheduleReport,
} from './research/magic-batch-schedule.js';

export {
  restructureCommutingPpm,
  verifyPpmRestructure,
  decodePpmOriginalOutcomes,
} from './research/ppm-restructure.js';
export type {
  SignedMeasurementPauli,
  PpmRowOperation,
  PpmRestructureRequest,
  PpmRestructureReport,
} from './research/ppm-restructure.js';
export { evaluateMagicCanonicalizationBudget } from './research/magic-canonicalization-budget.js';
export type {
  MagicCanonicalizationRequest,
  MagicCanonicalizationReport,
} from './research/magic-canonicalization-budget.js';

export {
  certifyParityHamiltonian,
  evaluateParityShotEvidence,
  simulateParityLrQaoa,
  parityLrQaoaProtocolDigest,
  rankParityBenchmark,
  planParityRankingShots,
  scheduleParityAncillaBatches,
  verifyParityAncillaBatches,
} from './research/parity-hamiltonian-benchmark.js';
export type {
  ParityHamiltonianTerm,
  ParityHamiltonianRequest,
  ParityHamiltonianReference,
  ParityShotHistogramArtifact,
  ParityShotEvidence,
  ParityLrQaoaRequest,
  ParityLrQaoaReport,
  ParityRankedArtifact,
  ParityBenchmarkRanking,
  ParityAncillaScheduleRequest,
  ParityAncillaBatch,
  ParityAncillaScheduleReport,
} from './research/parity-hamiltonian-benchmark.js';

export {
  summarizeAssignmentQuboUniformMoments,
  certifyAssignmentQuboScaleTransport,
} from './research/qubo-scale-transport.js';
export type {
  AssignmentQuboUniformMoments,
  QuboRawAngleTransfer,
  QuboScaleTransportReport,
} from './research/qubo-scale-transport.js';

export { optimizeBudgetedVariational } from './research/budgeted-variational-optimizer.js';
export type {
  BudgetedVariationalMethod,
  VariationalParameterBound,
  BudgetedVariationalRequest,
  VariationalObjectiveCall,
  VariationalObjectiveMeasurement,
  VariationalEvaluationRecord,
  VariationalHeldOutEvidence,
  BudgetedVariationalReport,
  VariationalObjectiveEvaluator,
} from './research/budgeted-variational-optimizer.js';

export { optimizeAssignmentQaoaBudgeted } from './research/budgeted-assignment-qaoa.js';
export type {
  BudgetedAssignmentQaoaRequest,
  ObservedBudgetedAssignment,
  BudgetedAssignmentQaoaReport,
} from './research/budgeted-assignment-qaoa.js';

export {
  certifyAssignmentQualityTarget,
  evaluateAssignmentShotSolution,
  evaluateBudgetedAssignmentShotSolution,
} from './research/assignment-shot-solution.js';
export type {
  AssignmentQualityTargetRequest,
  AssignmentQualityTarget,
  AssignmentTargetShotArtifact,
  AssignmentSolutionCostProfile,
  AssignmentSolutionCostEstimate,
  AssignmentShotSolutionReport,
} from './research/assignment-shot-solution.js';

export { planSharedMeasurementBudget } from './research/shared-measurement-budget.js';
export type {
  MeasurementStreamForecast,
  MeasurementRecipeForecast,
  MeasurementGroupForecast,
  SharedMeasurementBudgetRequest,
  SharedMeasurementPlan,
  SharedMeasurementBudgetReport,
} from './research/shared-measurement-budget.js';

export {
  fixedCnotOperations,
  verifyFixedCnotLayers,
  rescheduleFixedCnotCircuit,
} from './research/fixed-cnot-rescheduling.js';
export type {
  CnotGate,
  FixedCnotCircuit,
  CnotLayerCertificate,
  FixedCnotReschedulingReport,
} from './research/fixed-cnot-rescheduling.js';

export {
  planSineWindowDegree,
  evaluateCappedResidualBudget,
  verifySineWindowResourceLedger,
} from './research/sine-window-qpe-ledger.js';
export type {
  SineWindowEnergyContext,
  SineWindowDegreePlan,
  CappedResidualBudgetRequest,
  QpeTCountGroup,
  SineWindowResourceRequest,
} from './research/sine-window-qpe-ledger.js';

export {
  fitCzTemporalModel,
  planCzTemporalCorrection,
  evaluateCzTemporalHeldout,
} from './research/cz-temporal-context.js';
export type {
  CzPhaseObservation,
  CzTemporalCalibration,
  CzTemporalModel,
  CzTemporalCorrectionPlan,
  CzTemporalHeldoutObservation,
} from './research/cz-temporal-context.js';

export {
  buildDiagonalStitchGraph,
  certifyCwsGraphDistance,
  verifyCwsLogicalWitness,
} from './research/cws-graph-distance.js';
export type {
  CwsGraphCode,
  CwsLogicalWitness,
  CwsSectorDistance,
  CwsDistanceReport,
  DiagonalStitchGate,
} from './research/cws-graph-distance.js';

export {
  verifyCapacityAssignmentDual,
  verifyCapacityAdmissionExtension,
} from './research/capacity-assignment-dual-proof.js';
export type {
  CapacityAssignmentModel,
  CapacityAssignmentPrimalDualWitness,
  CapacityAssignmentDualProof,
} from './research/capacity-assignment-dual-proof.js';

export {
  evaluateQuantumRecordChain,
  evaluateQuantumRecordCuts,
} from './research/quantum-record-leakage.js';
export type {
  GaussianIntegerEntry,
  RecordKrausOperator,
  RecordChannel,
  QuantumRecordModel,
  ExactRecordFraction,
} from './research/quantum-record-leakage.js';

export {
  evaluateSymmetryDistance,
  compareSymmetryErrorBudget,
} from './research/symmetry-diamond-floor.js';
export type {
  DiagonalPhaseTerm,
  SymmetryRestrictedTarget,
} from './research/symmetry-diamond-floor.js';

export {
  certifyGaussianHierarchyNormalForm,
  testGaussianHierarchyCompatibility,
} from './research/gaussian-hierarchy.js';
export type {
  SignedMajoranaPermutation,
  GaussianHierarchyNormalForm,
  GaussianHierarchyCertificate,
  GaussianHierarchyMembershipRequest,
  GaussianHierarchyMembershipResult,
} from './research/gaussian-hierarchy.js';

export {
  certifyBuresResidualWitness,
  findCertifiedBuresWitness,
} from './research/bures-residual-certificate.js';
export type {
  RationalSymmetricMatrix,
  BuresResidualWitness,
  BuresWitnessSearchRequest,
} from './research/bures-residual-certificate.js';

export { compareRepetitionMeasurementOverhead } from './research/repetition-measurement-overhead.js';
export type {
  RepetitionNoiseProbability,
  RepetitionMeasurementRequest,
} from './research/repetition-measurement-overhead.js';

export {
  searchRepetitionLayout,
  verifyRepetitionLayout,
  verifyRepetitionCompiledCzWorkload,
} from './research/repetition-layout.js';
export type {
  RepetitionLayoutQubit,
  RepetitionLayoutCoupler,
  RepetitionLayoutModel,
  RepetitionLayoutSearch,
  RepetitionCompiledCzTrace,
} from './research/repetition-layout.js';

export {
  evaluateRepetitionLayoutRisk,
  diagnoseRepetitionTerminalDependence,
} from './research/repetition-layout-risk.js';
export type {
  RepetitionLayoutRiskRequest,
  RepetitionTerminalHistogram,
} from './research/repetition-layout-risk.js';

export { testRepetitionTerminalIndependence } from './research/repetition-layout-risk.js';
export type {
  RepetitionHistogramBatch,
  RepetitionDependenceTest,
} from './research/repetition-layout-risk.js';

export { evaluateSyndromeCutCost } from './research/syndrome-cut-cost.js';
export type { SyndromeCutModel, SyndromeCutRequest } from './research/syndrome-cut-cost.js';
export { evaluateSyndromeWeightedCutBound } from './research/syndrome-weighted-cut.js';
export type { SyndromeWeightedCutRequest } from './research/syndrome-weighted-cut.js';
export { evaluateSyndromeSpacetimeCuts } from './research/syndrome-spacetime-cut.js';
export type { SyndromeSpacetimeCutRequest } from './research/syndrome-spacetime-cut.js';

export { evaluateCssModuleErasures } from './research/css-module-erasure.js';
export type { CssModuleCode, CssModuleErasureRequest } from './research/css-module-erasure.js';

export { buildTwistedBicycleCode } from './research/twisted-bicycle.js';
export type { LaurentMonomial, TwistedBicycleRequest } from './research/twisted-bicycle.js';

export { compileDartTileCode } from './research/dart-tile-code.js';
export type {
  TileDart,
  TilePosition,
  DartOperator,
  TilePolynomialTerm,
  DartTileCodeRequest,
} from './research/dart-tile-code.js';

export { certifyCssDistance } from './research/css-distance.js';
export type { CssDistanceRequest } from './research/css-distance.js';

export { compileConditionalCorrectionSinking } from './research/conditional-correction-sinking.js';
export type {
  QSinkGateKind,
  QSinkOperation,
  QSinkEvidence,
  QSinkRequest,
} from './research/conditional-correction-sinking.js';

export { planTimedStabilizerMeasurements } from './research/stabilizer-timed-measurement.js';
export type { TimedStabilizerMeasurementRequest } from './research/stabilizer-timed-measurement.js';

export {
  freezePooledStabilizerSchedule,
  evaluatePooledStabilizerVariance,
} from './research/stabilizer-pooled-variance.js';
export type {
  PooledStabilizerSchedule,
  PooledStabilizerEvaluation,
} from './research/stabilizer-pooled-variance.js';

export {
  planCenteredQuboWarmStart,
  planCenteredAssignmentWarmStart,
} from './research/centered-qubo.js';
export type { CenteredQuboWarmStartRequest } from './research/centered-qubo.js';
export { certifyQuboMinorEmbedding } from './research/decoembedder-minor.js';
export type { QuboMinorEmbeddingRequest } from './research/decoembedder-minor.js';

export { encodeSapiQpIsing, decodeSapiQpIsingAnswer } from './core/qpu/sapi-qp-codec.js';
export type { SapiQpTopology, SapiQpEncodingRequest } from './core/qpu/sapi-qp-codec.js';

export {
  compileMinorEmbeddedIsing,
  decodeAlignedMinorIsingSample,
} from './core/qpu/minor-embedding-ising.js';
export type { EmbeddedIsingRequest } from './core/qpu/minor-embedding-ising.js';
export { prepareExactSapiRange } from './core/qpu/sapi-ising-range.js';
export type { SapiIsingRangeRequest } from './core/qpu/sapi-ising-range.js';

export {
  serializeSapiSpinBqm,
  decodeSapiSpinBqmAnswer,
  planSapiBqmMultipart,
} from './core/qpu/sapi-bqm-codec.js';
export type { SapiBqmIsingModel } from './core/qpu/sapi-bqm-codec.js';

export { SapiHybridBqmBackend } from './core/qpu/sapi-hybrid-bqm-backend.js';
export type { SapiHybridBqmConfig } from './core/qpu/sapi-hybrid-bqm-backend.js';

export { MinorEmbeddedDWaveBackend } from './core/qpu/minor-embedded-dwave-backend.js';
export type { MinorEmbeddedDWaveConfig } from './core/qpu/minor-embedded-dwave-backend.js';

export {
  lowerBoundTriorthogonalLength,
  certifyTriorthogonalMatrix,
} from './research/triorthogonal-length.js';
export type {
  TriorthogonalLengthRequest,
  TriorthogonalMatrixRequest,
} from './research/triorthogonal-length.js';
export { certifyBinaryLinearRedundancy } from './research/classical-redundancy.js';
export type { BinaryRedundancyRequest } from './research/classical-redundancy.js';
export { evaluateTriorthogonalDistillation } from './research/triorthogonal-distillation.js';
export type { TriorthogonalDistillationRequest } from './research/triorthogonal-distillation.js';
export { certifyDaviesMirror } from './research/davies-mirror.js';
export type { DaviesMirrorRequest } from './research/davies-mirror.js';

export { optimizeDqiSignMask } from './research/dqi-sign-mask.js';
export type { DqiSignMaskRequest } from './research/dqi-sign-mask.js';

export { certifyHgpDaviesGap } from './research/hgp-davies-gap.js';
export type { HgpDaviesRequest } from './research/hgp-davies-gap.js';
export { planDqiGroupingCost } from './research/dqi-grouping-cost.js';
export type { DqiGroupingCostRequest } from './research/dqi-grouping-cost.js';
export { evaluateCorrelatedDistillation } from './research/correlated-distillation.js';
export type { CorrelatedDistillationRequest } from './research/correlated-distillation.js';

export { certifyIsingPairOrdering } from './core/qpu/ising-order-envelope.js';
export type {
  IsingCoefficientEnvelope,
  IsingOrderingRequest,
} from './core/qpu/ising-order-envelope.js';

export { certifyGraphRegionalPurity } from './research/graph-regional-purity.js';
export type { RegionalPurityGeometry } from './research/graph-regional-purity.js';
export { evolveDiracGrid } from './research/dirac-grid.js';
export type { DiracGridRequest } from './research/dirac-grid.js';

export {
  certifyCanonicalGridCut,
  sumCanonicalGridHistories,
} from './research/canonical-grid-cut.js';
export type { CanonicalGridCutRequest, ListedGridHistory } from './research/canonical-grid-cut.js';

export {
  certifyOracleBlockCode,
  optimalUniformOracleGateTree,
  traceBalancedOracleComposition,
} from './research/random-oracle-code-gate.js';
export type { OracleCodeGateRequest } from './research/random-oracle-code-gate.js';

export { evolveBregmanDiracSchedule } from './research/bregman-dirac-schedule.js';
export type {
  BregmanDiracSchedule,
  BregmanScalingSample,
} from './research/bregman-dirac-schedule.js';

export {
  solveDyadicModularSystem,
  minimizeDyadicSupport,
} from './research/dyadic-modular-solve.js';
export type { DyadicModularRequest } from './research/dyadic-modular-solve.js';

export {
  certifyCssSparseDiagonalAction,
  synthesizeCssSparseDiagonalAction,
} from './research/css-sparse-diagonal-certificate.js';
export type {
  CssSparseDiagonalRequest,
  CssDiagonalSynthesisRequest,
} from './research/css-sparse-diagonal-certificate.js';

export {
  certifyGraphCutEntanglement,
  optimizeGraphStateCut,
} from './research/graph-cut-entanglement.js';
export type { GraphCutRequest } from './research/graph-cut-entanglement.js';

export { certifyGraphBellCutCapacity } from './research/graph-bell-cut-capacity.js';
export type { GraphBellCutCapacityRequest } from './research/graph-bell-cut-capacity.js';

export {
  optimizeGraphEdgeBellRouting,
  verifyGraphEdgeBellRoutingWitness,
} from './research/graph-edge-bell-routing.js';
export type {
  GraphEdgeBellRoutingRequest,
  GraphEdgeBellRoutingWitness,
} from './research/graph-edge-bell-routing.js';

export { certifyFreshBellBatch, optimizeFreshBellBatch } from './research/fresh-bell-batch.js';
export type { FreshBellBatchRequest } from './research/fresh-bell-batch.js';

export { certifyGraphDephasingNegativity } from './research/graph-dephasing-negativity.js';
export type { GraphDephasingNegativityRequest } from './research/graph-dephasing-negativity.js';

export {
  certifyGraphCorrelatedNegativity,
  certifyGraphPauliNegativity,
} from './research/graph-correlated-negativity.js';
export type { GraphCorrelatedNegativityRequest } from './research/graph-correlated-negativity.js';

export { expandSymmetryCorrectedDiagonals } from './research/symmetry-diagonal-expansion.js';

export {
  optimizeIqpOrthogonalGibbs,
  optimizeIqpGibbsCoordinates,
} from './research/iqp-orthogonal-gibbs.js';
export type {
  IqpOrthogonalGibbsRequest,
  IqpGibbsCoordinate,
} from './research/iqp-orthogonal-gibbs.js';

export { evaluateIqpProductEnergy } from './research/iqp-product-energy.js';
export type { IqpProductEnergyRequest } from './research/iqp-product-energy.js';

export {
  estimateIqpAutoregressiveFreeEnergy,
  iqpAutoregressiveLogProbability,
  fitIqpAutoregressiveReference,
} from './research/iqp-autoregressive-free-energy.js';
export type {
  IqpAutoregressiveModel,
  IqpAutoregressiveFreeEnergyRequest,
  IqpAutoregressiveFitRequest,
} from './research/iqp-autoregressive-free-energy.js';

export { certifyPauliChannelDiamond } from './research/pauli-channel-diamond.js';
export type { PauliMixture, PauliDiamondRequest } from './research/pauli-channel-diamond.js';

export { reconstructSpectralGradientKernel } from './research/spectral-gradient-kernel.js';
export type {
  SpectralGradientProbe,
  SpectralGradientKernelRequest,
} from './research/spectral-gradient-kernel.js';

export { certifyLocalBracketSigns } from './research/local-bracket-sign-certificate.js';
export type { LocalBracketSignRequest } from './research/local-bracket-sign-certificate.js';

export { evaluateRestrictedObservableWitness } from './research/restricted-observable-witness.js';
export type { RestrictedObservableWitnessRequest } from './research/restricted-observable-witness.js';

export { evaluateFtLocationRisk } from './research/ft-location-risk-envelope.js';
export type {
  FtRiskLocationGroup,
  FtLocationRiskRequest,
} from './research/ft-location-risk-envelope.js';

export { synthesizeExactCnotDepth, verifyCnotDepthWitness } from './research/exact-cnot-depth.js';
export type { ExactCnotDepthRequest, CnotArc } from './research/exact-cnot-depth.js';

export {
  evaluateHypergraphKernel,
  fitHypergraphBandwidthReference,
} from './research/hypergraph-kernel-span.js';
export type {
  HypergraphPhaseEdge,
  HypergraphKernelRequest,
  HypergraphBandwidthFitRequest,
} from './research/hypergraph-kernel-span.js';

export { evaluateRandomCircuitPauliSupport } from './research/random-circuit-pauli-support.js';
export type { RandomCircuitPauliSupportRequest } from './research/random-circuit-pauli-support.js';

export { certifyQubitRelativeDesign } from './research/qubit-relative-design.js';
export type {
  RationalQubitUnitary,
  QubitRelativeDesignRequest,
} from './research/qubit-relative-design.js';

export {
  certifyStabilizerPseudostate,
  correctToStabilizerPositive,
} from './research/stabilizer-pseudostate.js';
export type { StabilizerPseudostateRequest } from './research/stabilizer-pseudostate.js';

export { evaluatePauliScoreTrialBudget } from './research/pauli-score-trial-budget.js';
export type { PauliScoreTrialBudgetRequest } from './research/pauli-score-trial-budget.js';

export {
  evaluateBinaryMarkovEntropy,
  evaluateToeplitzMarkovProjection,
} from './research/markov-bit-source.js';
export type {
  BinaryProbability,
  BinaryMarkovTransition,
  BinaryMarkovRequest,
  ToeplitzMarkovRequest,
} from './research/markov-bit-source.js';

export { evaluatePairedFermionNegativity } from './research/paired-fermion-negativity.js';
export type {
  PairedFermionComponent,
  PairedFermionNegativityRequest,
} from './research/paired-fermion-negativity.js';

export { certifyBathInterferenceObservability } from './research/bath-interference-observability.js';
export type { BathInterferenceRequest } from './research/bath-interference-observability.js';

export { evaluateBathDephasingVisibility } from './research/bath-dephasing-visibility.js';
export type { BathDephasingRequest } from './research/bath-dephasing-visibility.js';

export {
  synthesizeDirectedCnotHeuristic,
  verifyDirectedCnotHeuristicWitness,
} from './research/directed-cnot-heuristic.js';
export type { DirectedCnotHeuristicRequest } from './research/directed-cnot-heuristic.js';

export { evaluateBogoliubovPositiveGeometry } from './research/bogoliubov-positive-geometry.js';
export type { BogoliubovGeometryRequest } from './research/bogoliubov-positive-geometry.js';

export {
  evaluateWernerFiniteBell,
  certifyWernerFiniteLocalMixture,
} from './research/werner-finite-bell.js';
export type {
  RationalBlochEffect,
  WernerFiniteMeasurement,
  WernerFiniteBellRequest,
  WernerFiniteLocalMixtureRequest,
} from './research/werner-finite-bell.js';

export { certifyGroverAmplitudeConfidence } from './research/grover-amplitude-confidence.js';
export type { GroverAmplitudeConfidenceRequest } from './research/grover-amplitude-confidence.js';

export { scheduleGroverParallelQueries } from './research/grover-parallel-query-schedule.js';
export type { GroverParallelScheduleRequest } from './research/grover-parallel-query-schedule.js';

export { certifyMbloEasiness } from './research/mblo-easiness-certificate.js';
export type { MbloEasinessRequest } from './research/mblo-easiness-certificate.js';

export { evaluateGaussianDisplacementEvidence } from './research/gaussian-displacement-evidence.js';
export type { GaussianDisplacementEvidenceRequest } from './research/gaussian-displacement-evidence.js';

export { evaluateInjectiveReadoutRetention } from './core/qpu/injective-readout-retention.js';
export type { InjectiveReadoutRetentionRequest } from './core/qpu/injective-readout-retention.js';

export { evaluateAncillaFrequencyBell } from './research/ancilla-frequency-bell.js';
export type {
  AncillaFrequencyProbability,
  AncillaFrequencySetting,
  AncillaFrequencyBellRequest,
} from './research/ancilla-frequency-bell.js';

export { evaluateDirectedCnotResourceSchedule } from './research/directed-cnot-resource-schedule.js';
export type { DirectedCnotResourceScheduleRequest } from './research/directed-cnot-resource-schedule.js';

export { inferUniformLegalReadoutPosterior } from './core/qpu/uniform-legal-readout-posterior.js';
export type { UniformLegalReadoutOptions } from './core/qpu/uniform-legal-readout-posterior.js';

export { evaluatePhotonicPassageBudget } from './research/photonic-passage-budget.js';
export type {
  PhotonicPassageBudgetRequest,
  PassageProbability,
  PassageInterval,
} from './research/photonic-passage-budget.js';

export { evaluateTimeBinFusionEvidence } from './research/time-bin-fusion-evidence.js';
export type {
  TimeBinFusionRequest,
  TimeBinFusionMode,
  FusionProbability,
} from './research/time-bin-fusion-evidence.js';

export { inferSharedCalibrationPosterior } from './core/qpu/shared-calibration-posterior.js';
export type { CalibrationPosteriorRequest } from './core/qpu/shared-calibration-posterior.js';

export { certifyGaussianReplicaPositivity } from './research/gaussian-replica-positivity.js';
export type {
  GaussianReplicaPositivityRequest,
  ReplicaTripleWitness,
  RationalReplicaMatrix,
} from './research/gaussian-replica-positivity.js';

export { evaluateGaussianReplicaExpectation } from './research/gaussian-replica-expectation.js';
export type { GaussianReplicaExpectationRequest } from './research/gaussian-replica-expectation.js';

export { planShiftedFourierInterpolation } from './research/shifted-fourier-interpolation.js';
export type {
  ShiftedFourierInterpolationRequest,
  FourierAxisPlan,
  FourierTurn,
} from './research/shifted-fourier-interpolation.js';

export { planChebyshevFourierFold } from './research/chebyshev-fourier-fold.js';
export type { ChebyshevFoldRequest } from './research/chebyshev-fourier-fold.js';

export { evaluateCombChainOverlap } from './research/comb-chain-overlap.js';
export type { CombChainOverlapRequest, CombRational } from './research/comb-chain-overlap.js';

export {
  evaluatePeriodicMagicSupply,
  selectMinimumPeriodicMagicFactories,
} from './research/periodic-magic-supply.js';
export type { PeriodicMagicSupplyRequest } from './research/periodic-magic-supply.js';

export { evaluateProbabilisticMagicSupply } from './research/probabilistic-magic-supply.js';
export type { ProbabilisticMagicSupplyRequest } from './research/probabilistic-magic-supply.js';

export { selectFtMagicDeadlineCohort } from './research/ft-magic-deadline-admission.js';
export type { FtMagicDeadlineRequest } from './research/ft-magic-deadline-admission.js';

export { certifyFixedEntropyRecombination } from './research/fixed-input-entropy-recombination.js';
export type {
  FixedEntropyRecombinationRequest,
  EntropyInterval,
  EntropyRational,
} from './research/fixed-input-entropy-recombination.js';

export { evaluatePauliMemoryUncertainty } from './research/pauli-memory-uncertainty.js';
export type { PauliMemoryUncertaintyRequest } from './research/pauli-memory-uncertainty.js';

export { auditPairedMediation } from './research/paired-mediation-identifiability.js';
export type { PairedMediationRequest } from './research/paired-mediation-identifiability.js';

export { evaluatePauliReadoutContrast } from './research/pauli-readout-factor-contrast.js';
export type {
  PauliReadoutContrastRequest,
  RationalPauliReadoutState,
} from './research/pauli-readout-factor-contrast.js';

export { evaluateCoherentInteractionIntervention } from './research/coherent-interaction-intervention.js';
export type {
  CoherentInteractionRequest,
  InteractionGate,
} from './research/coherent-interaction-intervention.js';

export {
  solveHardQuadraticAssignmentBound,
  hardQuadraticAssignmentDigest,
} from './research/hard-quadratic-assignment-bound.js';
export type { HardQuadraticAssignmentOptions } from './research/hard-quadratic-assignment-bound.js';
export { certifyHardAssignmentExternalWitness } from './research/hard-assignment-external-evidence.js';
export type { HardAssignmentExternalArtifact } from './research/hard-assignment-external-evidence.js';

export { evaluateObservableCoherentCore } from './research/observable-coherent-core.js';
export type {
  ObservableCoherentCoreRequest,
  CoherentCorePauliRotation,
} from './research/observable-coherent-core.js';

export { evaluateCoherentCoreEnergy } from './research/coherent-core-energy-ledger.js';
export type { CoherentCoreEnergyRequest } from './research/coherent-core-energy-ledger.js';

export { selectCoherentCoreBudget } from './research/coherent-core-budget-selection.js';
export type { CoherentCoreBudgetRequest } from './research/coherent-core-budget-selection.js';

export { lowerDualTargetCnot } from './research/dual-target-cnot-lowering.js';
export type { DualTargetCnotRequest } from './research/dual-target-cnot-lowering.js';

export { evaluateQubitSchurProjection } from './research/qubit-schur-projection.js';
export type { QubitSchurProjectionRequest } from './research/qubit-schur-projection.js';

export { evaluateCoherentDualTargetError } from './research/coherent-dual-target-error.js';
export type { CoherentDualTargetErrorRequest } from './research/coherent-dual-target-error.js';

export { evaluateIsospectralLocalCharge } from './research/isospectral-local-charge.js';
export type { IsospectralLocalChargeRequest } from './research/isospectral-local-charge.js';

export { evaluateFiniteKrylovCharacteristic } from './research/finite-krylov-characteristic.js';
export type { FiniteKrylovCharacteristicRequest } from './research/finite-krylov-characteristic.js';

export { selectBackendRetryPortfolio } from './research/backend-retry-portfolio.js';
export type { BackendRetryPortfolioRequest } from './research/backend-retry-portfolio.js';

export { orderBackendRetryPortfolio } from './research/backend-retry-order.js';
export type { BackendRetryOrderRequest } from './research/backend-retry-order.js';

export { lowerFtVectorIsa } from './research/ft-vector-isa-lowering.js';
export type {
  FtVectorIsaRequest,
  FtVectorIsaOperation,
  FtVectorCondition,
} from './research/ft-vector-isa-lowering.js';

export { evaluateFtVectorControllerSchedule } from './research/ft-vector-controller-schedule.js';
export type { FtVectorControllerRequest } from './research/ft-vector-controller-schedule.js';

export { verifyFtVectorIsaWitness } from './research/ft-vector-isa-witness.js';
export type { FtVectorPacket } from './research/ft-vector-isa-witness.js';

export {
  fitBackendCalibrationPosterior,
  calibrationObservationsFromConsensus,
} from './research/backend-calibration-posterior.js';
export type {
  BackendCalibrationPosteriorRequest,
  BackendCalibrationObservation,
} from './research/backend-calibration-posterior.js';

export { evaluateFtVectorControllerEnvelope } from './research/ft-vector-controller-envelope.js';
export type { FtVectorControllerEnvelopeRequest } from './research/ft-vector-controller-envelope.js';

export {
  certifyGoldilocksCurrentIslands,
  classifyGoldilocksCurrentState,
} from './research/goldilocks-current-islands.js';
export type {
  GoldilocksIslandRequest,
  GoldilocksFockState,
} from './research/goldilocks-current-islands.js';

export { verifyGoldilocksLayerSymmetry } from './research/goldilocks-layer-symmetry.js';
export type {
  GoldilocksLayerSymmetryRequest,
  GoldilocksLayerUpdate,
} from './research/goldilocks-layer-symmetry.js';

export { evaluateGoldilocksIslandPostselection } from './research/goldilocks-island-postselection.js';
export type { GoldilocksIslandPostselectionRequest } from './research/goldilocks-island-postselection.js';

export { planCalibratedBackendRetries } from './research/calibrated-backend-retry-plan.js';
export type { CalibratedBackendRetryPlanRequest } from './research/calibrated-backend-retry-plan.js';

export { fitPatchNoiseGridLikelihood } from './research/patch-noise-grid-likelihood.js';
export type { PatchNoiseGridLikelihoodRequest } from './research/patch-noise-grid-likelihood.js';

export { evaluatePatchNoiseDecoderTransfer } from './research/patch-noise-decoder-transfer.js';
export type { PatchNoiseDecoderTransferRequest } from './research/patch-noise-decoder-transfer.js';

export { comparePatchDecoderHeldOut } from './research/patch-decoder-heldout-comparison.js';
export type { PatchDecoderHeldOutRequest } from './research/patch-decoder-heldout-comparison.js';

export { optimizeFtVectorPacketOrder } from './research/ft-vector-packet-order.js';
export type { FtVectorPacketOrderRequest } from './research/ft-vector-packet-order.js';

export { optimizeFtVectorReadoutSplitting } from './research/ft-vector-readout-splitting.js';
export type { FtVectorReadoutSplitRequest } from './research/ft-vector-readout-splitting.js';

export { optimizeFtVectorJointReadout } from './research/ft-vector-joint-readout-search.js';
export type { FtVectorJointReadoutRequest } from './research/ft-vector-joint-readout-search.js';

export { packFtReadoutDeadlines } from './research/ft-readout-deadline-packing.js';
export type { FtReadoutDeadlinePackingRequest } from './research/ft-readout-deadline-packing.js';

export { optimizeFtVectorTwoCycleFeedback } from './research/ft-vector-two-cycle-feedback.js';
export type { FtVectorTwoCycleFeedbackRequest } from './research/ft-vector-two-cycle-feedback.js';

export { verifyNeutralAtom3dClearance } from './research/neutral-atom-3d-clearance.js';
export type { NeutralAtom3dClearanceRequest } from './research/neutral-atom-3d-clearance.js';

export { planNeutralAtomAuxiliaryPlanes } from './research/neutral-atom-auxiliary-planes.js';
export type { NeutralAtomAuxiliaryPlanesRequest } from './research/neutral-atom-auxiliary-planes.js';

export { evaluateNeutralAtomEchoContrast } from './research/neutral-atom-echo-contrast.js';
export type { NeutralAtomEchoContrastRequest } from './research/neutral-atom-echo-contrast.js';

export { verifyNeutralAtomAodStroke } from './research/neutral-atom-aod-stroke.js';
export type { NeutralAtomAodStrokeRequest } from './research/neutral-atom-aod-stroke.js';

export { optimizeNeutralAtomAodTransport } from './research/neutral-atom-aod-transport-dp.js';
export type { NeutralAtomAodTransportRequest } from './research/neutral-atom-aod-transport-dp.js';

export { evaluateNeutralAtomWorldline } from './research/neutral-atom-worldline-ledger.js';
export type { NeutralAtomWorldlineRequest } from './research/neutral-atom-worldline-ledger.js';

export { compareNeutralAtomWorldlines } from './research/neutral-atom-worldline-comparison.js';
export type { NeutralAtomWorldlineComparisonRequest } from './research/neutral-atom-worldline-comparison.js';

export { compileNeutralAtomFixedStages } from './research/neutral-atom-fixed-stage-compiler.js';
export type { NeutralAtomFixedStageCompilerRequest } from './research/neutral-atom-fixed-stage-compiler.js';

export { optimizeNeutralAtomPlacementBank } from './research/neutral-atom-placement-bank.js';
export type { NeutralAtomPlacementBankRequest } from './research/neutral-atom-placement-bank.js';

export { boundNeutralAtomLogLoss } from './research/neutral-atom-log-loss-bounds.js';
export type { NeutralAtomLogLossBoundsRequest } from './research/neutral-atom-log-loss-bounds.js';

export { certifyCapacityAssignmentFeasibility } from './research/capacity-assignment-dual-proof.js';

export { evaluateStreamingQecPeriodic } from './research/streaming-qec-periodic.js';
export type { StreamingQecPeriodicRequest } from './research/streaming-qec-periodic.js';

export { evaluateStreamingQecCyclic } from './research/streaming-qec-cyclic-maxplus.js';
export type { StreamingQecCyclicRequest } from './research/streaming-qec-cyclic-maxplus.js';

export { evaluateStreamingQecCertifiedCycle } from './research/streaming-qec-certified-cycle.js';
export type { StreamingQecCertifiedCycleRequest } from './research/streaming-qec-certified-cycle.js';

export { optimizeQecAdaptiveAbort } from './research/qec-adaptive-abort-reference.js';
export type { QecAdaptiveAbortRequest } from './research/qec-adaptive-abort-reference.js';

export { evaluateQecAbortHeldoutEvidence } from './research/qec-abort-heldout-evidence.js';
export type { QecAbortHeldoutEvidenceRequest } from './research/qec-abort-heldout-evidence.js';

export { optimizeDecoderCheckMemoryBanks } from './research/decoder-check-memory-banks.js';
export type { DecoderCheckMemoryBankRequest } from './research/decoder-check-memory-banks.js';

export { optimizeDecoderBankCycleSchedule } from './research/decoder-bank-cycle-schedule.js';
export type { DecoderBankCycleScheduleRequest } from './research/decoder-bank-cycle-schedule.js';

export { evaluateDecoderMonarchInteger } from './research/decoder-monarch-integer.js';
export type {
  DecoderMonarchIntegerRequest,
  IntegerMonarchLayer,
} from './research/decoder-monarch-integer.js';

export { evaluateDecoderWindowPipeline } from './research/decoder-window-pipeline.js';
export type { DecoderWindowPipelineRequest } from './research/decoder-window-pipeline.js';

export { evaluateDecoderSteadyState } from './research/decoder-steady-state.js';
export type { DecoderSteadyStateRequest } from './research/decoder-steady-state.js';

export { evaluatePairedDecoderBinaryInference } from './research/paired-decoder-binary-inference.js';
export type { PairedDecoderBinaryInferenceRequest } from './research/paired-decoder-binary-inference.js';

export { compareDecoderMonarchHeldout } from './research/decoder-monarch-heldout.js';
export type { DecoderMonarchHeldoutRequest } from './research/decoder-monarch-heldout.js';

export { selectFtDecoderDeployment } from './research/ft-decoder-deployment.js';
export type { FtDecoderDeploymentRequest } from './research/ft-decoder-deployment.js';

export { evaluateAssignmentEndToEndBenchmark } from './research/assignment-end-to-end-benchmark.js';
export type { AssignmentEndToEndBenchmarkRequest } from './research/assignment-end-to-end-benchmark.js';

export { quadratizeCubicBoolean } from './research/cubic-boolean-quadratization.js';
export type { CubicBooleanQuadratizationRequest } from './research/cubic-boolean-quadratization.js';

export {
  quantizeCubicQuboProgramming,
  optimizeCubicQuboProgrammingScale,
} from './research/cubic-qubo-programming.js';
export type {
  CubicQuboProgrammingRequest,
  CubicQuboScaleGridRequest,
} from './research/cubic-qubo-programming.js';

export { certifyCubicProgrammingOptimum } from './research/cubic-programming-optimum-proof.js';
export type { CubicProgrammingOptimumRequest } from './research/cubic-programming-optimum-proof.js';

export { optimizeFixedTargetParityTour } from './research/fixed-target-parity-tour.js';
export type { FixedTargetParityTourRequest } from './research/fixed-target-parity-tour.js';

export { optimizeMultiTargetParityPartition } from './research/multi-target-parity-partition.js';
export type { MultiTargetParityPartitionRequest } from './research/multi-target-parity-partition.js';

export { expandCubicDiagonalPauli } from './research/cubic-diagonal-pauli-expansion.js';
export type { CubicDiagonalPauliExpansionRequest } from './research/cubic-diagonal-pauli-expansion.js';

export {
  replayOnlineBellDispatch,
  generateOnlineBellTape,
  compareOnlineBellPolicies,
} from './research/online-entanglement-dispatch.js';
export type {
  OnlineBellModel,
  OnlineBellOperation,
  BellGenerationTapeEntry,
  OnlineBellPolicy,
  OnlineBellRun,
  OnlineBellTapeGenerator,
  OnlineBellCohortEntry,
  OnlineBellCohortReport,
} from './research/online-entanglement-dispatch.js';

export { certifySubspaceUniformGround } from './research/subspace-uniform-ground.js';
export type { UniformMixerGroundCertificate } from './research/subspace-uniform-ground.js';

export { fitOnlineBellInitialAction } from './research/online-bell-initial-rollout.js';
export type { OnlineBellInitialRolloutReport } from './research/online-bell-initial-rollout.js';

export {
  evaluateOpticalBellLinkBudget,
  optimizeOpticalCommunicationAllocation,
} from './research/optical-bell-link-budget.js';
export type {
  OpticalBellLinkBudgetRequest,
  OpticalCommunicationAllocationRequest,
  OpticalLinkProbability,
  OpticalNodeCycle,
} from './research/optical-bell-link-budget.js';

export {
  evaluateSharedPhotonBellAmplitudes,
  evaluateCollectedPhotonBellFromLocalAmplitudes,
} from './research/shared-photon-bell-amplitudes.js';
export type {
  SharedPhotonBellRequest,
  SharedPhotonComplexAmplitude,
  CollectedPhotonBellRequest,
} from './research/shared-photon-bell-amplitudes.js';

export { evaluateOpticalModeProjection } from './research/optical-mode-projection.js';
export type { OpticalModeProjectionRequest } from './research/optical-mode-projection.js';

export { evaluateOpticalModeLinkPipeline } from './research/optical-mode-link-pipeline.js';
export type { OpticalModeLinkPipelineRequest } from './research/optical-mode-link-pipeline.js';

export { selectOpticalOperatingPoint } from './research/optical-operating-point-bank.js';
export type { OpticalOperatingPointBankRequest } from './research/optical-operating-point-bank.js';

export { certifyAuxiliaryStarGate } from './research/auxiliary-star-gate-certificate.js';
export type {
  AuxiliaryStarGateRequest,
  QuadraticSqrt2Coefficient,
} from './research/auxiliary-star-gate-certificate.js';

export { evaluateAuxiliaryStarPerturbation } from './research/auxiliary-star-perturbation.js';
export type { AuxiliaryStarPerturbationRequest } from './research/auxiliary-star-perturbation.js';

export {
  evaluateAsynchronousBellRenewal,
  optimizeAsynchronousBellWindows,
} from './research/asynchronous-bell-renewal.js';
export type {
  AsynchronousBellRenewalRequest,
  BellRenewalProbability,
  BellRenewalWindowCriterion,
} from './research/asynchronous-bell-renewal.js';

export { certifyExactAssignmentCompiler } from './research/exact-assignment-compiler.js';
export type { ExactAssignmentCompilerOptions } from './research/exact-assignment-compiler.js';

export { prepareExactPrimitiveQaoaPhasePlan } from './core/qpu/exact-primitive-phase-plan.js';

export {
  certifyControlFreeCouplerHarmonic,
  admitControlFreeCouplerIdle,
} from './research/control-free-coupler-harmonic.js';
export type {
  ControlFreeCouplerRequest,
  CouplerIdleAdmissionRequest,
  CouplerLoop,
  CouplerRational,
} from './research/control-free-coupler-harmonic.js';

export { certifyControlFreeCouplerInterval } from './research/control-free-coupler-interval.js';
export type {
  ControlFreeCouplerIntervalRequest,
  CouplerLoopInterval,
  CouplerInterval,
} from './research/control-free-coupler-interval.js';

export {
  certifyFullspaceAnnealingTrotter,
  certifySubspaceAnnealingTrotter,
} from './research/annealing-trotter-certificate.js';
export type {
  AnnealingTrotterOptions,
  AnnealingTrotterCertificate,
} from './research/annealing-trotter-certificate.js';

export { certifyQuasidegenerateEffectiveHamiltonian } from './research/quasidegenerate-effective-hamiltonian.js';
export type {
  EffectiveHamiltonianRational,
  QuasidegenerateEffectiveHamiltonianOptions,
} from './research/quasidegenerate-effective-hamiltonian.js';

export { certifyExactPadeResummation } from './research/exact-pade-resummation.js';
export type { ExactPadeRequest } from './research/exact-pade-resummation.js';

export {
  certifyIsingShortTimeMatching,
  checkGaussianBipartiteIsingTime,
} from './research/ising-short-time-matching.js';
export type {
  IsingMatchingEdge,
  IsingShortTimeMatchingRequest,
  GaussianBipartiteIsingTimeRequest,
} from './research/ising-short-time-matching.js';

export {
  gaussianMatchingOverlapMoment,
  certifyGaussianMatchingWindowMoments,
} from './research/gaussian-matching-window-moments.js';
export type {
  GaussianMatchingKind,
  GaussianMatchingOverlapRequest,
  GaussianMatchingWindowRequest,
} from './research/gaussian-matching-window-moments.js';

export { certifyGaussianIsingOutputMoments } from './research/gaussian-ising-output-moments.js';
export type { GaussianIsingOutputMomentRequest } from './research/gaussian-ising-output-moments.js';

export { certifyDualWaveguideCavityScattering } from './research/dual-waveguide-cavity-scattering.js';
export type { DualWaveguideCavityScatteringRequest } from './research/dual-waveguide-cavity-scattering.js';

export { planDualWaveguideProbeDetection } from './research/dual-waveguide-probe-design.js';
export type { DualWaveguideProbeDesignRequest } from './research/dual-waveguide-probe-design.js';

export { certifyContinuousDualWaveguidePhase } from './research/dual-waveguide-continuous-phase.js';
export type { ContinuousCavityPhaseRequest } from './research/dual-waveguide-continuous-phase.js';

export {
  auditExactIsingGroundSampling,
  auditFrustratedRingGroundSampling,
  auditObservedQpuGroundSamples,
  compareObservedQpuGroundSampling,
  certifyFrustratedRingGroundManifold,
} from './research/ising-ground-manifold-audit.js';
export type {
  ObservedIsingRead,
  IsingGroundSamplingRequest,
  FrustratedRingSamplingRequest,
} from './research/ising-ground-manifold-audit.js';
export { syndromeVerifiedPredecode } from './research/syndrome-verified-predecode.js';
export type { SyndromePredecodeRequest } from './research/syndrome-verified-predecode.js';
export { assessPredecodeModelRisk } from './research/predecode-model-risk.js';
export type { PredecodeModelRiskRequest } from './research/predecode-model-risk.js';
export {
  freezePredecodeBranchPolicy,
  evaluatePredecodeHeldoutBranches,
} from './research/predecode-heldout-branches.js';
export type { PredecodeHeldoutBranchRequest } from './research/predecode-heldout-branches.js';
export { selectResourceAwareSubspaceRound } from './core/subspace-round-admission.js';
export { planStatelessLossWindows } from './research/stateless-loss-window-plan.js';
export type { StatelessLossWindowRequest } from './research/stateless-loss-window-plan.js';
export { replayStatelessWindowParity } from './research/stateless-loss-window-parity.js';
export type { StatelessWindowParityRequest } from './research/stateless-loss-window-parity.js';
export { evaluateWindowJointParityLaw } from './research/window-joint-parity-law.js';
export type { WindowJointParityLawRequest } from './research/window-joint-parity-law.js';
export { evaluateDelayedHeraldInformationRisk } from './research/delayed-herald-information-risk.js';
export type { DelayedHeraldInformationRiskRequest } from './research/delayed-herald-information-risk.js';
export { certifyEligibilityCardinality } from './core/eligibility-cardinality-proof.js';
export type { EligibilityCardinalityProof } from './core/eligibility-cardinality-proof.js';
export { solveFactorizedHardAssignment } from './research/hard-assignment-factorization.js';
export type {
  HardAssignmentFactorizationOptions,
  HardAssignmentFactorizationReport,
  HardAssignmentComponentProof,
} from './research/hard-assignment-factorization.js';
export { evaluateFactorizedQaoaReference } from './research/factorized-qaoa-reference.js';
export type { FactorizedQaoaReferenceRequest } from './research/factorized-qaoa-reference.js';
export { diagnoseFeasibleFiberConnectivity } from './core/feasible-fiber-connectivity.js';
export { evaluateFactorizedEnergyCvar } from './research/factorized-energy-cvar.js';
export type { FactorizedEnergyCvarRequest } from './research/factorized-energy-cvar.js';

export {
  exactJobShopFeasibility,
  optimizeExactJobShopMakespan,
  type ExactJobShopFeasibility,
  type ExactJobShopOptimization,
} from './research/job-shop-exact-feasibility.js';

export {
  solveColorCodeTwoPhasePlacement,
  validateColorCodeTwoPhasePlacement,
  type ColorCodeRoutingInstance,
  type ColorCodeRoutingPath,
  type ColorCodeAuxiliaryPlacement,
  type ColorCodeRoutingResult,
} from './research/color-code-two-phase-routing.js';

export {
  prepareDecoderFoundMassAudit,
  type DecoderAuditModel,
  type DecoderAuditGroup,
  type DecoderAuditOutcome,
  type DecoderAuditPlan,
} from './research/decoder-found-mass-audit.js';

export {
  twistedRingCodeword,
  decodeTwistedRing,
  twistedRingUnsatisfiedBonds,
  twistedRingReadoutCoefficients,
  twistedRingReadout,
  compileTwistedRingFirstHarmonic,
  type RingComplex,
  type RingPairCost,
  type RingIsingTerm,
} from './research/twisted-ring-encoding.js';

export {
  evaluateHeterogeneousRm15,
  rmAcceptanceOnlyErrorUpperBound,
} from './research/heterogeneous-rm-distillation.js';

export {
  certifyKlPauliSpan,
  type KlPauliSpanRequest,
  type KlError,
  type KlPauliTerm,
  type KlStabilizer,
} from './research/knill-laflamme-pauli-span.js';

export {
  boundDecoderAuditHeadroom,
  type DecoderAuditCounts,
} from './research/decoder-audit-confidence.js';

export {
  certifyMeasuredPathCommunication,
  type MeasuredParityEdge,
  type MeasuredParityQuery,
  type MeasuredPathCommunicationRequest,
} from './research/measured-path-communication.js';

export {
  freezeDecoderAuditMarker,
  type SimulatedDecoderAuditShot,
} from './research/frozen-decoder-audit-marker.js';

export {
  evaluateQShellReservations,
  type QShellReservationRequest,
  type QShellResourceVector,
  type QShellDevice,
  type QShellServiceContract,
  type QShellRoute,
  type QShellContext,
} from './research/qshell-reservation-admission.js';

export {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
  type ProjectiveQpeResources,
} from './research/projective-qpe-cost-ledger.js';

export { optimizeThreeQubitEcho, type ThreeQubitEchoRequest } from './research/three-qubit-echo.js';
export {
  compareCzzdResourceBounds,
  type CzzdComparisonRequest,
} from './research/czzd-resource-comparison.js';

export {
  compileThreeControlMultiplexedZ,
  czzdRecursiveNativeCallBound,
  type ThreeControlMultiplexedZRequest,
  type MultiplexedZStep,
} from './research/three-control-multiplexed-z.js';

export {
  verifyCssLowerBoundProof,
  type CssSectorProofModel,
  type CssProofRecord,
  type CssLowerBoundProof,
} from './research/css-proof-checker.js';
export { produceCssLowerBoundProof } from './research/css-proof-producer.js';

export {
  freezeMultiSectorDecoderAudit,
  type MultiSectorAuditModel,
  type MultiSectorAuditOutcome,
  type MultiSectorAuditPlan,
} from './research/multi-sector-decoder-audit.js';

export {
  evaluateQaoaTangentQfim,
  type QaoaIsingGeometryRequest,
} from './research/qaoa-tangent-qfim.js';

export {
  compareQaoaMatchedGeometrySteps,
  type QaoaMatchedStepRequest,
} from './research/qaoa-matched-geometry-step.js';

export {
  certifySignedDephasingCell,
  boundOneBitSignedDephasing,
  replaySignedDephasingCell,
} from './research/signed-dephasing-recovery.js';

export {
  evaluateQpeMidpointRinging,
  type QpeMidpointStressRequest,
} from './research/qpe-midpoint-ringing.js';

export {
  freezePauliPulseEvidence,
  validateFrozenPauliPulse,
  selectPauliPulseFromPilot,
  type FrozenPauliPulseRequest,
  type PauliPulseValidation,
  type PauliPulsePilotRequest,
  type PulseRational,
} from './research/frozen-pauli-pulse-evidence.js';

export {
  freezeRcsMixtureAudit,
  evaluateRcsMixtureAudit,
  type RcsMixturePlan,
  type RcsMixtureValidation,
  type RcsMixtureProbability,
} from './research/rcs-mixture-audit.js';

export {
  certifyEncodedEigenphaseObstruction,
  verifyIntegerSpectrumRoots,
  certifyMatrixEncodedEigenphaseObstruction,
  type EncodedEigenphaseRequest,
} from './research/encoded-eigenphase-obstruction.js';

export {
  derivePrimeQuditPuncture,
  evaluatePrimeQuditDistillation,
  type PrimeQuditPunctureRequest,
  type PrimeQuditDistillationRequest,
} from './research/prime-qudit-distillation.js';

export {
  propagateJobShopResourceOrders,
  type JobShopForcedOrder,
  type JobShopResourceProof,
  type JobShopResourcePropagation,
} from './core/job-shop-resource-propagation.js';

export { exactPropagatedJobShopFeasibility } from './research/job-shop-propagated-search.js';

export {
  solveColorCodeVariableTwoPhaseRouting,
  type ColorCodeVariableRouteRequest,
  type ColorCodeVariableRouteResult,
} from './research/color-code-variable-path-routing.js';

export {
  compileParityPhaseCircuit,
  verifyParityPhaseCircuit,
  optimizeFourQubitParityTCount,
  optimizeFiveQubitParityTCount,
  type ParityPhaseRequest,
  type ParityPhaseTerm,
  type ParityPhaseGate,
} from './research/parity-phase-compiler.js';

export {
  bpxOracleResourceLedger,
  evaluateBpxExecutionCost,
  type BpxExecutionRequest,
} from './research/bpx-oracle-resource.js';

export {
  certifyWeightedRmSupport,
  type WeightedRmSupportRequest,
} from './research/weighted-rm-support.js';

export {
  certifyPeriodicDecoderEdf,
  verifyPeriodicDecoderCycle,
  searchExactPeriodicDecoderCycle,
  type PeriodicDecoderRequest,
  type PeriodicDecoderRecord,
} from './research/periodic-decoder-edf.js';

export { constructPairedCapPunctures } from './research/paired-cap-puncture.js';

export {
  calibrateLexicographicQubo,
  type LexicographicQuboCriterion,
  type LexicographicQuboRequest,
  type LexicographicQuboRational,
} from './research/lexicographic-qubo-calibration.js';

export {
  calibrateAssignmentPriorities,
  type AssignmentLexicographicCalibrationOptions,
} from './research/assignment-lexicographic-calibration.js';

export {
  calibrateAssignmentDyadicPenaltyFrontier,
  type AssignmentDyadicPenaltyRequest,
} from './research/assignment-dyadic-penalty.js';

export {
  freezeQaoaLandscape,
  auditQaoaMatchedLandscape,
  type QaoaLandscapePlan,
  type QaoaLandscapePolynomial,
  type QaoaCostLayer,
  type QaoaLandscapeCohort,
} from './research/qaoa-landscape-audit.js';

export {
  freezeAssignmentQaoaLandscape,
  evaluateSyntheticAssignmentQaoaLandscape,
  type AssignmentQaoaSyntheticRequest,
} from './research/assignment-qaoa-landscape.js';

export {
  boundQaoaLandscapeShotConfidence,
  type QaoaShotConfidenceRequest,
  type QaoaShotInterval,
} from './research/qaoa-landscape-confidence.js';

export {
  optimizeDistributedReadoutLedger,
  optimizeDistributedReadoutUnderBudget,
  type DistributedReadoutHardBudgetRequest,
  type DistributedReadoutRequest,
} from './research/distributed-readout-ledger.js';

export {
  evaluateFeedbackPhaseErasure,
  type FeedbackPhaseErasureRequest,
} from './research/feedback-phase-erasure.js';
export {
  auditErasureFeedbackCapacity,
  planErasureFeedbackDeadline,
  type ErasureFeedbackDeadlineRequest,
  type ErasureFeedbackCapacityRequest,
} from './research/erasure-feedback-capacity.js';

export {
  evaluateSurfaceCodeScalingEnvelope,
  auditSurfaceFtEstimateUnderScaling,
  selectSurfaceFtEstimateUnderScaling,
  type SurfaceFtScalingSearchRequest,
  type SurfaceCodeScalingEnvelopeRequest,
  type SurfaceFtScalingAuditRequest,
} from './research/surface-code-scaling-envelope.js';

export { evaluateCommutingQep, type CommutingQepRequest } from './research/commuting-qep.js';

export { optimizeQepShotBudget, type QepShotBudgetRequest } from './research/qep-shot-budget.js';

export {
  planSeparableThresholdAmplification,
  planHeterogeneousSeparableThreshold,
  evaluateAntisymmetricPairedTest,
  type SeparableThresholdAmplificationRequest,
  type HeterogeneousSeparableThresholdRequest,
} from './research/separable-threshold-amplification.js';

export {
  compileLockedWindows,
  compileContinuousLockedWindows,
  compileContinuousLockedWindowsSimplex,
  type ContinuousLockedWindowSimplexRequest,
  optimizeThreeGroupLockedDrive,
  auditLockedWindowSchedule,
  type LockedWindowAuditRequest,
  type ContinuousLockedWindowRequest,
  type ThreeGroupLockedDriveRequest,
  type LockedWindowRequest,
} from './research/locked-window-compiler.js';

export { evaluateDenseFiniteQep, type DenseFiniteQepRequest } from './research/dense-finite-qep.js';

export {
  optimizeCorrelatedDephasing,
  allocateIndependentDephasingEchoBudget,
  optimizeCorrelatedDephasingTiming,
  optimizeSharedSourceDephasing,
  selectCorrelatedEchoRiskPlan,
  type CorrelatedEchoRiskRequest,
  type CorrelatedDephasingRequest,
  type IndependentDephasingEchoBudgetRequest,
  type CorrelatedDephasingTimingRequest,
  type SharedSourceDephasingRequest,
} from './research/correlated-dephasing.js';

export {
  auditTemporalMemoryRank,
  planTemporalMemoryRankShots,
  constructIdealTemporalBellPairStatistics,
  auditTemporalBilocalParity,
  constructIdealBilocalParityStatistics,
  type TemporalMemoryRankRequest,
  type TemporalMemoryRankShotPlanRequest,
  type TemporalBellPairStatisticsRequest,
  type IdealBilocalParityStatisticsRequest,
} from './research/temporal-memory-rank.js';
export {
  certifyPassiveMidpointTrajectory,
  certifyComplexPassiveMidpointTrajectory,
  certifyMultiPortPassiveMidpoint,
  chooseOracleClockDelays,
  evaluatePassiveQueryScales,
  evaluateScalarDecayCoupling,
  certifyPassiveTransferClock,
  type PassiveMidpointRequest,
  type ComplexPassiveMidpointRequest,
  type MultiPortPassiveMidpointRequest,
  type OracleClockDelayRequest,
  type PassiveQueryScaleRequest,
  type ScalarDecayCouplingRequest,
  type PassiveTransferClockRequest,
} from './research/passive-midpoint.js';
export {
  optimizeBoundedMappingMerge,
  optimizeBoundedLoopMappings,
  selectRobustMappingPrediction,
  type BoundedMappingRequest,
  type BoundedLoopMappingRequest,
  type BinaryMappingPredictionRequest,
} from './research/bounded-multi-mapping.js';
export {
  certifyCssCleaningSequence,
  boundLocalCircuitSpread,
  type CssCleaningSequenceRequest,
  type LocalCircuitSpreadRequest,
} from './research/css-cleaning-sequence.js';
export {
  certifyProjectiveConstrainedQite,
  type ProjectiveConstrainedQiteRequest,
} from './research/projective-constrained-qite.js';
export {
  evaluateOpticalCliffordFilter,
  boundOpticalNoiseBandLedger,
  selectOpticalDriveByModel,
  type OpticalCliffordFilterRequest,
  type OpticalNoiseBandRequest,
  type OpticalDriveSelectionRequest,
} from './research/optical-clifford-filter.js';
export {
  selectJointMappingPrediction,
  type JointMappingPredictionRequest,
} from './research/bounded-multi-mapping.js';
export {
  certifyGibbsChebyshevPolynomial,
  planHigherOrderGibbsResource,
  type GibbsChebyshevRequest,
  type HigherOrderGibbsResourceRequest,
} from './research/gibbs-chebyshev-certificate.js';
export {
  certifyProductSubspaceMass,
  type ProductSubspaceMassRequest,
} from './research/product-subspace-mass.js';
export type {
  QpuProductSupportAuditOptions,
  QpuProductSupportEvidence,
} from './core/qpu/product-support-audit.js';
export {
  evaluatePauliSpacetimeEntropy,
  type PauliSpacetimeEntropyRequest,
} from './research/pauli-spacetime-entropy.js';
export {
  boundCommutingAugustinCapacity,
  searchBinaryAugustinCapacity,
  type CommutingAugustinModel,
  type CommutingAugustinWitnessRequest,
} from './research/commuting-augustin-capacity.js';
export {
  auditFiniteCostCodebook,
  optimizeFiniteCostCodebook,
  type FiniteCostChannelModel,
  type FiniteCostCodebookRequest,
  type FiniteCostCodebookSearchRequest,
} from './research/finite-cost-codebook.js';
export {
  searchStabilizerExtension,
  findMinimalStabilizerExtension,
  minimizePreservedStabilizerCheckWeight,
  type StabilizerExtensionRequest,
  type MinimalStabilizerExtensionRequest,
  type StabilizerCheckWeightRequest,
} from './research/stabilizer-extension-search.js';
export {
  certifyCascadedDarkRouting,
  designCascadedDarkRouting,
  certifyCascadedReducedProtection,
  type CascadedDarkRoutingRequest,
  type CascadedInverseRoutingRequest,
  type CascadedReducedProtectionRequest,
} from './research/cascaded-dark-routing.js';
export {
  verifyTypedFtLogicalIr,
  type FtLogicalCodeType,
  type TypedFtLogicalOperation,
  type TypedFtLogicalIrRequest,
} from './research/typed-ft-logical-ir.js';
export {
  scheduleTypedFtLogicalIr,
  type UntimedFtLogicalOperation,
  type TypedFtSchedulingRequest,
} from './research/typed-ft-schedule.js';
export {
  compileSymbolicPauliFrame,
  type AffineParity,
  type SymbolicFrameOperation,
  type SymbolicPauliFrameRequest,
} from './research/symbolic-pauli-frame.js';
export {
  scheduleAffineFeedforward,
  type AffineFeedforwardRequest,
} from './research/affine-feedforward-schedule.js';
export {
  lowerFtVectorIsaWithAffineFeedforward,
  type FtVectorAffineRequest,
  type FtVectorAffineOperation,
} from './research/ft-vector-isa-lowering.js';
export {
  certifyNeutralAtomReloadReserve,
  evaluateStochasticNeutralAtomReload,
  minimizeStochasticReloadReserve,
  type NeutralAtomReloadRequest,
  type StochasticNeutralAtomReloadRequest,
  type NeutralAtomReloadRiskSelectionRequest,
} from './research/neutral-atom-reload-reserve.js';
export {
  optimizeAdaptiveBinarySyndrome,
  type AdaptiveBinarySyndromeRequest,
} from './research/adaptive-binary-syndrome-reference.js';
export {
  compileSymbolicFtVectorPipeline,
  type SymbolicFtVectorPipelineRequest,
} from './research/symbolic-ft-vector-pipeline.js';
export {
  auditExtrinsicSectorFolding,
  type ExtrinsicSectorFoldingRequest,
} from './research/extrinsic-sector-folding-audit.js';
export {
  replayStagedBellBuffer,
  type StagedBellBufferRequest,
  type StagedBellLaneState,
} from './research/staged-bell-buffer-policy.js';
export {
  optimizeFiniteMagicBatches,
  type FiniteMagicBatchRequest,
} from './research/finite-magic-batch-optimization.js';
export {
  evaluateBellDiagonalDejmps,
  evaluateStagedBellDejmps,
  type BellDiagonalProbability,
  type BellDiagonalDejmpsRequest,
  type StagedBellDejmpsRequest,
} from './research/bell-diagonal-dejmps.js';
export {
  auditStagedBellBufferOutcomes,
  type StagedBellBufferOutcomeRequest,
} from './research/staged-bell-buffer-outcome-audit.js';
export {
  certifyFermionicCorrelationEntanglement,
  type FermionicCorrelationRequest,
} from './research/fermionic-correlation-entanglement.js';
export {
  certifyGkpWeylPlateau,
  type WeylRationalInterval,
  type WeylComplexBox,
  type GkpWeylPlateauRequest,
} from './research/gkp-weyl-plateau-witness.js';
export {
  certifyGkpWeylShots,
  type WeylShotGroup,
  type GkpWeylShotRequest,
} from './research/gkp-weyl-shot-witness.js';
export {
  replayQShellRoundRobinTrace,
  type QShellTraceRecord,
  type QShellRoundRobinTraceRequest,
} from './research/qshell-round-robin-trace.js';
export {
  optimizeQShellRoutes,
  type QShellRouteOptimizationRequest,
} from './research/qshell-route-optimization.js';
export {
  refineQaoaGeometryWithinBudget,
  type QaoaGeometryRefinementRequest,
} from './research/qaoa-geometry-budgeted-refinement.js';
export {
  freezeQaoaHeldoutObjective,
  auditQaoaHeldoutObjective,
  type QaoaHeldoutObjectivePlan,
  type QaoaHeldoutShotCohort,
  type QaoaHeldoutObjectiveRequest,
} from './research/qaoa-heldout-objective-gate.js';
export {
  prepareQaoaGeometryHeldoutPipeline,
  type QaoaGeometryHeldoutPipelineRequest,
} from './research/qaoa-geometry-heldout-pipeline.js';
export {
  certifyGraphStateBroadcastFidelity,
  searchGraphStateBroadcastWitness,
  type GraphStateBroadcastWitnessRequest,
  type GraphStateBroadcastSearchRequest,
} from './research/graph-state-broadcast-fidelity.js';
export {
  boundGraphStateSourceTopologyRate,
  type GraphStateSourceTopologyRequest,
} from './research/graph-state-source-topology-rate.js';
export {
  optimizeGraphBroadcastBudgetAllocation,
  type GraphBroadcastAllocationRequest,
} from './research/graph-state-broadcast-budget-allocation.js';
export {
  certifyProjectiveReferenceCompatibility,
  evaluateProjectiveProbeCompatibility,
  type ProjectiveEstimationGramRequest,
  type ProjectiveProbeCompatibilityRequest,
} from './research/projective-estimation-compatibility.js';
export {
  auditQaoaTangentCompatibility,
  type QaoaTangentCompatibilityRequest,
} from './research/qaoa-tangent-compatibility.js';
export {
  certifyTwoProjectorResourceLadder,
  type TwoProjectorResourceRequest,
} from './research/two-projector-resource-ladder.js';
export {
  compareAssignmentPenaltyAblation,
  type AssignmentPenaltyAblationRequest,
} from './research/assignment-penalty-ablation.js';
export {
  simulateAssignmentPenaltyAblation,
  type AssignmentPenaltySimulatorAblationRequest,
} from './research/assignment-penalty-simulator-ablation.js';
export {
  certifyAssignmentIsingSeparation,
  type AssignmentIsingSeparationRequest,
} from './research/assignment-ising-separation.js';
export {
  certifyAssignmentIsingRobustWitness,
  type AssignmentIsingRobustWitnessRequest,
} from './research/assignment-ising-robust-witness.js';
export {
  certifyFiniteSpectrumPolynomial,
  type SpectrumRational,
  type FiniteSpectrumPolynomialRequest,
} from './research/finite-spectrum-polynomial-certificate.js';
export {
  constructFiniteSpectrumBernstein,
  type FiniteSpectrumBernsteinRequest,
} from './research/finite-spectrum-bernstein-approximation.js';
export {
  prepareCertifiedQpuPenaltyAdmission,
  type CertifiedPenaltyAdmissionEvidence,
} from './core/qpu/certified-penalty-admission.js';
export {
  optimizeProjectiveQpeFilters,
  type ProjectiveQpeFilterOptimizationRequest,
} from './research/projective-qpe-filter-optimization.js';
export {
  certifyPassiveMidpointLoss,
  type PassiveMidpointLossRequest,
} from './research/passive-midpoint-loss-ledger.js';
export {
  boundPassiveMidpointError,
  type PassiveMidpointErrorRequest,
} from './research/passive-midpoint-error-bound.js';
export {
  evaluateDynamicLoopMappingReward,
  type DynamicLoopMappingRewardRequest,
} from './research/dynamic-loop-mapping-reward.js';
export {
  optimizeDynamicLoopMappingPolicy,
  type DynamicLoopMappingPolicyRequest,
} from './research/dynamic-loop-mapping-policy.js';
export {
  certifyCanonicalGeneratorCovariance,
  type CanonicalGeneratorCovarianceRequest,
} from './research/canonical-generator-covariance.js';
export { certifyTimeLocalGeneratorGksl } from './research/time-local-generator-gksl.js';
export { twirlFiniteGroupGenerator } from './research/finite-group-generator-twirl.js';
export {
  certifySporadicDecoderEdf,
  type SporadicDecoderEdfRequest,
} from './research/sporadic-decoder-edf.js';
export {
  certifyAssignmentIsingRobustRadius,
  type AssignmentIsingRobustRadiusRequest,
} from './research/assignment-ising-robust-radius.js';
export { certifyNonpreemptiveSporadicDecoderEdf } from './research/nonpreemptive-sporadic-edf.js';
export {
  certifyKrylovChebyshevMoments,
  type KrylovChebyshevMomentRequest,
} from './research/krylov-chebyshev-moment-certificate.js';
export {
  auditKrylovCrossShotContrast,
  type KrylovCrossShotContrastRequest,
} from './research/krylov-cross-shot-contrast.js';
export {
  certifyKrylovMomentStability,
  type KrylovMomentStabilityRequest,
} from './research/krylov-moment-stability.js';
export {
  allocateKrylovCrossShotWidths,
  type KrylovCrossShotAllocationRequest,
} from './research/krylov-cross-shot-allocation.js';
export {
  certifyProductSupportUniformConfidence,
  type ProductSupportUniformConfidenceRequest,
} from './research/product-support-uniform-confidence.js';
export {
  optimizeDecoderSporadicPartition,
  type DecoderSporadicPartitionRequest,
} from './research/decoder-sporadic-partition.js';
export {
  certifyAssignmentIsingRadiusTransport,
  type AssignmentIsingRadiusTransportRequest,
} from './research/assignment-ising-radius-transport.js';
export {
  certifyNonpauliKnillLaflamme,
  type NonpauliKnillLaflammeRequest,
} from './research/nonpauli-knill-laflamme.js';
export {
  selectNonpauliCodeAdaptation,
  type NonpauliCodeAdaptationRequest,
} from './research/nonpauli-code-adaptation.js';
export { certifyNonpauliSyndromeDecomposition } from './research/nonpauli-syndrome-decomposition.js';
export { certifyNonpauliRecoveryChannel } from './research/nonpauli-recovery-channel.js';
export {
  certifyExactLogicalGateRestriction,
  type ExactLogicalGateRestrictionRequest,
} from './research/exact-logical-gate-restriction.js';
export {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from './research/certified-logical-noise-gate.js';
export {
  certifyLogicalCircuitLedger,
  type CertifiedLogicalCircuitLedgerRequest,
} from './research/certified-logical-circuit-ledger.js';
export {
  certifyCliffordCircuit,
  type CertifiedCliffordCircuitRequest,
} from './research/certified-clifford-circuit.js';
export {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from './research/exact-clifford-t-composite.js';
export {
  certifyCliffordTBlock,
  type CertifiedCliffordTBlockRequest,
} from './research/certified-clifford-t-block.js';
export {
  selectEquivalentCliffordTCircuit,
  type CliffordTEquivalentSelectionRequest,
} from './research/clifford-t-equivalent-selection.js';
export {
  rewriteVerifiedCliffordTCircuit,
  type VerifiedCliffordTRewriteRequest,
} from './research/verified-clifford-t-rewrite.js';
export {
  rewriteCommutingCliffordTCircuit,
  type CommutingCliffordTRewriteRequest,
} from './research/commuting-clifford-t-rewrite.js';
export {
  synthesizeBoundedCliffordT,
  type BoundedCliffordTSynthesisRequest,
} from './research/bounded-clifford-t-synthesis.js';
export {
  selectCertifiedPhysicalCliffordTRewrite,
  type CertifiedPhysicalRewriteSelectionRequest,
} from './research/certified-physical-rewrite-selection.js';
export {
  certifyMagicRotationLowering,
  type CertifiedMagicRotationLoweringRequest,
} from './research/certified-magic-rotation-lowering.js';
export {
  certifyMagicStochasticAdmission,
  type CertifiedMagicStochasticAdmissionRequest,
} from './research/certified-magic-stochastic-admission.js';
export {
  selectCertifiedMagicFactoryCohort,
  type CertifiedMagicFactoryCohortRequest,
} from './research/certified-magic-factory-cohort.js';
export {
  optimizeColoredAssignmentQuotas,
  type ColoredAssignmentQuotaRequest,
} from './research/colored-assignment-quota.js';
export type { PendingColoredQuotaAuditRequest } from './core/quantum-scheduler.js';
export {
  optimizeCoupledColoredAssignmentQuotas,
  type CoupledColoredAssignmentQuotaRequest,
} from './research/coupled-colored-assignment-quota.js';
export {
  auditCoupledQuotaShots,
  certifyCoupledQuotaShotTarget,
  type CoupledQuotaShotArtifact,
} from './research/coupled-quota-shot-audit.js';
export {
  certifyExactPassiveMidpoint,
  type ExactPassiveMidpointRequest,
} from './research/exact-passive-midpoint.js';
export {
  certifyExactPassiveMidpointLedger,
  type ExactPassiveMidpointLedgerRequest,
} from './research/exact-passive-midpoint-ledger.js';
export { certifyPassiveMidpointPiecewiseError } from './research/exact-passive-midpoint-error.js';
export {
  allocateCertifiedPassiveMidpointSteps,
  type PassiveMidpointAllocationRequest,
} from './research/exact-passive-midpoint-allocation.js';
export { auditBudgetedCoupledQuotaShots } from './research/budgeted-coupled-quota-shot-audit.js';
export type { PendingCoupledQuotaAuditRequest } from './core/quantum-scheduler.js';
export {
  compileExactColoredQuotaQubo,
  type ExactColoredQuotaQuboRequest,
} from './research/exact-colored-quota-qubo.js';
export { certifyRoundedColoredQuotaIsing } from './research/rounded-colored-quota-ising.js';
export {
  certifyColoredQuotaIsingRobustness,
  type ColoredQuotaIsingRobustnessRequest,
} from './research/colored-quota-ising-robustness.js';
export {
  certifyColoredQuotaIsingRadiusCensus,
  type ColoredQuotaIsingRadiusCensusRequest,
} from './research/colored-quota-ising-radius-census.js';
export type { PendingCoupledQuotaIsingAuditRequest } from './core/quantum-scheduler.js';
export type { PendingCoupledQuotaIsingCensusRequest } from './core/quantum-scheduler.js';
export {
  simulateCertifiedQuotaIsingQaoa,
  type CertifiedQuotaIsingSimulatorRequest,
} from './research/certified-quota-ising-simulator.js';
export {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from './research/budgeted-certified-quota-ising.js';
export {
  verifyBudgetedQuotaIsingReplay,
  type BudgetedCertifiedQuotaIsingReport,
} from './research/budgeted-quota-ising-replay.js';
export type { PendingCoupledQuotaQaoaRequest } from './core/quantum-scheduler.js';
export {
  compareBudgetedQuotaQaoaAblation,
  type BudgetedQuotaQaoaAblationRequest,
} from './research/budgeted-quota-qaoa-ablation.js';
export {
  comparePairedQuotaQaoaAblation,
  type PairedQuotaQaoaAblationRequest,
} from './research/paired-quota-qaoa-ablation.js';
export {
  evaluateHeterogeneousProbabilisticMagicSupply,
  type HeterogeneousProbabilisticMagicSupplyRequest,
} from './research/probabilistic-magic-supply.js';
export {
  certifyHeterogeneousRmDeadlineQuality,
  type HeterogeneousRmDeadlineQualityRequest,
} from './research/heterogeneous-rm-deadline-quality.js';
export {
  certifyMagicRmAdmission,
  type CertifiedMagicRmAdmissionRequest,
} from './research/certified-magic-rm-admission.js';
export {
  selectCertifiedMagicRmCohort,
  type CertifiedMagicRmCohortSelectionRequest,
} from './research/certified-magic-rm-cohort-selection.js';
export {
  evaluateExactRmFifoJointQuality,
  type ExactRmFifoJointQualityRequest,
} from './research/exact-rm-fifo-joint-quality.js';
export {
  certifyMagicRmExactAdmission,
  type CertifiedMagicRmExactAdmissionRequest,
} from './research/certified-magic-rm-exact-admission.js';
export {
  selectCertifiedMagicRmExactCohort,
  type CertifiedMagicRmExactCohortSelectionRequest,
} from './research/certified-magic-rm-cohort-selection.js';
export {
  certifyRmAcceptanceConfidence,
  type RmAcceptanceConfidenceRequest,
} from './research/rm-acceptance-confidence.js';
export {
  certifyConfidentRmCohortAdmission,
  type ConfidentRmCohortAdmissionRequest,
} from './research/confident-rm-cohort-admission.js';
export {
  certifyMagicRmConfidenceAdmission,
  type CertifiedMagicRmConfidenceAdmissionRequest,
} from './research/certified-magic-rm-confidence-admission.js';
export {
  scheduleCertifiedRecoveryEnvironments,
  type CertifiedRecoveryEnvironmentScheduleRequest,
} from './research/certified-recovery-environment-schedule.js';
export {
  selectMinimumRecoveryEnvironmentCapacity,
  type MinimumRecoveryEnvironmentCapacityRequest,
} from './research/minimum-recovery-environment-capacity.js';
export {
  certifyResidentRecoveryResourcePlan,
  type CertifiedResidentRecoveryResourcePlanRequest,
} from './research/certified-resident-recovery-resource-plan.js';
export {
  selectCertifiedLogicalRecoveryPlan,
  type CertifiedLogicalRecoveryPlanSelectionRequest,
} from './research/certified-logical-recovery-plan-selection.js';
export {
  certifyRecoveryEnvironmentFrontier,
  type CertifiedRecoveryEnvironmentFrontierRequest,
} from './research/certified-recovery-environment-frontier.js';
export {
  certifyRecoveryDurationRobustness,
  type CertifiedRecoveryDurationRobustnessRequest,
} from './research/certified-recovery-duration-robustness.js';
export {
  certifyExactLogicalCodeTransport,
  type ExactLogicalCodeTransportRequest,
} from './research/exact-logical-code-transport.js';
export {
  certifyCodeTransportRecovery,
  type CertifiedCodeTransportRecoveryRequest,
} from './research/certified-code-transport-recovery.js';
export {
  certifyAdaptationCodeTransport,
  type CertifiedAdaptationCodeTransportRequest,
} from './research/certified-adaptation-code-transport.js';
export {
  certifyExactOperatorSpanInclusion,
  type ExactOperatorSpanInclusionRequest,
} from './research/exact-operator-span-inclusion.js';
export {
  certifyAdaptedChannelRecovery,
  type CertifiedAdaptedChannelRecoveryRequest,
} from './research/certified-adapted-channel-recovery.js';
export {
  certifyAdaptationPrepostNoise,
  type CertifiedAdaptationPrepostNoiseRequest,
} from './research/certified-adaptation-prepost-noise.js';
export {
  selectCertifiedOperationalAdaptation,
  type CertifiedOperationalAdaptationSelectionRequest,
} from './research/certified-operational-adaptation-selection.js';
export {
  selectCertifiedOperationalAdaptationResourcePlan,
  type CertifiedOperationalAdaptationResourcePlanRequest,
} from './research/certified-operational-adaptation-resource-plan.js';
export {
  boundDecoderAuditSimultaneousConfidence,
  type DecoderAuditSimultaneousConfidenceRequest,
} from './research/decoder-audit-simultaneous-confidence.js';
export {
  simulateFrozenDecoderAudit,
  type SimulatedFrozenDecoderAuditRequest,
} from './research/simulated-frozen-decoder-audit.js';
export {
  verifySimulatedFrozenDecoderAuditReplay,
  type SimulatedFrozenDecoderAuditReport,
} from './research/simulated-decoder-audit-replay.js';
export {
  simulateMultiSectorDecoderAudit,
  type SimulatedMultiSectorDecoderAuditRequest,
} from './research/simulated-multi-sector-decoder-audit.js';
export {
  selectDecoderTicketPrecision,
  type DecoderTicketPrecisionRequest,
} from './research/decoder-ticket-precision.js';
export {
  freezeRegionalBinaryDecoderAudit,
  type RegionalBinaryDecoderAuditPlan,
} from './research/regional-binary-decoder-audit.js';
export {
  simulateRegionalDecoderComparison,
  type SimulatedRegionalDecoderComparisonRequest,
} from './research/simulated-regional-decoder-comparison.js';
export {
  certifyExactCategoricalSectorMap,
  type ExactCategoricalSectorMapRequest,
} from './research/exact-categorical-sector-map.js';
export {
  evaluateCategoricalDecoderAuditReference,
  type CategoricalDecoderAuditReferenceRequest,
} from './research/categorical-decoder-audit-reference.js';
export {
  selectSymbolicFtVectorStride,
  type SymbolicFtVectorStrideSelectionRequest,
} from './research/symbolic-ft-vector-stride-selection.js';
export {
  compilePackedSyndromeXor,
  type PackedReadoutRegister,
  type PackedSyndromeXorRequest,
} from './research/ft-packed-syndrome-xor.js';
export {
  optimizeFtSyndromeLayout,
  type FtSyndromeLayoutPackingRequest,
} from './research/ft-syndrome-layout-packing.js';
export {
  certifyFtVectorSyndromeLayout,
  type FtVectorSyndromeLayoutRequest,
} from './research/ft-vector-syndrome-layout.js';
export {
  optimizeFtVectorLaneAlignment,
  type FtVectorLaneAlignmentRequest,
} from './research/ft-vector-lane-alignment.js';
export {
  compareFtVectorSyndromeCodesign,
  type FtVectorSyndromeCodesignRequest,
} from './research/ft-vector-syndrome-codesign.js';
export {
  evaluateFtSyndromeAluCost,
  type FtSyndromeAluCostRequest,
} from './research/ft-syndrome-alu-cost.js';
export {
  selectFtVectorSyndromeCost,
  type FtVectorSyndromeCostSelectionRequest,
} from './research/ft-vector-syndrome-cost-selection.js';
export {
  certifyExactSequentialHeralding,
  type ExactSequentialHeraldingRequest,
} from './research/exact-sequential-heralding.js';
export {
  optimizeExactSyndromeCutoffs,
  type ExactSyndromeCutoffAllocationRequest,
} from './research/exact-syndrome-cutoff-allocation.js';
export {
  certifyEarlySwitchSyndromeDeadline,
  type EarlySwitchSyndromeDeadlineRequest,
} from './research/exact-early-switch-syndrome-deadline.js';
export { compareExactSyndromeSwitchPolicies } from './research/exact-syndrome-switch-comparison.js';
export {
  certifyExactTwoSubsetDurationCoupling,
  type ExactTwoSubsetDurationCouplingRequest,
  type DurationMass,
} from './research/exact-two-subset-duration-coupling.js';
export {
  certifyExactCorrelatedSubsetDeadline,
  type ExactCorrelatedSubsetDeadlineRequest,
} from './research/exact-correlated-subset-deadline.js';
export {
  certifyIndependentDurationBlocks,
  type IndependentDurationBlocksRequest,
} from './research/exact-independent-duration-blocks.js';
export {
  certifyExactSyndromeBlockDeadline,
  type ExactSyndromeBlockDeadlineRequest,
} from './research/exact-syndrome-block-deadline.js';
export {
  certifyHeraldRateConfidence,
  type HeraldRateConfidenceRequest,
} from './research/independent-herald-rate-confidence.js';
export {
  certifyConfidenceBoundSyndromeDeadline,
  type ConfidenceBoundSyndromeDeadlineRequest,
} from './research/confidence-bound-syndrome-deadline.js';
export {
  simulateHeraldCalibration,
  type SimulatedHeraldCalibrationRequest,
} from './research/simulated-herald-calibration.js';
export {
  simulateConfidenceSyndromeDeadline,
  type SimulatedConfidenceSyndromeDeadlineRequest,
} from './research/simulated-confidence-syndrome-deadline.js';
export {
  verifySimulatedSyndromeDeadlineReplay,
  type SimulatedSyndromeDeadlineReport,
  type SimulatedSyndromeReplayBudget,
} from './research/simulated-syndrome-deadline-replay.js';
export {
  certifyPrimeCssLogicalBasis,
  certifyPrimeCssDistance,
  type PrimeCssLogicalCode,
  type PrimeCssDistanceRequest,
} from './research/prime-css-logical-certificate.js';
export {
  certifyPrimeCssSingleSiteLookup,
  type PrimeCssSingleSiteLookupRequest,
} from './research/prime-css-single-site-lookup.js';
export {
  certifyPrimeCssExactCapacity,
  type PrimeCssExactCapacityRequest,
} from './research/prime-css-exact-code-capacity.js';
export {
  certifyPrimeCssWeightTwoDecoder,
  type PrimeCssWeightTwoDecoderRequest,
} from './research/prime-css-weight-two-decoder.js';
export {
  certifyPrimeCssTransversalClifford,
  type CenteredPrimeClifford,
  type PrimeCssTransversalCliffordRequest,
} from './research/prime-css-transversal-clifford.js';
export {
  certifyPrimeCssTransversalSum,
  type PrimeCssTransversalSumRequest,
} from './research/prime-css-transversal-sum.js';
export {
  certifyPrimeCssEncodedCliffordProgram,
  type PrimeCssEncodedCliffordProgramRequest,
  type PrimeCssEncodedCliffordOperation,
} from './research/prime-css-encoded-clifford-program.js';
export {
  certifyPrimeCssTransversalFaultContainment,
  type PrimeCssTransversalFaultContainmentRequest,
} from './research/prime-css-transversal-fault-containment.js';
export {
  replayPrimeCssSingleLocationFaults,
  type PrimeCssSingleFaultReplayRequest,
} from './research/prime-css-single-fault-replay.js';
export {
  certifyPrimeCssWeightTwoNoiseBracket,
  type PrimeCssWeightTwoNoiseBracketRequest,
} from './research/prime-css-weight-two-noise-bracket.js';
export {
  crosscheckPrimeCssCapacityBracket,
  type PrimeCssCapacityBracketCrosscheckRequest,
} from './research/prime-css-capacity-bracket-crosscheck.js';
export {
  certifyPrimeCssSingleFaultRisk,
  type PrimeCssSingleFaultRiskRequest,
} from './research/prime-css-single-fault-risk.js';
export {
  certifyPrimeCssMarginalFaultRisk,
  type PrimeCssMarginalFaultRiskRequest,
} from './research/prime-css-marginal-fault-risk.js';
export {
  selectPrimeCssProgramRisk,
  type PrimeCssProgramRiskSelectionRequest,
} from './research/prime-css-program-risk-selection.js';
export {
  compilePrimeCssPhysicalLayers,
  type PrimeCssPhysicalGate,
} from './research/prime-css-physical-layer-ledger.js';
export {
  certifyPrimeCssLayerCapacitySchedule,
  type PrimeCssLayerCapacityScheduleRequest,
} from './research/prime-css-layer-capacity-schedule.js';
export {
  selectPrimeCssDeadlineRisk,
  type PrimeCssDeadlineRiskSelectionRequest,
} from './research/prime-css-deadline-risk-selection.js';
export {
  certifyPrimeCssScheduledIdleFaultRisk,
  type PrimeCssScheduledIdleFaultRiskRequest,
} from './research/prime-css-scheduled-idle-fault-risk.js';
export {
  selectPrimeCssScheduledRisk,
  type PrimeCssScheduledRiskSelectionRequest,
} from './research/prime-css-scheduled-risk-selection.js';
export {
  certifyQutritPhaseMagicInjection,
  type QutritPhaseMagicInjectionRequest,
} from './research/qutrit-phase-magic-injection.js';
export {
  certifyQutritCssEncodedMagicInjection,
  type QutritCssEncodedMagicInjectionRequest,
} from './research/qutrit-css-encoded-magic-injection.js';
export {
  selectQutritEncodedMagicSupply,
  type QutritEncodedMagicSupplyRequest,
} from './research/qutrit-encoded-magic-supply.js';
export {
  selectQutritStochasticMagicSupply,
  type QutritStochasticMagicSupplyRequest,
} from './research/qutrit-stochastic-magic-supply.js';
export {
  certifyQutritMagicAcceptanceConfidence,
  type QutritMagicAcceptanceConfidenceRequest,
} from './research/qutrit-magic-acceptance-confidence.js';
export {
  simulateQutritMagicSupply,
  type SimulatedQutritMagicSupplyRequest,
} from './research/simulated-qutrit-magic-supply.js';
export {
  verifySimulatedQutritMagicSupplyReplay,
  type SimulatedQutritMagicSupplyReport,
  type QutritMagicSupplyReplayBudget,
} from './research/qutrit-simulated-magic-supply-replay.js';
export {
  certifyQutritEncodedInjectionSchedule,
  type QutritEncodedInjectionScheduleRequest,
} from './research/qutrit-encoded-injection-schedule.js';
export {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './research/subspace-finite-depth-accessibility.js';
export {
  optimizeSubspaceFiniteDepthOrder,
  type SubspaceFiniteDepthOrderSearchRequest,
} from './research/subspace-finite-depth-order-search.js';
export {
  simulateSubspaceBasisSeededOrder,
  type SubspaceBasisSeededOrderSimulationRequest,
} from './research/subspace-basis-seeded-order-simulation.js';
export {
  compareSubspaceOrderMatchedAblation,
  type SubspaceOrderMatchedAblationRequest,
} from './research/subspace-order-matched-ablation.js';
export {
  simulateSubspaceOrderFiniteShotAblation,
  type SubspaceOrderFiniteShotAblationRequest,
} from './research/subspace-order-finite-shot-ablation.js';
export {
  certifySubspaceOrderShotConfidence,
  type SubspaceOrderShotConfidenceRequest,
} from './research/subspace-order-shot-confidence.js';
export {
  optimizeSubspaceBudgetedFiberSequence,
  type SubspaceBudgetedFiberSequenceRequest,
} from './research/subspace-budgeted-fiber-sequence.js';
export {
  optimizeSubspaceKernelBudgetedSequence,
  type SubspaceKernelBudgetedSequenceRequest,
} from './research/subspace-kernel-budgeted-sequence.js';
export {
  selectSubspaceMinimumStructuralQualityCost,
  type SubspaceMinimumStructuralQualityCostRequest,
} from './research/subspace-minimum-structural-quality-cost.js';
export {
  selectSubspaceTopologyQuality,
  type SubspaceTopologyQualitySelectionRequest,
} from './research/subspace-topology-quality-selection.js';
export {
  compareSubspaceTopologyBudgetAblation,
  type SubspaceTopologyBudgetAblationRequest,
} from './research/subspace-topology-budget-ablation.js';
export {
  admitSubspaceStructuralTarget,
  type SubspaceStructuralTargetAdmissionRequest,
} from './research/subspace-structural-target-admission.js';
export { searchSubspaceStructuralTargetCost } from './research/subspace-structural-target-cost-search.js';
export {
  deriveCanonicalSubspaceKernelCosts,
  type SubspaceKernelCostDerivationRequest,
} from './research/subspace-kernel-budgeted-sequence.js';
export {
  selectSubspaceKernelTargetCost,
  type SubspaceKernelTargetCostRequest,
} from './research/subspace-kernel-target-cost.js';
export {
  crosscheckSubspaceStructuralWelfare,
  type SubspaceStructuralWelfareCrosscheckRequest,
} from './research/subspace-structural-welfare-crosscheck.js';
export {
  certifySubspaceKernelTargetWelfare,
  type SubspaceKernelTargetWelfareRequest,
} from './research/subspace-kernel-target-welfare.js';
export {
  selectSubspaceBasisSeededAngleGrid,
  type SubspaceBasisSeededAngleGridRequest,
} from './research/subspace-basis-seeded-angle-grid.js';
export {
  compareSubspaceMatchedOrderAngleGrid,
  type SubspaceMatchedOrderAngleGridRequest,
} from './research/subspace-matched-order-angle-grid.js';
export {
  simulateSubspaceAngleGridHeldoutShots,
  type SubspaceAngleGridHeldoutShotsRequest,
} from './research/subspace-angle-grid-heldout-shots.js';
export {
  certifySubspaceHeldoutAngleGridConfidence,
  type SubspaceHeldoutAngleGridConfidenceRequest,
} from './research/subspace-heldout-angle-grid-confidence.js';
export {
  verifySubspaceHeldoutAngleGridReplay,
  type SubspaceHeldoutAngleGridReport,
  type SubspaceHeldoutReplayBudget,
} from './research/subspace-heldout-angle-grid-replay.js';
export {
  certifySubspaceLeadingSupportOrder,
  type SubspaceLeadingSupportOrderRequest,
} from './research/subspace-leading-support-order.js';
export {
  certifySubspaceSmallAngleNoncancellation,
  type SubspaceSmallAngleNoncancellationRequest,
} from './research/subspace-small-angle-noncancellation.js';
export { simulateSubspaceSmallAngleWitness } from './research/subspace-small-angle-simulation-witness.js';
export {
  certifySubspaceSmallAngleObjectiveMass,
  type SubspaceSmallAngleObjectiveMassRequest,
} from './research/subspace-small-angle-objective-mass.js';
export {
  certifySubspaceAnalyticShotBudget,
  type SubspaceAnalyticShotBudgetRequest,
} from './research/subspace-analytic-shot-budget.js';
export { certifySubspaceCoefficientAwareAngle } from './research/subspace-coefficient-aware-angle.js';
export {
  selectSubspaceAnalyticOrder,
  type SubspaceAnalyticOrderSelectionRequest,
} from './research/subspace-analytic-order-selection.js';
export {
  selectSubspaceAnalyticResource,
  type SubspaceAnalyticResourceSelectionRequest,
} from './research/subspace-analytic-resource-selection.js';
export {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from './research/exact-independent-shot-minimum.js';
export {
  certifySubspaceNumericalShotMinimum,
  type SubspaceNumericalShotMinimumRequest,
} from './research/subspace-numerical-shot-minimum.js';
export {
  compareSubspaceAnalyticNumericalShots,
  type SubspaceAnalyticNumericalShotComparisonRequest,
} from './research/subspace-analytic-numerical-shot-comparison.js';
export {
  optimizePropagatedJobShopMakespan,
  type PropagatedJobShopMakespanRequest,
} from './research/job-shop-propagated-makespan.js';
export {
  verifyJobShopPropagationProof,
  type JobShopPropagationReplayRequest,
} from './research/job-shop-propagation-proof-replay.js';
export {
  optimizeFixedIntervalCapacity,
  type FixedIntervalTask,
  type FixedIntervalCapacityRequest,
} from './research/fixed-interval-capacity-flow.js';
export {
  verifyFixedIntervalFlow,
  type FixedIntervalFlowReport,
} from './research/fixed-interval-flow-replay.js';
export {
  optimizeFixedIntervalEligibleAssignment,
  type FixedIntervalEligibleAssignmentRequest,
} from './research/fixed-interval-eligible-assignment.js';
export {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from './research/fixed-interval-conflict-qubo.js';
export {
  verifyFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboReport,
} from './research/fixed-interval-conflict-qubo-replay.js';
export {
  certifyFixedIntervalGuardedSweep,
  type FixedIntervalGuardedSweepRequest,
} from './research/fixed-interval-guarded-sweep.js';
export {
  applyIntervalGuardedXRotation,
  simulateFixedIntervalGuardedSweep,
  type FixedIntervalGuardedSweepSimulationRequest,
} from './research/fixed-interval-guarded-sweep-simulation.js';
export {
  optimizeFixedIntervalGuardedOrder,
  type FixedIntervalGuardedOrderSearchRequest,
} from './research/fixed-interval-guarded-order-search.js';
export {
  compareFixedIntervalGuardedShots,
  type FixedIntervalGuardedShotComparisonRequest,
} from './research/fixed-interval-guarded-shot-comparison.js';
export {
  compileFixedIntervalGuardedLogicalSweep,
  type FixedIntervalGuardedLogicalCompileRequest,
  type IntervalGuardedLogicalGate,
} from './research/fixed-interval-guarded-logical-compile.js';
export {
  verifyFixedIntervalGuardedLogicalSweep,
  type FixedIntervalGuardedLogicalReport,
} from './research/fixed-interval-guarded-logical-replay.js';
export {
  simulateFixedIntervalGuardedLogicalSweep,
  type FixedIntervalGuardedLogicalSimulationRequest,
} from './research/fixed-interval-guarded-logical-simulation.js';
export {
  compareFixedIntervalGuardedLogicalShotCost,
  type FixedIntervalGuardedLogicalShotCostRequest,
} from './research/fixed-interval-guarded-logical-shot-cost.js';
export {
  compileFixedIntervalGuardedCleanAncillaSweep,
  type FixedIntervalGuardedCleanAncillaCompileRequest,
  type IntervalGuardedAncillaGate,
} from './research/fixed-interval-guarded-clean-ancilla-compile.js';
export {
  verifyFixedIntervalGuardedCleanAncillaSweep,
  type FixedIntervalGuardedCleanAncillaReport,
} from './research/fixed-interval-guarded-clean-ancilla-replay.js';
export {
  simulateFixedIntervalGuardedCleanAncillaSweep,
  type FixedIntervalGuardedCleanAncillaSimulationRequest,
} from './research/fixed-interval-guarded-clean-ancilla-simulation.js';
export {
  compileFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTCompileRequest,
  type IntervalGuardedCliffordTGate,
} from './research/fixed-interval-guarded-clifford-t-compile.js';
export {
  simulateFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTSimulationRequest,
} from './research/fixed-interval-guarded-clifford-t-simulation.js';
export {
  scheduleFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTScheduleRequest,
} from './research/fixed-interval-guarded-clifford-t-schedule.js';
export {
  verifyFixedIntervalGuardedCliffordTSchedule,
  type FixedIntervalGuardedCliffordTScheduleReport,
} from './research/fixed-interval-guarded-clifford-t-schedule-replay.js';
export {
  selectFixedIntervalGuardedTypedMagicSupply,
  type FixedIntervalGuardedTypedMagicSupplyRequest,
} from './research/fixed-interval-guarded-typed-magic-supply.js';
export {
  selectFixedIntervalGuardedStochasticMagicCohort,
  type FixedIntervalGuardedStochasticMagicCohortRequest,
  type FixedIntervalGuardedStochasticPool,
} from './research/fixed-interval-guarded-stochastic-magic-cohort.js';
export {
  certifyFixedIntervalGuardedRobustPreparation,
  type FixedIntervalGuardedRobustPreparationRequest,
} from './research/fixed-interval-guarded-robust-preparation.js';
export {
  selectFixedIntervalGuardedRobustOrderMenu,
  type FixedIntervalGuardedRobustOrderMenuRequest,
} from './research/fixed-interval-guarded-robust-order-menu.js';
export type { PendingFixedIntervalAuditRequest } from './core/quantum-scheduler.js';
export type { PendingFixedIntervalGuardedAuditRequest } from './core/quantum-scheduler.js';
export type { PendingFixedIntervalCliffordTAuditRequest } from './core/quantum-scheduler.js';
export type { PendingFixedIntervalRobustAuditRequest } from './core/quantum-scheduler.js';
export type { PendingFixedIntervalRobustOrderMenuAuditRequest } from './core/quantum-scheduler.js';
export {
  compileFixedIntervalGlobalCapacityQubo,
  type FixedIntervalGlobalCapacityQuboRequest,
} from './research/fixed-interval-global-capacity-qubo.js';
export {
  verifyFixedIntervalGlobalCapacityQubo,
  type FixedIntervalGlobalCapacityQuboReport,
} from './research/fixed-interval-global-capacity-qubo-replay.js';
export type { PendingFixedIntervalGlobalCapacityQuboAuditRequest } from './core/quantum-scheduler.js';
export {
  simulateFixedIntervalGlobalCapacityQaoa,
  type FixedIntervalGlobalCapacityQaoaSimulationRequest,
} from './research/fixed-interval-global-capacity-qaoa-simulation.js';
export {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from './research/fixed-interval-global-capacity-guarded-sweep.js';
export {
  applyGlobalIntervalGuardedXRotation,
  simulateFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSimulationRequest,
} from './research/fixed-interval-global-capacity-guarded-simulation.js';
export {
  compileFixedIntervalGlobalCapacityGuardedLogicalSweep,
  type FixedIntervalGlobalCapacityGuardedLogicalCompileRequest,
  type GlobalGuardedLogicalGate,
} from './research/fixed-interval-global-capacity-guarded-logical-compile.js';
export {
  verifyFixedIntervalGlobalCapacityGuardedLogicalSweep,
  type FixedIntervalGlobalCapacityGuardedLogicalReport,
} from './research/fixed-interval-global-capacity-guarded-logical-replay.js';
export {
  simulateFixedIntervalGlobalCapacityGuardedLogicalSweep,
  type FixedIntervalGlobalCapacityGuardedLogicalSimulationRequest,
} from './research/fixed-interval-global-capacity-guarded-logical-simulation.js';
export type { PendingFixedIntervalGlobalGuardedAuditRequest } from './core/quantum-scheduler.js';
export type { PendingFixedIntervalGlobalGuardedLogicalAuditRequest } from './core/quantum-scheduler.js';
export {
  optimizeFixedIntervalGlobalCapacityGuardedOrder,
  type FixedIntervalGlobalCapacityGuardedOrderSearchRequest,
} from './research/fixed-interval-global-capacity-guarded-order-search.js';
export {
  compareFixedIntervalGlobalCapacityGuardedShotCost,
  type FixedIntervalGlobalCapacityGuardedShotCostRequest,
} from './research/fixed-interval-global-capacity-guarded-shot-cost.js';
export {
  compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep,
  type FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest,
} from './research/fixed-interval-global-capacity-guarded-clean-ancilla-compile.js';
export {
  verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep,
  type FixedIntervalGlobalCapacityGuardedCleanAncillaReport,
} from './research/fixed-interval-global-capacity-guarded-clean-ancilla-replay.js';
export {
  compileFixedIntervalGlobalCapacityGuardedCliffordT,
  type FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest,
} from './research/fixed-interval-global-capacity-guarded-clifford-t-compile.js';
export {
  simulateFixedIntervalGlobalCapacityGuardedCliffordT,
  type FixedIntervalGlobalCapacityGuardedCliffordTSimulationRequest,
} from './research/fixed-interval-global-capacity-guarded-clifford-t-simulation.js';
export {
  scheduleFixedIntervalGlobalCapacityGuardedCliffordT,
  type FixedIntervalGlobalCapacityGuardedCliffordTScheduleRequest,
} from './research/fixed-interval-global-capacity-guarded-clifford-t-schedule.js';
export { verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule } from './research/fixed-interval-global-capacity-guarded-clifford-t-schedule-replay.js';
export {
  certifyCssFiniteSyndromeConfinement,
  type CssFiniteSyndromeConfinementRequest,
} from './research/css-finite-syndrome-confinement.js';
export {
  verifyCssFiniteSyndromeConfinement,
  type CssFiniteSyndromeConfinementReport,
} from './research/css-finite-syndrome-confinement-replay.js';
export {
  certifyCssFiniteDecoderContraction,
  type CssFiniteDecoderContractionRequest,
} from './research/css-finite-decoder-contraction.js';
export {
  verifyCssFiniteDecoderContraction,
  type CssFiniteDecoderContractionReport,
} from './research/css-finite-decoder-contraction-replay.js';
export {
  certifyFiniteConnectedRegionCloseness,
  type FiniteConnectedRegionClosenessRequest,
} from './research/finite-connected-region-closeness.js';
export {
  decodeCssFiniteShadow,
  type CssFiniteShadowDecoderRequest,
} from './research/css-finite-shadow-decoder.js';
export {
  verifyCssFiniteShadowDecoder,
  type CssFiniteShadowDecoderReport,
} from './research/css-finite-shadow-decoder-replay.js';
export {
  certifyCssFiniteShadowContraction,
  type CssFiniteShadowContractionRequest,
} from './research/css-finite-shadow-contraction.js';
export {
  verifyFiniteConnectedRegionCloseness,
  type FiniteConnectedRegionClosenessReport,
} from './research/finite-connected-region-closeness-replay.js';
export {
  certifyCssFiniteDecoderBipartiteLocality,
  type CssFiniteDecoderBipartiteLocalityRequest,
} from './research/css-finite-decoder-bipartite-locality.js';
export {
  auditCssFiniteSingleShotStructure,
  type CssFiniteSingleShotStructuralAuditRequest,
} from './research/css-finite-single-shot-structural-audit.js';
export {
  selectCssFiniteShadowClosenessCap,
  type CssFiniteShadowCapSelectionRequest,
} from './research/css-finite-shadow-cap-selection.js';
export {
  auditCssFiniteSingleShotDistance,
  type CssFiniteSingleShotDistanceAuditRequest,
} from './research/css-finite-single-shot-distance-audit.js';
export {
  evaluateSingleShotConditionalExactEnvelope,
  type SingleShotConditionalExactEnvelopeRequest,
} from './research/single-shot-conditional-exact-envelope.js';
export {
  auditCssFiniteSingleShotConditionalResources,
  type CssFiniteSingleShotConditionalResourceAuditRequest,
} from './research/css-finite-single-shot-conditional-resource-audit.js';
export {
  auditCssFiniteSingleShotBothSectors,
  type CssFiniteSingleShotBothSectorAuditRequest,
} from './research/css-finite-single-shot-both-sector-audit.js';
export {
  auditCssFiniteBothSectorConditionalEnvelope,
  type CssFiniteBothSectorConditionalEnvelopeRequest,
} from './research/css-finite-both-sector-conditional-envelope.js';
export {
  evaluateCssFiniteStochasticSingleShotMemory,
  type CssFiniteStochasticSingleShotMemoryRequest,
} from './research/css-finite-stochastic-single-shot-memory.js';
export {
  verifyCssFiniteStochasticSingleShotMemory,
  type CssFiniteStochasticSingleShotMemoryReport,
} from './research/css-finite-stochastic-single-shot-memory-replay.js';
export {
  compareCssFiniteShadowMatchedMemory,
  type CssFiniteShadowMatchedMemoryRequest,
} from './research/css-finite-shadow-matched-memory.js';
export {
  compareCssFiniteShadowMemoryTradeoff,
  type CssFiniteShadowMemoryTradeoffRequest,
} from './research/css-finite-shadow-memory-tradeoff.js';
export {
  selectCssFiniteShadowMemoryCap,
  type CssFiniteShadowMemoryCapSelectionRequest,
} from './research/css-finite-shadow-memory-cap-selection.js';
export {
  certifyCssFiniteMemoryPrefixHorizon,
  type CssFiniteMemoryPrefixHorizonRequest,
} from './research/css-finite-memory-prefix-horizon.js';
export {
  compileCssFiniteJointFaultDistribution,
  type CssFiniteJointFaultDistributionRequest,
} from './research/css-finite-joint-fault-distribution.js';
export {
  verifyCssFiniteJointFaultDistribution,
  type CssFiniteJointFaultDistributionReport,
} from './research/css-finite-joint-fault-distribution-replay.js';
export {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './research/css-finite-joint-fault-memory.js';
export {
  verifyCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryReport,
} from './research/css-finite-joint-fault-memory-replay.js';
export {
  compareCssFiniteJointMarginalMemory,
  type CssFiniteJointMarginalMemoryComparisonRequest,
} from './research/css-finite-joint-marginal-memory-comparison.js';
export {
  compareCssFiniteJointLocationSensitivity,
  type CssFiniteJointLocationSensitivityRequest,
} from './research/css-finite-joint-location-sensitivity.js';
export {
  selectCssFiniteJointMitigationPortfolio,
  type CssFiniteJointMitigationPortfolioRequest,
} from './research/css-finite-joint-mitigation-portfolio.js';
export { compileCssFiniteJointFaultDistributionGrouped } from './research/css-finite-joint-fault-distribution.js';
export * from './research/css-finite-time-varying-mitigation-portfolio.js';
export * from './research/css-finite-joint-memory-prefix-horizon.js';
export * from './research/css-finite-joint-round-order-menu.js';
export * from './research/css-finite-joint-round-order-exhaustive.js';
export * from './research/css-finite-joint-round-order-menu-replay.js';
export * from './research/finite-fault-cluster-density.js';
export * from './research/finite-fault-cluster-density-replay.js';
export * from './research/css-finite-syndrome-representative-contraction.js';
export * from './research/css-finite-syndrome-representative-contraction-replay.js';
export * from './research/css-finite-single-shot-two-condition-audit.js';
export * from './research/css-finite-diagonal-fault-blocks.js';
export * from './research/css-finite-diagonal-two-condition-audit.js';
export * from './research/css-finite-diagonal-fault-blocks-replay.js';

export {
  evaluateCzzdRationalTemplate,
  type CzzdRationalTemplateRequest,
  type CzzdRationalSpherePoint,
} from './research/czzd-rational-template.js';

export {
  verifyCzzdRationalTemplate,
  type CzzdRationalTemplateReport,
} from './research/czzd-rational-template-replay.js';

export {
  evaluateCzzdRationalizedTemplate,
  type CzzdRationalizedTemplateRequest,
} from './research/czzd-rationalized-template.js';

export {
  verifyCzzdRationalizedTemplate,
  type CzzdRationalizedTemplateReport,
} from './research/czzd-rationalized-template-replay.js';

export {
  certifyCzzdRationalTarget,
  type CzzdRationalTargetCertificateRequest,
} from './research/czzd-rational-target-certificate.js';

export {
  verifyCzzdRationalTarget,
  type CzzdRationalTargetReport,
} from './research/czzd-rational-target-certificate-replay.js';

export {
  auditCzzdExactRationalSU8,
  certifyCzzdExactRationalTarget,
  type CzzdExactRationalTargetRequest,
} from './research/czzd-exact-rational-target.js';

export {
  planCzzdCertifiedInstanceResources,
  type CzzdCertifiedInstanceResourcePlanRequest,
  type CzzdInstanceLayerResource,
} from './research/czzd-certified-instance-resource-plan.js';

export {
  encodeCzzdRationalSphereChart,
  decodeCzzdRationalSpherePoint,
  type CzzdRationalSphereChart,
} from './research/czzd-rational-sphere-codec.js';

export {
  compileCzzdRationalChartManifest,
  encodeCzzdRationalChartManifest,
  type CzzdChartManifestRequest,
} from './research/czzd-rational-chart-manifest.js';

export {
  selectCzzdRationalChartMenu,
  type CzzdRationalChartMenuRequest,
} from './research/czzd-rational-chart-menu.js';

export {
  projectCzzdSignedCayleyToSU8,
  type CzzdSignedCayleyProjectionRequest,
} from './research/czzd-signed-cayley-projection.js';

export { certifyCzzdModularRegularityReference } from './research/czzd-modular-regularity-reference.js';

export {
  projectCzzdModularSignedCayleyToSU8,
  type CzzdModularSignedCayleyProjectionRequest,
} from './research/czzd-modular-signed-cayley-projection.js';

export {
  verifyCzzdModularRegularityReference,
  type CzzdModularReferenceReport,
} from './research/czzd-modular-reference-replay.js';

export {
  verifyCzzdSignedCayleyProjection,
  type CzzdSignedCayleyProjectionReport,
} from './research/czzd-signed-cayley-projection-replay.js';

export {
  verifyCzzdModularCayleyProjection,
  type CzzdModularCayleyProjectionReport,
} from './research/czzd-modular-cayley-projection-replay.js';

export {
  certifyCzzdHomogeneousModularResultant,
  certifyCzzdHomogeneousModularSquareFree,
  type CzzdHomogeneousModularResultantRequest,
} from './research/czzd-homogeneous-modular-resultant.js';

export {
  verifyCzzdHomogeneousModularResultant,
  type CzzdHomogeneousResultantReport,
} from './research/czzd-homogeneous-resultant-replay.js';

export { certifyCzzdModularBasisTraceReference } from './research/czzd-modular-basis-trace-reference.js';

export { certifyCzzdModularBlockDegeneracyReference } from './research/czzd-modular-block-degeneracy-reference.js';

export { certifyCzzdModularOutputSymmetryReference } from './research/czzd-modular-output-symmetry-reference.js';

export { certifyCzzdModularBasisRegularityReference } from './research/czzd-modular-basis-regularity-reference.js';

export {
  admitCzzdProjectedBasisConditions,
  type CzzdProjectedBasisAdmissionRequest,
} from './research/czzd-projected-basis-admission.js';

export {
  certifyCzzdDyadicModularTestPoint,
  type CzzdDyadicModularTestPointRequest,
} from './research/czzd-dyadic-modular-test-point.js';

export { certifyCzzdModularTestPointRegularityReference } from './research/czzd-modular-test-point-regularity-reference.js';

export {
  admitCzzdProjectedTestPoint,
  type CzzdProjectedTestPointAdmissionRequest,
} from './research/czzd-projected-test-point-admission.js';

export { constructCzzdExactReferenceReflections } from './research/czzd-exact-reference-reflections.js';

export {
  certifyCzzdRationalBalancedCubic,
  type CzzdRationalBalancedCubicRequest,
} from './research/czzd-rational-balanced-cubic.js';

export {
  isolateCzzdRationalProjectiveCubicRoots,
  type CzzdRationalProjectiveCubicRootRequest,
} from './research/czzd-rational-projective-cubic-roots.js';

export {
  verifyCzzdRationalProjectiveCubicRoots,
  type CzzdRationalProjectiveCubicRootReport,
} from './research/czzd-rational-projective-cubic-roots-replay.js';

export {
  censusCzzdBalancedInputLines,
  type CzzdBalancedRootCensusRequest,
} from './research/czzd-balanced-root-census.js';

export {
  certifyCzzdRationalOutputSymmetrySign,
  type CzzdRationalOutputSymmetrySignRequest,
} from './research/czzd-rational-output-symmetry-sign.js';

export {
  constructCzzdRationalOutputSymmetryPolynomials,
  type CzzdRationalOutputSymmetryPolynomialRequest,
} from './research/czzd-rational-output-symmetry-polynomials.js';

export {
  verifyCzzdRationalOutputSymmetryPolynomials,
  type CzzdRationalOutputSymmetryPolynomialReport,
} from './research/czzd-rational-output-symmetry-polynomials-replay.js';

export {
  censusCzzdBalancedOutputSigns,
  type CzzdBalancedOutputSignCensusRequest,
} from './research/czzd-balanced-output-sign-census.js';

export {
  reduceCzzdSymmetryPolynomialsModuloCubic,
  type CzzdSymmetryPolynomialReductionRequest,
} from './research/czzd-symmetry-polynomial-reduction.js';

export {
  certifyCzzdSturmTarskiQuery,
  type CzzdSturmTarskiQueryRequest,
} from './research/czzd-exact-sturm-tarski-query.js';

export { verifyCzzdSingleRootTarskiQuery } from './research/czzd-single-root-sign-replay.js';

export {
  searchCzzdBalancedOutputSignMenu,
  type CzzdBalancedOutputSignMenuRequest,
} from './research/czzd-balanced-output-sign-menu.js';

export {
  verifyCzzdSymmetryPolynomialReduction,
  type CzzdSymmetryPolynomialReductionReport,
} from './research/czzd-symmetry-polynomial-reduction-replay.js';

export { certifyCzzdExactReferenceEndpointSign } from './research/czzd-exact-reference-endpoint-sign.js';

export {
  compileCertifiedCzzdNativeArtifact,
  type CzzdNativeLocalGate,
  type CzzdNativePairGate,
  type CzzdNativeSlot,
} from './core/qpu/czzd-native-artifact.js';

export {
  verifyCertifiedCzzdNativeArtifact,
  type CzzdNativeArtifactReport,
} from './core/qpu/czzd-native-artifact-replay.js';

export {
  selectCzzdDyadicBracketRefinementPoint,
  type CzzdDyadicBracketRefinementPointRequest,
} from './research/czzd-dyadic-bracket-refinement-point.js';

export {
  certifyCzzdBalancedBracketInteriorSign,
  type CzzdBalancedBracketInteriorSignRequest,
} from './research/czzd-balanced-bracket-interior-sign.js';

export {
  certifyCzzdProjectedTargetError,
  type CzzdProjectedTargetErrorCertificateRequest,
} from './research/czzd-projected-target-error-certificate.js';

export {
  certifyCzzdProjectionSynthesisErrorPipeline,
  type CzzdProjectionSynthesisErrorPipelineRequest,
} from './research/czzd-projection-synthesis-error-pipeline.js';

export {
  verifyCzzdProjectedTargetError,
  type CzzdProjectedTargetErrorReport,
} from './research/czzd-projected-target-error-replay.js';

export {
  verifyCzzdProjectionSynthesisErrorPipeline,
  type CzzdProjectionSynthesisErrorPipelineReport,
} from './research/czzd-projection-synthesis-error-pipeline-replay.js';

export {
  certifyCzzdPositiveSignRemainder,
  type CzzdPositiveSignRemainderRequest,
} from './research/czzd-positive-sign-remainder.js';

export {
  verifyCzzdPositiveSignRemainder,
  type CzzdPositiveSignRemainderReport,
} from './research/czzd-positive-sign-remainder-replay.js';

export {
  certifyCzzdBalancedAlgebraicQuerySign,
  type CzzdBalancedAlgebraicQuerySignRequest,
} from './research/czzd-balanced-algebraic-query-sign.js';

export { certifyCzzdExactReferenceMidpointSign } from './research/czzd-exact-reference-midpoint-sign.js';

export {
  scheduleCertifiedCzzdNativeBatch,
  type CzzdNativeBatchScheduleRequest,
} from './core/qpu/czzd-native-batch-schedule.js';

export {
  verifyCertifiedCzzdNativeBatchSchedule,
  type CzzdNativeBatchScheduleReport,
} from './core/qpu/czzd-native-batch-schedule-replay.js';

export {
  selectCzzdNativePlacementMenu,
  type CzzdNativePlacement,
  type CzzdNativePlacementMenuRequest,
} from './core/qpu/czzd-native-placement-menu.js';

export {
  verifyCzzdNativePlacementMenu,
  type CzzdNativePlacementMenuReport,
} from './core/qpu/czzd-native-placement-menu-replay.js';

export {
  evaluateFiniteSelectiveBinaryFrameDecoder,
  type FiniteSelectiveBinaryFrameDecoderRequest,
  type FiniteBinaryFrameLaw,
} from './research/finite-selective-binary-frame-decoder.js';

export {
  verifyFiniteSelectiveBinaryFrameDecoder,
  type FiniteSelectiveBinaryFrameDecoderReport,
} from './research/finite-selective-binary-frame-decoder-replay.js';

export {
  searchFiniteBinaryFrameEncoders,
  type FiniteBinaryFrameEncoderSearchRequest,
} from './research/finite-binary-frame-encoder-search.js';

export {
  verifyFiniteBinaryFrameEncoderSearch,
  type FiniteBinaryFrameEncoderSearchReport,
} from './research/finite-binary-frame-encoder-search-replay.js';

export {
  optimizeFiniteBinaryFramePublicMixture,
  type FiniteBinaryFramePublicMixtureRequest,
} from './research/finite-binary-frame-public-mixture.js';

export {
  verifyFiniteBinaryFramePublicMixture,
  type FiniteBinaryFramePublicMixtureReport,
} from './research/finite-binary-frame-public-mixture-replay.js';

export {
  compileFiniteBellPatchFrameLaw,
  type FiniteBellPatchFrameLawRequest,
} from './research/finite-bell-patch-frame-law.js';

export {
  certifyFiniteBinaryFrameOneBitSupportingLine,
  type FiniteBinaryFrameOneBitSupportingLineRequest,
} from './research/finite-binary-frame-one-bit-supporting-line.js';

export {
  evaluateFiniteBellPatchColumnParityRule,
  type FiniteBellPatchColumnParityRuleRequest,
} from './research/finite-bell-patch-column-parity-rule.js';

export {
  certifyFiniteBellPatchMessageBudget,
  type FiniteBellPatchMessageBudgetCertificateRequest,
} from './research/finite-bell-patch-message-budget-certificate.js';

export {
  verifyFiniteBinaryFrameOneBitSupportingLine,
  type FiniteBinaryFrameOneBitSupportingLineReport,
} from './research/finite-binary-frame-one-bit-converse-replay.js';

export {
  verifyFiniteBellPatchFrameLaw,
  type FiniteBellPatchFrameLawReport,
} from './research/finite-bell-patch-frame-law-replay.js';

export {
  verifyFiniteBellPatchMessageBudget,
  type FiniteBellPatchMessageBudgetReport,
} from './research/finite-bell-patch-message-budget-replay.js';

export { compileFiniteRepeatedParityFrameLaw } from './research/finite-repeated-parity-frame-law.js';

export { certifyFiniteRepeatedParityMessageBudget } from './research/finite-repeated-parity-message-budget.js';

export {
  verifyFiniteRepeatedParityMessageBudget,
  type FiniteRepeatedParityMessageBudgetReport,
} from './research/finite-repeated-parity-message-budget-replay.js';

export {
  compileFiniteHeterogeneousParityFrameLaw,
  type FiniteHeterogeneousParityFrameLawRequest,
} from './research/finite-heterogeneous-parity-frame-law.js';

export {
  verifyFiniteHeterogeneousParityFrameLaw,
  type FiniteHeterogeneousParityFrameLawReport,
} from './research/finite-heterogeneous-parity-frame-law-replay.js';

export {
  certifyFiniteBinaryFrameMessageProfile,
  type FiniteBinaryFrameMessageProfileRequest,
} from './research/finite-binary-frame-message-profile.js';

export {
  verifyFiniteBinaryFrameMessageProfile,
  type FiniteBinaryFrameMessageProfileReport,
} from './research/finite-binary-frame-message-profile-replay.js';

export {
  certifyFiniteCommonModeCollapseTail,
  type FiniteCommonModeCollapseTailRequest,
} from './research/finite-common-mode-collapse-tail.js';

export {
  verifyFiniteCommonModeCollapseTail,
  type FiniteCommonModeCollapseTailReport,
} from './research/finite-common-mode-collapse-tail-replay.js';

export {
  certifyFiniteDependenceRobustCollapseBound,
  type FiniteDependenceRobustCollapseBoundRequest,
} from './research/finite-dependence-robust-collapse-bound.js';

export {
  verifyFiniteDependenceRobustCollapseBound,
  type FiniteDependenceRobustCollapseBoundReport,
  type FiniteCollapseAttainmentAtom,
} from './research/finite-dependence-robust-collapse-replay.js';

export {
  certifyFiniteBlockCollapseUnionBudget,
  type FiniteBlockCollapseUnionBudgetRequest,
} from './research/finite-block-collapse-union-budget.js';

export {
  verifyFiniteBlockCollapseUnionBudget,
  type FiniteBlockCollapseUnionBudgetReport,
} from './research/finite-block-collapse-union-budget-replay.js';

export {
  optimizeFiniteRiskAwareBlockAllocation,
  type FiniteRiskAwareBlockAllocationRequest,
} from './research/finite-risk-aware-block-allocation.js';

export {
  verifyFiniteRiskAwareBlockAllocation,
  type FiniteRiskAwareBlockAllocationReport,
} from './research/finite-risk-aware-block-allocation-replay.js';

export {
  compileRiskAwareBlockPlacement,
  type RiskAwareBlockPlacementRequest,
} from './core/qpu/risk-aware-block-placement.js';

export {
  verifyRiskAwareBlockPlacement,
  type RiskAwareBlockPlacementReport,
} from './core/qpu/risk-aware-block-placement-replay.js';

export {
  certifyFiniteDistinctQubitLifetimeRisk,
  type FiniteDistinctQubitLifetimeRiskRequest,
} from './research/finite-distinct-qubit-lifetime-risk.js';

export {
  verifyFiniteDistinctQubitLifetimeRisk,
  type FiniteDistinctQubitLifetimeRiskReport,
} from './research/finite-distinct-qubit-lifetime-risk-replay.js';

export {
  optimizeRiskAwareDynamicBlockPlacement,
  type RiskAwareDynamicBlockPlacementRequest,
} from './core/qpu/risk-aware-dynamic-block-placement.js';

export {
  verifyRiskAwareDynamicBlockPlacement,
  type RiskAwareDynamicBlockPlacementReport,
} from './core/qpu/risk-aware-dynamic-block-placement-replay.js';

export {
  optimizeFiniteRiskAwareBlockPartitionMenu,
  type FiniteRiskAwareBlockPartitionMenuRequest,
} from './research/finite-risk-aware-block-partition-menu.js';

export {
  verifyFiniteRiskAwareBlockPartitionMenu,
  type FiniteRiskAwareBlockPartitionMenuReport,
} from './research/finite-risk-aware-block-partition-menu-replay.js';

export {
  compileRiskAwarePartitionPlacement,
  type RiskAwarePartitionPlacementRequest,
} from './core/qpu/risk-aware-partition-placement.js';

export {
  verifyRiskAwarePartitionPlacement,
  type RiskAwarePartitionPlacementReport,
} from './core/qpu/risk-aware-partition-placement-replay.js';

export {
  certifyPrimeMatrixProductDistanceCriterion,
  type PrimeMatrixProductDistanceCriterionRequest,
} from './research/prime-matrix-product-distance-criterion.js';

export {
  certifyPrimeLinearDistanceBySupport,
  type PrimeLinearDistanceBySupportRequest,
} from './research/prime-linear-distance-by-support.js';

export {
  verifyPrimeMatrixProductDistanceCriterion,
  type PrimeMatrixProductDistanceCriterionReport,
} from './research/prime-matrix-product-distance-replay.js';

export {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './research/quadratic-finite-field.js';

export {
  certifyQuadraticMatrixProductQuantumCode,
  type QuadraticMatrixProductQuantumCodeRequest,
} from './research/quadratic-matrix-product-quantum-code.js';

export {
  verifyQuadraticMatrixProductQuantumCode,
  type QuadraticMatrixProductQuantumCodeReport,
} from './research/quadratic-matrix-product-quantum-code-replay.js';

export {
  createBinaryExtensionField,
  type BinaryExtensionFieldRequest,
} from './research/binary-extension-field.js';

export {
  certifyBinaryExtensionHermitianSupportCode,
  type BinaryExtensionHermitianSupportCodeRequest,
} from './research/binary-extension-hermitian-support-code.js';

export { certifyMatrixProductPaperG1QuantumCode } from './research/matrix-product-paper-g1-quantum-code.js';

export {
  verifyBinaryExtensionHermitianSupportCode,
  type BinaryExtensionHermitianSupportCodeReport,
} from './research/binary-extension-hermitian-support-code-replay.js';

export {
  verifyMatrixProductPaperG1QuantumCode,
  type MatrixProductPaperG1QuantumCodeReport,
} from './research/matrix-product-paper-g1-quantum-code-replay.js';

export {
  certifyBinaryGrsMatrixProductEquality,
  type BinaryGrsConstituent,
  type BinaryGrsMatrixProductEqualityRequest,
} from './research/binary-grs-matrix-product-equality-criterion.js';

export {
  certifyBinaryExtensionHermitianDualContainment,
  type BinaryExtensionHermitianDualContainmentRequest,
} from './research/binary-extension-hermitian-dual-containment.js';

export { certifyBinaryGrsMatrixProductQuantumBound } from './research/binary-grs-matrix-product-quantum-bound.js';

export { certifyMatrixProductPaperGrsQuantumParameters } from './research/matrix-product-paper-grs-quantum-parameters.js';

export {
  verifyBinaryGrsMatrixProductEquality,
  type BinaryGrsMatrixProductEqualityReport,
} from './research/binary-grs-matrix-product-equality-replay.js';

export {
  verifyBinaryExtensionHermitianDualContainment,
  type BinaryExtensionHermitianDualContainmentReport,
} from './research/binary-extension-hermitian-dual-containment-replay.js';

export {
  verifyBinaryGrsMatrixProductQuantumBound,
  type BinaryGrsMatrixProductQuantumBoundReport,
} from './research/binary-grs-matrix-product-quantum-bound-replay.js';

export { findBinaryGrsMatrixProductOneDefectWitness } from './research/binary-grs-matrix-product-one-defect-witness.js';

export {
  verifyBinaryGrsMatrixProductOneDefectWitness,
  type BinaryGrsMatrixProductOneDefectWitnessReport,
} from './research/binary-grs-matrix-product-one-defect-replay.js';

export { certifyMatrixProductPaperG2OneDefectQuantumCode } from './research/matrix-product-paper-g2-one-defect-quantum-code.js';

export {
  certifyQuadraticGrsMatrixProductEquality,
  type QuadraticGrsConstituent,
  type QuadraticGrsMatrixProductEqualityRequest,
} from './research/quadratic-grs-matrix-product-equality-criterion.js';

export {
  certifyQuadraticHermitianDualContainment,
  type QuadraticHermitianDualContainmentRequest,
} from './research/quadratic-hermitian-dual-containment.js';

export { certifyMatrixProductPaperG4QuantumBracket } from './research/matrix-product-paper-g4-quantum-bracket.js';

export {
  certifyQuadraticGrsNextDistance,
  type QuadraticGrsNextDistanceRequest,
} from './research/quadratic-grs-next-distance-criterion.js';

export {
  verifyQuadraticHermitianDualContainment,
  type QuadraticHermitianDualContainmentReport,
} from './research/quadratic-hermitian-dual-containment-replay.js';

export {
  verifyQuadraticGrsMatrixProductEqualityWitness,
  type QuadraticGrsMatrixProductEqualityReport,
} from './research/quadratic-grs-matrix-product-equality-witness-replay.js';

export {
  verifyMatrixProductPaperG4QuantumBracket,
  type MatrixProductPaperG4QuantumBracketReport,
} from './research/matrix-product-paper-g4-quantum-bracket-replay.js';

export { certifyMatrixProductPaperG10QuantumBracket } from './research/matrix-product-paper-g10-quantum-bracket.js';

export { auditMatrixProductPaperGf49Realizations } from './research/matrix-product-paper-gf49-realization-audit.js';

export {
  verifyMatrixProductPaperGf49RealizationAudit,
  type MatrixProductPaperGf49AuditReport,
} from './research/matrix-product-paper-gf49-realization-audit-replay.js';

export {
  searchBinaryGrsProjectedOneDefectWitness,
  type BinaryGrsProjectedOneDefectSearchRequest,
} from './research/binary-grs-projected-one-defect-search.js';

export {
  planCircuitBoundaryElasticSimulation,
  type CircuitBoundaryElasticSimulationRequest,
} from './research/circuit-boundary-elastic-simulation-plan.js';

export {
  verifyCircuitBoundaryElasticSimulation,
  type CircuitBoundaryElasticSimulationReport,
} from './research/circuit-boundary-elastic-simulation-plan-replay.js';

export {
  verifyBinaryGrsProjectedOneDefectWitness,
  type BinaryGrsProjectedOneDefectSearchReport,
} from './research/binary-grs-projected-one-defect-replay.js';

export { certifyMatrixProductPaperG10ProjectedQuantumDistance } from './research/matrix-product-paper-g10-projected-quantum-distance.js';

export {
  certifyStateVectorNodeMemoryMenu,
  type StateVectorNodeMemoryMenuRequest,
} from './research/state-vector-node-memory-menu.js';

export {
  verifyStateVectorNodeMemoryMenu,
  type StateVectorNodeMemoryMenuReport,
} from './research/state-vector-node-memory-menu-replay.js';

export {
  compileElasticStateVectorBatchPlan,
  type ElasticStateVectorBatchPlanRequest,
} from './core/qpu/elastic-state-vector-batch-plan.js';

export {
  verifyElasticStateVectorBatchPlan,
  type ElasticStateVectorBatchPlanReport,
} from './core/qpu/elastic-state-vector-batch-plan-replay.js';

export {
  certifyCircuitBatchCheckpoint,
  type CircuitBatchManifestEntry,
  type CircuitBatchCompletionRecord,
  type CircuitBatchCheckpointRequest,
} from './research/circuit-batch-checkpoint-ledger.js';

export {
  verifyCircuitBatchCheckpoint,
  planCircuitBatchRecovery,
  type CircuitBatchCheckpointReport,
  type CircuitBatchRecoveryRequest,
} from './research/circuit-batch-checkpoint-replay.js';

export {
  verifyCircuitBatchRecovery,
  type CircuitBatchRecoveryReport,
} from './research/circuit-batch-recovery-replay.js';

export {
  compileElasticStateVectorBatchRecovery,
  type ElasticStateVectorBatchRecoveryRequest,
} from './core/qpu/elastic-state-vector-batch-recovery.js';

export {
  verifyElasticStateVectorBatchRecovery,
  type ElasticStateVectorBatchRecoveryReport,
} from './core/qpu/elastic-state-vector-batch-recovery-replay.js';

export {
  certifyProjectedLinearResidualCorrection,
  type ProjectedLinearResidualCorrectionRequest,
} from './research/projected-linear-residual-correction.js';

export {
  verifyProjectedLinearResidualCorrection,
  type ProjectedLinearResidualCorrectionReport,
} from './research/projected-linear-residual-correction-replay.js';

export {
  certifyProjectedOdeHistorySystem,
  type ProjectedOdeHistorySystemRequest,
} from './research/projected-ode-history-system.js';

export {
  verifyProjectedOdeHistorySystem,
  type ProjectedOdeHistorySystemReport,
} from './research/projected-ode-history-system-replay.js';

export {
  certifyProjectedLinearQueryProxy,
  type ProjectedLinearQueryProxyRequest,
} from './research/projected-linear-query-proxy.js';

export {
  verifyProjectedLinearQueryProxy,
  type ProjectedLinearQueryProxyReport,
} from './research/projected-linear-query-proxy-replay.js';

export { certifyProjectedOdeInitialRowScaling } from './research/projected-ode-initial-row-scaling.js';

export {
  verifyProjectedOdeInitialRowScaling,
  type ProjectedOdeInitialRowScalingReport,
} from './research/projected-ode-initial-row-scaling-replay.js';

export {
  certifyWeightedTaylorOdeBlockSystem,
  type WeightedTaylorOdeBlockSystemRequest,
} from './research/weighted-taylor-ode-block-system.js';

export {
  verifyWeightedTaylorOdeBlockSystem,
  type WeightedTaylorOdeBlockSystemReport,
} from './research/weighted-taylor-ode-block-system-replay.js';

export {
  certifyExactBlockEncodingNormBound,
  type ExactBlockEncodingNormBoundRequest,
} from './research/exact-block-encoding-norm-bound.js';

export {
  verifyExactBlockEncodingNormBound,
  type ExactBlockEncodingNormBoundReport,
} from './research/exact-block-encoding-norm-bound-replay.js';

export { certifyWeightedTaylorOdeBlockNorm } from './research/weighted-taylor-ode-block-norm.js';

export { certifyProjectedLinearNormalizedQueryPlan } from './research/projected-linear-normalized-query-plan.js';

export {
  verifyProjectedLinearNormalizedQueryPlan,
  type ProjectedLinearNormalizedQueryPlanReport,
} from './research/projected-linear-normalized-query-plan-replay.js';

export {
  certifyTimeDependentVolterraOdeBlockSystem,
  type TimeDependentVolterraOdeBlockSystemRequest,
} from './research/time-dependent-volterra-ode-block-system.js';

export {
  verifyTimeDependentVolterraOdeBlockSystem,
  type TimeDependentVolterraOdeBlockSystemReport,
} from './research/time-dependent-volterra-ode-block-system-replay.js';

export { certifyTimeDependentVolterraOdeBlockNorm } from './research/time-dependent-volterra-ode-block-norm.js';

export {
  planVolterraOdeGridResources,
  type VolterraOdeGridResourcePlanRequest,
} from './research/volterra-ode-grid-resource-plan.js';

export {
  verifyVolterraOdeGridResources,
  type VolterraOdeGridResourcePlanReport,
} from './research/volterra-ode-grid-resource-plan-replay.js';

export { compileProjectedLinearPlanningArtifact } from './core/qpu/projected-linear-planning-artifact.js';

export {
  verifyProjectedLinearPlanningArtifact,
  type ProjectedLinearPlanningArtifactReport,
} from './core/qpu/projected-linear-planning-artifact-replay.js';

export {
  certifyExactHermitianPsdFactor,
  type ExactHermitianPsdFactorRequest,
} from './research/exact-hermitian-psd-factor.js';

export {
  verifyExactHermitianPsdFactor,
  type ExactHermitianPsdFactorReport,
} from './research/exact-hermitian-psd-factor-replay.js';

export {
  certifyComplexDephasingSdp,
  type ComplexDephasingSdpCertificateRequest,
} from './research/complex-dephasing-sdp-certificate.js';

export {
  verifyComplexDephasingSdp,
  type ComplexDephasingSdpCertificateReport,
} from './research/complex-dephasing-sdp-certificate-replay.js';

export {
  certifyComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionProofRequest,
} from './research/complex-dephasing-one-bit-partition-proof.js';

export {
  verifyComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionProofReport,
} from './research/complex-dephasing-one-bit-partition-proof-replay.js';

export {
  certifyComplexDephasingPhaseConsistentRecovery,
  type ComplexDephasingPhaseConsistentRecoveryRequest,
} from './research/complex-dephasing-phase-consistent-recovery.js';

export {
  verifyComplexDephasingPhaseConsistentRecovery,
  type ComplexDephasingPhaseConsistentRecoveryReport,
} from './research/complex-dephasing-phase-consistent-replay.js';

export {
  searchComplexDephasingSdpWitnesses,
  type ComplexDephasingSdpWitnessSearchRequest,
} from './research/complex-dephasing-sdp-witness-search.js';

export {
  verifyComplexDephasingSdpWitnessSearch,
  type ComplexDephasingSdpWitnessSearchReport,
} from './research/complex-dephasing-sdp-witness-search-replay.js';

export {
  searchComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionSearchRequest,
} from './research/complex-dephasing-one-bit-partition-search.js';

export {
  verifyComplexDephasingOneBitPartitionSearch,
  type ComplexDephasingOneBitPartitionSearchReport,
} from './research/complex-dephasing-one-bit-partition-search-replay.js';

export { compileComplexDephasingRecoveryPlanningArtifact } from './core/qpu/complex-dephasing-recovery-planning-artifact.js';

export {
  verifyComplexDephasingRecoveryPlanningArtifact,
  type ComplexDephasingRecoveryPlanningArtifactReport,
} from './core/qpu/complex-dephasing-recovery-planning-artifact-replay.js';

export {
  certifyComplexDephasingComplementaryDual,
  type ComplexDephasingComplementaryDualRequest,
} from './research/complex-dephasing-complementary-dual.js';

export {
  verifyComplexDephasingComplementaryDual,
  type ComplexDephasingComplementaryDualReport,
} from './research/complex-dephasing-complementary-dual-replay.js';

export { refineComplexDephasingOneBitPartition } from './research/complex-dephasing-partition-complementary-refinement.js';

export {
  verifyComplexDephasingPartitionComplementaryRefinement,
  type ComplexDephasingPartitionComplementaryRefinementReport,
} from './research/complex-dephasing-partition-complementary-refinement-replay.js';

export {
  certifyShorDecodeFirstTerminalRecovery,
  type ShorPhysicalPauli,
  type ShorDecodeFirstTerminalRecoveryRequest,
} from './research/shor-decode-first-terminal-recovery.js';

export {
  verifyShorDecodeFirstTerminalRecovery,
  type ShorDecodeFirstTerminalRecoveryReport,
} from './research/shor-decode-first-terminal-recovery-replay.js';

export {
  certifyShorTerminalRecoveryFidelityControls,
  type ShorTerminalRecoveryFidelityControlsRequest,
} from './research/shor-terminal-recovery-fidelity-controls.js';

export {
  verifyShorTerminalRecoveryFidelityControls,
  type ShorTerminalRecoveryFidelityControlsReport,
} from './research/shor-terminal-recovery-fidelity-controls-replay.js';

export {
  shorDecodeFirstCoherentCircuit,
  type ShorCoherentGate,
  type ShorDecodeFirstCoherentCircuit,
} from './research/shor-decode-first-coherent-circuit.js';

export {
  certifyShorDecodeFirstCoherentFaultAudit,
  type ShorDecodeFirstCoherentFaultAuditRequest,
} from './research/shor-decode-first-coherent-fault-audit.js';

export {
  verifyShorDecodeFirstCoherentFaultAudit,
  type ShorDecodeFirstCoherentFaultAuditReport,
} from './research/shor-decode-first-coherent-fault-audit-replay.js';

export {
  compileShorTerminalRecoveryPlanningArtifact,
  type ShorTerminalRecoveryPlanningRequest,
} from './core/qpu/shor-terminal-recovery-planning-artifact.js';

export {
  verifyShorTerminalRecoveryPlanningArtifact,
  type ShorTerminalRecoveryPlanningArtifactReport,
} from './core/qpu/shor-terminal-recovery-planning-artifact-replay.js';

export {
  certifyShorCoherentFaultProbabilityEnvelope,
  type ShorCoherentFaultProbabilityEnvelopeRequest,
} from './research/shor-coherent-fault-probability-envelope.js';

export {
  verifyShorCoherentFaultProbabilityEnvelope,
  type ShorCoherentFaultProbabilityEnvelopeReport,
} from './research/shor-coherent-fault-probability-envelope-replay.js';

export {
  compileShorTerminalRiskGatedPlan,
  type ShorTerminalRiskGatedPlanRequest,
} from './core/qpu/shor-terminal-risk-gated-plan.js';

export {
  verifyShorTerminalRiskGatedPlan,
  type ShorTerminalRiskGatedPlanReport,
} from './core/qpu/shor-terminal-risk-gated-plan-replay.js';

export {
  shorConventionalCoherentCircuit,
  type ShorConventionalGate,
  type ShorConventionalCoherentCircuitRequest,
} from './research/shor-conventional-coherent-circuit.js';

export {
  certifyShorConventionalCoherentFaultAudit,
  type ShorConventionalCoherentFaultAuditRequest,
} from './research/shor-conventional-coherent-fault-audit.js';

export {
  verifyShorConventionalCoherentFaultAudit,
  type ShorConventionalCoherentFaultAuditReport,
} from './research/shor-conventional-coherent-fault-audit-replay.js';

export {
  certifyShorCoherentRecoveryOrderComparison,
  type ShorCoherentRecoveryOrderComparisonRequest,
} from './research/shor-coherent-recovery-order-comparison.js';

export {
  verifyShorCoherentRecoveryOrderComparison,
  type ShorCoherentRecoveryOrderComparisonReport,
} from './research/shor-coherent-recovery-order-comparison-replay.js';

export {
  certifyShorCoherentRecoveryOrderFiniteRisk,
  type ShorCoherentRecoveryOrderFiniteRiskRequest,
} from './research/shor-coherent-recovery-order-finite-risk.js';

export {
  verifyShorCoherentRecoveryOrderFiniteRisk,
  type ShorCoherentRecoveryOrderFiniteRiskReport,
} from './research/shor-coherent-recovery-order-finite-risk-replay.js';

export {
  certifyShorCoherentDoubleFaultAudit,
  type ShorCoherentDoubleFaultAuditRequest,
} from './research/shor-coherent-double-fault-audit.js';

export {
  verifyShorCoherentDoubleFaultAudit,
  type ShorCoherentDoubleFaultAuditReport,
} from './research/shor-coherent-double-fault-audit-replay.js';

export {
  certifyShorCoherentSecondOrderRiskEnvelope,
  type ShorCoherentSecondOrderRiskEnvelopeRequest,
} from './research/shor-coherent-second-order-risk-envelope.js';

export {
  verifyShorCoherentSecondOrderRiskEnvelope,
  type ShorCoherentSecondOrderRiskEnvelopeReport,
} from './research/shor-coherent-second-order-risk-envelope-replay.js';

export {
  refineShorTerminalSecondOrderRiskGate,
  type ShorTerminalSecondOrderRiskGateRequest,
} from './core/qpu/shor-terminal-second-order-risk-gate.js';

export {
  verifyShorTerminalSecondOrderRiskGate,
  type ShorTerminalSecondOrderRiskGateReport,
} from './core/qpu/shor-terminal-second-order-risk-gate-replay.js';

export {
  certifyFiniteAdditiveWalshObstruction,
  type FiniteAdditiveWalshObstructionRequest,
} from './research/finite-additive-walsh-obstruction.js';

export {
  verifyFiniteAdditiveWalshObstruction,
  type FiniteAdditiveWalshObstructionReport,
} from './research/finite-additive-walsh-obstruction-replay.js';

export {
  certifyFiniteAffineParityResourceBound,
  type FiniteAffineParityResourceBoundRequest,
} from './research/finite-affine-parity-resource-bound.js';

export {
  verifyFiniteAffineParityResourceBound,
  type FiniteAffineParityResourceBoundReport,
} from './research/finite-affine-parity-resource-bound-replay.js';

export {
  certifyFinitePassivePhotonNumberObstruction,
  type FinitePassivePhotonNumberObstructionRequest,
} from './research/finite-passive-photon-number-obstruction.js';

export {
  verifyFinitePassivePhotonNumberObstruction,
  type FinitePassivePhotonNumberObstructionReport,
} from './research/finite-passive-photon-number-obstruction-replay.js';

export {
  certifyFinitePassiveNumberCumulantObstruction,
  type FinitePassiveNumberCumulantObstructionRequest,
  type FinitePhotonNumberDistribution,
} from './research/finite-passive-number-cumulant-obstruction.js';

export {
  verifyFinitePassiveNumberCumulantObstruction,
  type FinitePassiveNumberCumulantObstructionReport,
} from './research/finite-passive-number-cumulant-obstruction-replay.js';

export {
  certifyPassiveLinearRecoveryObstructionGate,
  type PassiveLinearRecoveryObstructionGateRequest,
} from './core/qpu/passive-linear-recovery-obstruction-gate.js';

export {
  verifyPassiveLinearRecoveryObstructionGate,
  type PassiveLinearRecoveryObstructionGateReport,
} from './core/qpu/passive-linear-recovery-obstruction-gate-replay.js';

export {
  certifyFiniteBpxDiscreteSpectralBracket,
  type FiniteBpxDiscreteSpectralBracketRequest,
} from './research/finite-bpx-discrete-spectral-bracket.js';

export {
  verifyFiniteBpxDiscreteSpectralBracket,
  type FiniteBpxDiscreteSpectralBracketReport,
} from './research/finite-bpx-discrete-spectral-bracket-replay.js';

export {
  searchFiniteBpxDyadicSpectralBracket,
  type FiniteBpxDyadicSpectralSearchRequest,
} from './research/finite-bpx-dyadic-spectral-search.js';

export {
  verifyFiniteBpxDyadicSpectralBracket,
  type FiniteBpxDyadicSpectralSearchReport,
} from './research/finite-bpx-dyadic-spectral-search-replay.js';

export { certifyFiniteBpxDirectConditionComparison } from './research/finite-bpx-direct-condition-comparison.js';

export {
  verifyFiniteBpxDirectConditionComparison,
  type FiniteBpxDirectConditionComparisonReport,
} from './research/finite-bpx-direct-condition-comparison-replay.js';

export {
  certifyFiniteBpxCommutingGradient,
  type FiniteBpxCommutingGradientRequest,
} from './research/finite-bpx-commuting-gradient.js';

export {
  verifyFiniteBpxCommutingGradient,
  type FiniteBpxCommutingGradientReport,
} from './research/finite-bpx-commuting-gradient-replay.js';

export {
  certifyFiniteBpxMinimumNormSolution,
  type FiniteBpxMinimumNormSolutionRequest,
} from './research/finite-bpx-minimum-norm-solution.js';

export {
  verifyFiniteBpxMinimumNormSolution,
  type FiniteBpxMinimumNormSolutionReport,
} from './research/finite-bpx-minimum-norm-solution-replay.js';

export {
  compileBpxFinitePlanningArtifact,
  type BpxFinitePlanningArtifactRequest,
} from './core/qpu/bpx-finite-planning-artifact.js';

export {
  verifyBpxFinitePlanningArtifact,
  type BpxFinitePlanningArtifactReport,
} from './core/qpu/bpx-finite-planning-artifact-replay.js';

export {
  colorCodeEdgeCapabilities,
  type ColorCodeEdgeCapability,
  type ColorCodeParityMeasurement,
} from './research/color-code-edge-capability.js';

export {
  certifyColorCodeMovableTwoPhaseTree,
  type ColorCodeMovableTwoPhaseTreeRequest,
} from './research/color-code-movable-two-phase-tree.js';

export {
  verifyColorCodeMovableTwoPhaseTree,
  type ColorCodeMovableTwoPhaseTreeReport,
} from './research/color-code-movable-two-phase-tree-replay.js';

export {
  enumerateColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeMenuRequest,
  type ColorCodeMovableTreeCandidate,
} from './research/color-code-movable-tree-menu.js';

export {
  verifyColorCodeMovableTreeMenu,
  type ColorCodeMovableTreeMenuReport,
} from './research/color-code-movable-tree-menu-replay.js';

export {
  solveColorCodeMovableMaximalLayer,
  type ColorCodeMovableMaximalLayerRequest,
} from './research/color-code-movable-maximal-layer.js';

export {
  verifyColorCodeMovableMaximalLayer,
  type ColorCodeMovableMaximalLayerReport,
} from './research/color-code-movable-maximal-layer-replay.js';

export {
  solveColorCodeMovableProgramSchedule,
  type ColorCodeMovableProgramScheduleRequest,
} from './research/color-code-movable-program-schedule.js';

export {
  verifyColorCodeMovableProgramSchedule,
  type ColorCodeMovableProgramScheduleReport,
} from './research/color-code-movable-program-schedule-replay.js';

export {
  compileColorCodeMovableProgramPlanningArtifact,
  type ColorCodeMovableProgramPlanningArtifactRequest,
} from './core/qpu/color-code-movable-program-planning-artifact.js';

export {
  verifyColorCodeMovableProgramPlanningArtifact,
  type ColorCodeMovableProgramPlanningArtifactReport,
} from './core/qpu/color-code-movable-program-planning-artifact-replay.js';

export {
  certifySingleRoundScalarCompositionObstruction,
  type SingleRoundScalarCompositionObstructionRequest,
} from './research/single-round-scalar-composition-obstruction.js';

export {
  verifySingleRoundScalarCompositionObstruction,
  type SingleRoundScalarCompositionObstructionReport,
} from './research/single-round-scalar-composition-obstruction-replay.js';

export {
  certifyDeclaredLogicalZCompositionRisk,
  type DeclaredLogicalZCompositionRiskRequest,
} from './research/declared-logical-z-composition-risk.js';

export {
  verifyDeclaredLogicalZCompositionRisk,
  type DeclaredLogicalZCompositionRiskReport,
} from './research/declared-logical-z-composition-risk-replay.js';

export {
  buildColorCodeEdgeRiskLedger,
  type ColorCodeEdgeRiskBound,
} from './research/color-code-edge-risk-ledger.js';

export {
  solveColorCodeMovableTimeOptimalProgram,
  type ColorCodeMovableTimeOptimalProgramRequest,
} from './research/color-code-movable-time-optimal-program.js';

export {
  verifyColorCodeMovableTimeOptimalProgram,
  type ColorCodeMovableTimeOptimalProgramReport,
} from './research/color-code-movable-time-optimal-program-replay.js';

export { compileColorCodeMovableTimePlanningArtifact } from './core/qpu/color-code-movable-time-planning-artifact.js';

export {
  verifyColorCodeMovableTimePlanningArtifact,
  type ColorCodeMovableTimePlanningArtifactReport,
} from './core/qpu/color-code-movable-time-planning-artifact-replay.js';

export {
  certifyColorCodeMovableTimeResourceFrontier,
  type ColorCodeMovableTimeResourceFrontierRequest,
} from './research/color-code-movable-time-resource-frontier.js';

export {
  verifyColorCodeMovableTimeResourceFrontier,
  type ColorCodeMovableTimeResourceFrontierReport,
} from './research/color-code-movable-time-resource-frontier-replay.js';

export {
  certifyDynamicLoopMappingDeadlineDistribution,
  type DynamicLoopMappingDeadlineDistributionRequest,
} from './research/dynamic-loop-mapping-deadline-distribution.js';

export {
  verifyDynamicLoopMappingDeadlineDistribution,
  type DynamicLoopMappingDeadlineDistributionReport,
} from './research/dynamic-loop-mapping-deadline-distribution-replay.js';

export {
  optimizeDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyRequest,
} from './research/dynamic-loop-deadline-policy.js';

export {
  verifyDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyReport,
} from './research/dynamic-loop-deadline-policy-replay.js';

export {
  optimizeDynamicLoopDeadlineRobustPolicy,
  type DynamicLoopDeadlineRobustPolicyRequest,
} from './research/dynamic-loop-deadline-robust-policy.js';

export {
  verifyDynamicLoopDeadlineRobustPolicy,
  type DynamicLoopDeadlineRobustPolicyReport,
} from './research/dynamic-loop-deadline-robust-policy-replay.js';

export { compileDynamicLoopDeadlinePlanningArtifact } from './core/qpu/dynamic-loop-deadline-planning-artifact.js';

export {
  verifyDynamicLoopDeadlinePlanningArtifact,
  type DynamicLoopDeadlinePlanningArtifactReport,
} from './core/qpu/dynamic-loop-deadline-planning-artifact-replay.js';

export {
  certifyDynamicLoopDeadlineAdaptivePolicy,
  type DynamicLoopDeadlineAdaptivePolicyRequest,
} from './research/dynamic-loop-deadline-adaptive-policy.js';

export {
  verifyDynamicLoopDeadlineAdaptivePolicy,
  type DynamicLoopDeadlineAdaptivePolicyReport,
} from './research/dynamic-loop-deadline-adaptive-policy-replay.js';

export {
  compileDynamicLoopAdaptiveDeadlineArtifact,
  type DynamicLoopAdaptiveDeadlineArtifactRequest,
} from './core/qpu/dynamic-loop-adaptive-deadline-artifact.js';

export {
  verifyDynamicLoopAdaptiveDeadlineArtifact,
  type DynamicLoopAdaptiveDeadlineArtifactReport,
} from './core/qpu/dynamic-loop-adaptive-deadline-artifact-replay.js';

export {
  compileFiniteFermiPolaronLlpMpo,
  type FiniteFermiPolaronLlpMpoRequest,
  type FermiLlpLocalOperator,
  type FermiLlpMpoEntry,
} from './research/finite-fermi-polaron-llp-mpo.js';

export {
  verifyFiniteFermiPolaronLlpMpo,
  type FiniteFermiPolaronLlpMpoReport,
} from './research/finite-fermi-polaron-llp-mpo-replay.js';

export {
  certifyFiniteFermiPolaronLlpDenseAudit,
  type FiniteFermiPolaronLlpDenseAuditRequest,
} from './research/finite-fermi-polaron-llp-dense-audit.js';

export {
  verifyFiniteFermiPolaronLlpDenseAudit,
  type FiniteFermiPolaronLlpDenseAuditReport,
} from './research/finite-fermi-polaron-llp-dense-audit-replay.js';

export {
  compileFiniteFrohlichPolaronLlpMpo,
  type FiniteFrohlichPolaronLlpMpoRequest,
  type FrohlichLlpLocalOperator,
  type FrohlichLlpMpoEntry,
} from './research/finite-frohlich-polaron-llp-mpo.js';

export {
  verifyFiniteFrohlichPolaronLlpMpo,
  type FiniteFrohlichPolaronLlpMpoReport,
} from './research/finite-frohlich-polaron-llp-mpo-replay.js';

export {
  certifyFiniteFrohlichPolaronLlpDenseAudit,
  type FiniteFrohlichPolaronLlpDenseAuditRequest,
} from './research/finite-frohlich-polaron-llp-dense-audit.js';

export {
  verifyFiniteFrohlichPolaronLlpDenseAudit,
  type FiniteFrohlichPolaronLlpDenseAuditReport,
} from './research/finite-frohlich-polaron-llp-dense-audit-replay.js';

export {
  certifyFiniteFrohlichPolaronLlpOperatorRank,
  type FiniteFrohlichPolaronLlpOperatorRankRequest,
} from './research/finite-frohlich-polaron-llp-operator-rank.js';

export {
  verifyFiniteFrohlichPolaronLlpOperatorRank,
  type FiniteFrohlichPolaronLlpOperatorRankReport,
} from './research/finite-frohlich-polaron-llp-operator-rank-replay.js';

export {
  compileFiniteFrohlichOperatorResourceArtifact,
  type FiniteFrohlichOperatorResourceArtifactRequest,
} from './core/qpu/finite-frohlich-operator-resource-artifact.js';

export {
  verifyFiniteFrohlichOperatorResourceArtifact,
  type FiniteFrohlichOperatorResourceArtifactReport,
} from './core/qpu/finite-frohlich-operator-resource-artifact-replay.js';

export {
  compileFiniteFrohlichPolaronLlpExactCompression,
  type FiniteFrohlichPolaronLlpExactCompressionRequest,
  type FrohlichCompressedLocalEntry,
} from './research/finite-frohlich-polaron-llp-exact-compression.js';

export {
  verifyFiniteFrohlichPolaronLlpExactCompression,
  type FiniteFrohlichPolaronLlpExactCompressionReport,
} from './research/finite-frohlich-polaron-llp-exact-compression-replay.js';

export { compileFiniteFrohlichOperatorSelectionArtifact } from './core/qpu/finite-frohlich-operator-selection-artifact.js';

export {
  verifyFiniteFrohlichOperatorSelectionArtifact,
  type FiniteFrohlichOperatorSelectionArtifactReport,
} from './core/qpu/finite-frohlich-operator-selection-artifact-replay.js';

export {
  scheduleDistributedBellDemand,
  type DistributedBellDemandScheduleRequest,
  type DistributedBellDemandGate,
  type DistributedBellSupplyWindow,
  type DistributedBellDemandTiming,
} from './research/distributed-bell-demand-schedule.js';

export {
  verifyDistributedBellDemandSchedule,
  type DistributedBellDemandScheduleReport,
} from './research/distributed-bell-demand-schedule-replay.js';

export {
  certifyDistributedBellDemandOutcomeGate,
  type DistributedBellDemandOutcomeGateRequest,
} from './research/distributed-bell-demand-outcome-gate.js';

export {
  verifyDistributedBellDemandOutcomeGate,
  type DistributedBellDemandOutcomeGateReport,
} from './research/distributed-bell-demand-outcome-gate-replay.js';

export {
  compileDistributedBellDemandPlanningArtifact,
  type DistributedBellDemandPlanningArtifactRequest,
} from './core/qpu/distributed-bell-demand-planning-artifact.js';

export {
  verifyDistributedBellDemandPlanningArtifact,
  type DistributedBellDemandPlanningArtifactReport,
} from './core/qpu/distributed-bell-demand-planning-artifact-replay.js';

export {
  certifyDistributedBellBufferArchitectureFrontier,
  type DistributedBellBufferArchitectureFrontierRequest,
} from './research/distributed-bell-buffer-architecture-frontier.js';

export {
  verifyDistributedBellBufferArchitectureFrontier,
  type DistributedBellBufferArchitectureFrontierReport,
} from './research/distributed-bell-buffer-architecture-frontier-replay.js';

export {
  certifyStagedBellServiceWindowCensus,
  type StagedBellServiceWindowCensusRequest,
} from './research/staged-bell-service-window-census.js';

export {
  verifyStagedBellServiceWindowCensus,
  type StagedBellServiceWindowCensusReport,
} from './research/staged-bell-service-window-census-replay.js';

export {
  compileDistributedBellTraceBoundPlanningArtifact,
  type DistributedBellTraceBoundPlanningArtifactRequest,
} from './core/qpu/distributed-bell-trace-bound-planning-artifact.js';

export {
  verifyDistributedBellTraceBoundPlanningArtifact,
  type DistributedBellTraceBoundPlanningArtifactReport,
} from './core/qpu/distributed-bell-trace-bound-planning-artifact-replay.js';

export {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from './research/higher-order-qbm-clamping.js';

export {
  certifyHigherOrderQbmClampingDenseAudit,
  type HigherOrderQbmClampingDenseAuditRequest,
  type HigherOrderQbmClampingReport,
} from './research/higher-order-qbm-clamping-dense-audit.js';

export {
  verifyHigherOrderQbmClampingDenseAudit,
  type HigherOrderQbmClampingDenseAuditReport,
} from './research/higher-order-qbm-clamping-dense-audit-replay.js';

export {
  verifyGibbsChebyshevPolynomial,
  type GibbsChebyshevReport,
} from './research/gibbs-chebyshev-certificate-replay.js';

export {
  verifyHigherOrderGibbsResource,
  type HigherOrderGibbsResourceReport,
} from './research/higher-order-gibbs-resource-replay.js';

export {
  compileHigherOrderQbmGibbsPlanningArtifact,
  type HigherOrderQbmGibbsPlanningArtifactRequest,
} from './core/qpu/higher-order-qbm-gibbs-planning-artifact.js';

export {
  verifyHigherOrderQbmGibbsPlanningArtifact,
  type HigherOrderQbmGibbsPlanningArtifactReport,
} from './core/qpu/higher-order-qbm-gibbs-planning-artifact-replay.js';

export {
  certifyHigherOrderQbmSurrogateGap,
  type HigherOrderQbmSurrogateGapRequest,
} from './research/higher-order-qbm-surrogate-gap.js';

export {
  verifyHigherOrderQbmSurrogateGap,
  type HigherOrderQbmSurrogateGapReport,
} from './research/higher-order-qbm-surrogate-gap-replay.js';

export {
  compileHigherOrderQbmSurrogateAdmissionArtifact,
  type HigherOrderQbmSurrogateAdmissionArtifactRequest,
} from './core/qpu/higher-order-qbm-surrogate-admission-artifact.js';

export {
  verifyHigherOrderQbmSurrogateAdmissionArtifact,
  type HigherOrderQbmSurrogateAdmissionArtifactReport,
} from './core/qpu/higher-order-qbm-surrogate-admission-artifact-replay.js';

export {
  verifyCssCleaningSequence,
  type CssCleaningSequenceReplayRequest,
  type CssCleaningSequenceReport,
} from './research/css-cleaning-sequence-replay.js';

export {
  verifyLocalCircuitSpread,
  type LocalCircuitSpreadReport,
} from './research/local-circuit-spread-replay.js';

export {
  certifyCssSignedCliffordPreservation,
  type CssSignedCliffordPreservationRequest,
  type CssSignedCliffordGate,
} from './research/css-signed-clifford-preservation.js';

export {
  verifyCssSignedCliffordPreservation,
  type CssSignedCliffordPreservationReport,
} from './research/css-signed-clifford-preservation-replay.js';

export {
  compileCssLocalityHierarchyPlanningArtifact,
  type CssLocalityHierarchyPlanningArtifactRequest,
} from './core/qpu/css-locality-hierarchy-planning-artifact.js';

export {
  verifyCssLocalityHierarchyPlanningArtifact,
  type CssLocalityHierarchyPlanningArtifactReport,
} from './core/qpu/css-locality-hierarchy-planning-artifact-replay.js';

export {
  certifyCssMaximalCleaningRegionSearch,
  type CssMaximalCleaningRegionSearchRequest,
} from './research/css-maximal-cleaning-region-search.js';

export {
  verifyCssMaximalCleaningRegionSearch,
  type CssMaximalCleaningRegionSearchReport,
} from './research/css-maximal-cleaning-region-search-replay.js';

export {
  compileCssCompleteLocalityHierarchyArtifact,
  type CssCompleteLocalityHierarchyArtifactRequest,
} from './core/qpu/css-complete-locality-hierarchy-artifact.js';

export {
  verifyCssCompleteLocalityHierarchyArtifact,
  type CssCompleteLocalityHierarchyArtifactReport,
} from './core/qpu/css-complete-locality-hierarchy-artifact-replay.js';

export {
  certifyQepAnticommutingPauliSearch,
  type QepAnticommutingPauliSearchRequest,
} from './research/qep-anticommuting-pauli-search.js';

export {
  verifyQepAnticommutingPauliSearch,
  type QepAnticommutingPauliReplayRequest,
  type QepAnticommutingPauliSearchReport,
} from './research/qep-anticommuting-pauli-search-replay.js';

export {
  certifyQepQubitwiseMeasurementGroups,
  type QepQubitwiseMeasurementGroupsRequest,
} from './research/qep-qubitwise-measurement-groups.js';

export {
  verifyQepQubitwiseMeasurementGroups,
  type QepQubitwiseMeasurementGroupsReport,
} from './research/qep-qubitwise-measurement-groups-replay.js';

export {
  verifyQepShotBudget,
  type QepShotBudgetReplayRequest,
  type QepShotBudgetReport,
} from './research/qep-shot-budget-replay.js';

export {
  certifyQepGroupedGradientBudget,
  type QepGroupedGradientBudgetRequest,
} from './research/qep-grouped-gradient-budget.js';

export {
  verifyQepGroupedGradientBudget,
  type QepGroupedGradientBudgetReport,
} from './research/qep-grouped-gradient-budget-replay.js';

export {
  compileQepGroupedGradientPlanningArtifact,
  type QepGroupedGradientPlanningArtifactRequest,
} from './core/qpu/qep-grouped-gradient-planning-artifact.js';

export {
  verifyQepGroupedGradientPlanningArtifact,
  type QepGroupedGradientPlanningArtifactReport,
} from './core/qpu/qep-grouped-gradient-planning-artifact-replay.js';

export {
  certifyQepGroupedDyadicConfidenceOptimization,
  type QepGroupedDyadicConfidenceOptimizationRequest,
} from './research/qep-grouped-dyadic-confidence-optimization.js';

export {
  verifyQepGroupedDyadicConfidenceOptimization,
  type QepGroupedDyadicConfidenceOptimizationReport,
} from './research/qep-grouped-dyadic-confidence-optimization-replay.js';

export {
  certifyQepGroupedDyadicResourceCap,
  type QepGroupedDyadicResourceCapRequest,
} from './research/qep-grouped-dyadic-resource-cap.js';

export {
  verifyQepGroupedDyadicResourceCap,
  type QepGroupedDyadicResourceCapReport,
} from './research/qep-grouped-dyadic-resource-cap-replay.js';

export {
  compileQepDyadicGradientPlanningArtifact,
  type QepDyadicGradientPlanningArtifactRequest,
} from './core/qpu/qep-dyadic-gradient-planning-artifact.js';

export {
  verifyQepDyadicGradientPlanningArtifact,
  type QepDyadicGradientPlanningArtifactReport,
} from './core/qpu/qep-dyadic-gradient-planning-artifact-replay.js';

export {
  verifyTemporalMemoryRank,
  type TemporalMemoryRankReport,
} from './research/temporal-memory-rank-replay.js';

export {
  certifyTemporalMemoryUnequalShotPlan,
  type TemporalMemoryUnequalShotPlanRequest,
} from './research/temporal-memory-unequal-shot-plan.js';

export {
  verifyTemporalMemoryUnequalShotPlan,
  type TemporalMemoryUnequalShotPlanReplayRequest,
  type TemporalMemoryUnequalShotPlanReport,
} from './research/temporal-memory-unequal-shot-plan-replay.js';

export {
  compileTemporalMemoryRankPlanningArtifact,
  type TemporalMemoryRankPlanningArtifactRequest,
} from './core/qpu/temporal-memory-rank-planning-artifact.js';

export {
  verifyTemporalMemoryRankPlanningArtifact,
  type TemporalMemoryRankPlanningArtifactReport,
} from './core/qpu/temporal-memory-rank-planning-artifact-replay.js';

export {
  verifyTemporalBilocalParity,
  type TemporalBilocalParityReplayRequest,
  type TemporalBilocalParityReport,
} from './research/temporal-bilocal-parity-replay.js';

export {
  certifyTemporalBilocalJointConfidence,
  type TemporalBilocalJointConfidenceRequest,
} from './research/temporal-bilocal-joint-confidence.js';

export {
  verifyTemporalBilocalJointConfidence,
  type TemporalBilocalJointConfidenceReport,
} from './research/temporal-bilocal-joint-confidence-replay.js';

export {
  compileTemporalBilocalMemoryAdmissionArtifact,
  type TemporalBilocalMemoryAdmissionArtifactRequest,
} from './core/qpu/temporal-bilocal-memory-admission-artifact.js';

export {
  verifyTemporalBilocalMemoryAdmissionArtifact,
  type TemporalBilocalMemoryAdmissionArtifactReport,
} from './core/qpu/temporal-bilocal-memory-admission-artifact-replay.js';

export {
  certifyTemporalMemoryScalableWeightedShotPlan,
  type TemporalMemoryScalableWeightedShotPlanRequest,
} from './research/temporal-memory-scalable-weighted-shot-plan.js';

export {
  verifyTemporalMemoryScalableWeightedShotPlan,
  type TemporalMemoryScalableWeightedShotPlanReport,
} from './research/temporal-memory-scalable-weighted-shot-plan-replay.js';

export {
  compileTemporalMemoryWeightedShotSelectionArtifact,
  type TemporalMemoryWeightedShotSelectionArtifactRequest,
} from './core/qpu/temporal-memory-weighted-shot-selection-artifact.js';

export {
  verifyTemporalMemoryWeightedShotSelectionArtifact,
  type TemporalMemoryWeightedShotSelectionArtifactReport,
} from './core/qpu/temporal-memory-weighted-shot-selection-artifact-replay.js';

export {
  certifyChargeCovariantCanonicalKossakowski,
  type ChargeCovariantCanonicalKossakowskiRequest,
} from './research/charge-covariant-canonical-kossakowski.js';

export {
  verifyChargeCovariantCanonicalKossakowski,
  type ChargeCovariantCanonicalKossakowskiReport,
} from './research/charge-covariant-canonical-kossakowski-replay.js';

export {
  compileChargeCanonicalGeneratorPlanningArtifact,
  type ChargeCanonicalGeneratorPlanningArtifactRequest,
} from './core/qpu/charge-canonical-generator-planning-artifact.js';

export {
  verifyChargeCanonicalGeneratorPlanningArtifact,
  type ChargeCanonicalGeneratorPlanningArtifactReport,
} from './core/qpu/charge-canonical-generator-planning-artifact-replay.js';

export {
  certifyChargeConservingDilationCovariance,
  type ChargeConservingDilationCovarianceRequest,
} from './research/charge-conserving-dilation-covariance.js';

export {
  verifyChargeConservingDilationCovariance,
  type ChargeConservingDilationCovarianceReport,
} from './research/charge-conserving-dilation-covariance-replay.js';

export {
  certifyChargeConservingDilationChannelSnapshot,
  type ChargeConservingDilationChannelSnapshotRequest,
} from './research/charge-conserving-dilation-channel-snapshot.js';

export {
  verifyChargeConservingDilationChannelSnapshot,
  type ChargeConservingDilationChannelSnapshotReport,
} from './research/charge-conserving-dilation-channel-snapshot-replay.js';

export {
  certifyChargeDilationTimeLocalGenerator,
  type ChargeDilationTimeLocalGeneratorRequest,
} from './research/charge-dilation-time-local-generator.js';

export {
  verifyChargeDilationTimeLocalGenerator,
  type ChargeDilationTimeLocalGeneratorReport,
} from './research/charge-dilation-time-local-generator-replay.js';

export {
  compileChargeDilationLocalGeneratorPlanningArtifact,
  type ChargeDilationLocalGeneratorPlanningArtifactRequest,
} from './core/qpu/charge-dilation-local-generator-planning-artifact.js';

export {
  verifyChargeDilationLocalGeneratorPlanningArtifact,
  type ChargeDilationLocalGeneratorPlanningArtifactReport,
} from './core/qpu/charge-dilation-local-generator-planning-artifact-replay.js';

export {
  certifyDynamicLoopDeadlineRobustAdaptive,
  type DynamicLoopDeadlineRobustAdaptiveRequest,
} from './research/dynamic-loop-deadline-robust-adaptive.js';

export {
  verifyDynamicLoopDeadlineRobustAdaptive,
  type DynamicLoopDeadlineRobustAdaptiveReport,
} from './research/dynamic-loop-deadline-robust-adaptive-replay.js';

export {
  compileDynamicLoopRobustAdaptiveDeadlineArtifact,
  type DynamicLoopRobustAdaptiveDeadlineArtifactRequest,
} from './core/qpu/dynamic-loop-robust-adaptive-deadline-artifact.js';

export {
  verifyDynamicLoopRobustAdaptiveDeadlineArtifact,
  type DynamicLoopRobustAdaptiveDeadlineArtifactReport,
} from './core/qpu/dynamic-loop-robust-adaptive-deadline-artifact-replay.js';

export {
  certifyDynamicLoopDeadlineMixedRobustAdaptive,
  type DynamicLoopDeadlineMixedRobustAdaptiveRequest,
} from './research/dynamic-loop-deadline-mixed-robust-adaptive.js';

export {
  verifyDynamicLoopDeadlineMixedRobustAdaptive,
  type DynamicLoopDeadlineMixedRobustAdaptiveReport,
} from './research/dynamic-loop-deadline-mixed-robust-adaptive-replay.js';

export {
  compileDynamicLoopMixedRobustDeadlineArtifact,
  type DynamicLoopMixedRobustDeadlineArtifactRequest,
} from './core/qpu/dynamic-loop-mixed-robust-deadline-artifact.js';

export {
  verifyDynamicLoopMixedRobustDeadlineArtifact,
  type DynamicLoopMixedRobustDeadlineArtifactReport,
} from './core/qpu/dynamic-loop-mixed-robust-deadline-artifact-replay.js';

export {
  certifyComplexDephasingCyclePenalty,
  type ComplexDephasingCyclePenaltyRequest,
} from './research/complex-dephasing-cycle-penalty.js';

export {
  verifyComplexDephasingCyclePenalty,
  type ComplexDephasingCyclePenaltyReport,
} from './research/complex-dephasing-cycle-penalty-replay.js';

export {
  certifyComplexDephasingCyclePacking,
  type ComplexDephasingCyclePackingRequest,
} from './research/complex-dephasing-cycle-packing.js';

export {
  verifyComplexDephasingCyclePacking,
  type ComplexDephasingCyclePackingReport,
} from './research/complex-dephasing-cycle-packing-replay.js';

export {
  refineComplexDephasingPartitionCycleBounds,
  type ComplexDephasingPartitionCycleRefinementRequest,
} from './research/complex-dephasing-partition-cycle-refinement.js';

export {
  verifyComplexDephasingPartitionCycleBounds,
  type ComplexDephasingPartitionCycleRefinementReport,
} from './research/complex-dephasing-partition-cycle-refinement-replay.js';

export {
  certifyComplexDephasingCompleteCyclePacking,
  type ComplexDephasingCompleteCyclePackingRequest,
} from './research/complex-dephasing-complete-cycle-packing.js';

export {
  verifyComplexDephasingCompleteCyclePacking,
  type ComplexDephasingCompleteCyclePackingReport,
} from './research/complex-dephasing-complete-cycle-packing-replay.js';

export {
  compileComplexDephasingCycleRecoveryAdmission,
  type ComplexDephasingCycleRecoveryAdmissionRequest,
} from './core/qpu/complex-dephasing-cycle-recovery-admission.js';

export {
  verifyComplexDephasingCycleRecoveryAdmission,
  type ComplexDephasingCycleRecoveryAdmissionReport,
} from './core/qpu/complex-dephasing-cycle-recovery-admission-replay.js';

export {
  certifyProjectiveQpeDeadlineRestarts,
  type ProjectiveQpeDeadlineRestartsRequest,
} from './research/projective-qpe-deadline-restarts.js';

export {
  verifyProjectiveQpeDeadlineRestarts,
  type ProjectiveQpeDeadlineRestartsReport,
} from './research/projective-qpe-deadline-restarts-replay.js';

export {
  optimizeProjectiveQpeDeadlineFilters,
  type ProjectiveQpeDeadlineFilterOptimizationRequest,
} from './research/projective-qpe-deadline-filter-optimization.js';

export {
  verifyProjectiveQpeDeadlineFilterOptimization,
  type ProjectiveQpeDeadlineFilterOptimizationReport,
} from './research/projective-qpe-deadline-filter-optimization-replay.js';

export {
  certifyProjectiveQpeAdaptiveRestartPolicy,
  type ProjectiveQpeAdaptiveRestartPolicyRequest,
} from './research/projective-qpe-adaptive-restart-policy.js';

export {
  verifyProjectiveQpeAdaptiveRestartPolicy,
  type ProjectiveQpeAdaptiveRestartPolicyReport,
} from './research/projective-qpe-adaptive-restart-policy-replay.js';

export {
  compileProjectiveQpeAdaptiveRestartArtifact,
  type ProjectiveQpeAdaptiveRestartArtifactRequest,
} from './core/qpu/projective-qpe-adaptive-restart-artifact.js';

export {
  verifyProjectiveQpeAdaptiveRestartArtifact,
  type ProjectiveQpeAdaptiveRestartArtifactReport,
} from './core/qpu/projective-qpe-adaptive-restart-artifact-replay.js';

export {
  certifyMonitoredSurfacePhaseParityProtocol,
  type MonitoredSurfacePhaseParityProtocolRequest,
} from './research/monitored-surface-phase-parity-protocol.js';

export {
  verifyMonitoredSurfacePhaseParityProtocol,
  type MonitoredSurfacePhaseParityProtocolReport,
} from './research/monitored-surface-phase-parity-protocol-replay.js';

export {
  optimizeMonitoredSurfaceLinearParity,
  type MonitoredSurfaceLinearParityOptimizationRequest,
} from './research/monitored-surface-linear-parity-optimization.js';

export {
  verifyMonitoredSurfaceLinearParity,
  type MonitoredSurfaceLinearParityOptimizationReport,
} from './research/monitored-surface-linear-parity-optimization-replay.js';

export {
  certifyMonitoredSurfaceLayoutCommunicationCost,
  type MonitoredSurfaceLayoutCommunicationCostRequest,
} from './research/monitored-surface-layout-communication-cost.js';

export {
  verifyMonitoredSurfaceLayoutCommunicationCost,
  type MonitoredSurfaceLayoutCommunicationCostReport,
} from './research/monitored-surface-layout-communication-cost-replay.js';

export {
  compileMonitoredSurfaceCommunicationPlanningArtifact,
  type MonitoredSurfaceCommunicationPlanningArtifactRequest,
} from './core/qpu/monitored-surface-communication-planning-artifact.js';

export {
  verifyMonitoredSurfaceCommunicationPlanningArtifact,
  type MonitoredSurfaceCommunicationPlanningArtifactReport,
} from './core/qpu/monitored-surface-communication-planning-artifact-replay.js';

export {
  certifyMonitoredSurfaceOrientationCommunicationSelection,
  type MonitoredSurfaceOrientationCommunicationSelectionRequest,
} from './research/monitored-surface-orientation-communication-selection.js';

export {
  verifyMonitoredSurfaceOrientationCommunicationSelection,
  type MonitoredSurfaceOrientationCommunicationSelectionReport,
} from './research/monitored-surface-orientation-communication-selection-replay.js';

export {
  optimizeMonitoredSurfaceOnewayMessages,
  type MonitoredSurfaceOnewayMessageOptimizationRequest,
} from './research/monitored-surface-oneway-message-optimization.js';

export {
  verifyMonitoredSurfaceOnewayMessages,
  type MonitoredSurfaceOnewayMessageOptimizationReport,
} from './research/monitored-surface-oneway-message-optimization-replay.js';

export {
  certifyMonitoredSurfaceLinearVersusOneway,
  type MonitoredSurfaceLinearVersusOnewayRequest,
} from './research/monitored-surface-linear-versus-oneway.js';

export {
  verifyMonitoredSurfaceLinearVersusOneway,
  type MonitoredSurfaceLinearVersusOnewayReport,
} from './research/monitored-surface-linear-versus-oneway-replay.js';

export {
  compileMonitoredSurfaceOnewayMessageArtifact,
  type MonitoredSurfaceOnewayMessageArtifactRequest,
} from './core/qpu/monitored-surface-oneway-message-artifact.js';

export {
  verifyMonitoredSurfaceOnewayMessageArtifact,
  type MonitoredSurfaceOnewayMessageArtifactReport,
} from './core/qpu/monitored-surface-oneway-message-artifact-replay.js';

export {
  verifyLexicographicQuboCalibration,
  type LexicographicQuboCalibrationReport,
} from './research/lexicographic-qubo-calibration-replay.js';

export {
  certifyDyadicLexicographicQubo,
  type DyadicLexicographicQuboRequest,
} from './research/dyadic-lexicographic-qubo-calibration.js';

export {
  verifyDyadicLexicographicQubo,
  type DyadicLexicographicQuboReport,
} from './research/dyadic-lexicographic-qubo-calibration-replay.js';

export {
  certifyDyadicLexicographicQuboHostAdmission,
  type DyadicLexicographicQuboHostAdmissionRequest,
} from './research/dyadic-lexicographic-qubo-host-admission.js';

export {
  verifyDyadicLexicographicQuboHostAdmission,
  type DyadicLexicographicQuboHostAdmissionReport,
} from './research/dyadic-lexicographic-qubo-host-admission-replay.js';

export {
  certifyDyadicLexicographicHostEvaluationSelection,
  type DyadicLexicographicHostEvaluationSelectionRequest,
} from './research/dyadic-lexicographic-host-evaluation-selection.js';

export {
  verifyDyadicLexicographicHostEvaluationSelection,
  type DyadicLexicographicHostEvaluationSelectionReport,
} from './research/dyadic-lexicographic-host-evaluation-selection-replay.js';

export {
  compileDyadicLexicographicHostPlanningArtifact,
  evaluateDyadicHostQubo,
  type DyadicHostEvaluationMethod,
  type DyadicHostQubo,
  type DyadicLexicographicHostPlanningArtifactRequest,
} from './core/qpu/dyadic-lexicographic-host-planning-artifact.js';

export {
  verifyDyadicLexicographicHostPlanningArtifact,
  prepareVerifiedDyadicHostEvaluator,
  type DyadicLexicographicHostPlanningArtifactReport,
} from './core/qpu/dyadic-lexicographic-host-planning-artifact-replay.js';

export {
  compileAssignmentDyadicHostPlanningArtifact,
  type AssignmentDyadicHostPlanningArtifactRequest,
} from './core/qpu/assignment-dyadic-host-planning-artifact.js';

export {
  verifyAssignmentDyadicHostPlanningArtifact,
  type AssignmentDyadicHostPlanningArtifactReport,
} from './core/qpu/assignment-dyadic-host-planning-artifact-replay.js';

export {
  certifyAssignmentDyadicCompiledHostAdmission,
  type AssignmentDyadicCompiledHostAdmissionRequest,
} from './core/qpu/assignment-dyadic-compiled-host-admission.js';

export {
  verifyAssignmentDyadicCompiledHostAdmission,
  type AssignmentDyadicCompiledHostAdmissionReport,
} from './core/qpu/assignment-dyadic-compiled-host-admission-replay.js';

export {
  certifyAssignmentDyadicQuboRobustRadius,
  type AssignmentDyadicQuboRobustRadiusRequest,
} from './research/assignment-dyadic-qubo-robust-radius.js';

export {
  verifyAssignmentDyadicQuboRobustRadius,
  type AssignmentDyadicQuboRobustRadiusReport,
} from './research/assignment-dyadic-qubo-robust-radius-replay.js';

export {
  certifyAssignmentDyadicQuboRadiusBoundaryWitness,
  type AssignmentDyadicQuboRadiusBoundaryWitnessRequest,
} from './research/assignment-dyadic-qubo-radius-boundary-witness.js';

export {
  verifyAssignmentDyadicQuboRadiusBoundaryWitness,
  type AssignmentDyadicQuboRadiusBoundaryWitnessReport,
} from './research/assignment-dyadic-qubo-radius-boundary-witness-replay.js';

export {
  compileAssignmentDyadicQuboRadiusAdmission,
  type AssignmentDyadicQuboRadiusAdmissionRequest,
} from './core/qpu/assignment-dyadic-qubo-radius-admission.js';

export {
  verifyAssignmentDyadicQuboRadiusAdmission,
  type AssignmentDyadicQuboRadiusAdmissionReport,
} from './core/qpu/assignment-dyadic-qubo-radius-admission-replay.js';

export {
  optimizeDistributedReadoutExactMultibudget,
  type DistributedReadoutExactMultibudgetRequest,
} from './research/distributed-readout-exact-multibudget.js';

export {
  verifyDistributedReadoutExactMultibudget,
  type DistributedReadoutExactMultibudgetReport,
} from './research/distributed-readout-exact-multibudget-replay.js';

export {
  compileDistributedReadoutMultibudgetPlanningArtifact,
  type DistributedReadoutMultibudgetPlanningArtifactRequest,
} from './core/qpu/distributed-readout-multibudget-planning-artifact.js';

export {
  verifyDistributedReadoutMultibudgetPlanningArtifact,
  type DistributedReadoutMultibudgetPlanningArtifactReport,
} from './core/qpu/distributed-readout-multibudget-planning-artifact-replay.js';

export {
  compileDistributedReadoutDeadlinePlanningArtifact,
  type DistributedReadoutDeadlinePlanningArtifactRequest,
} from './core/qpu/distributed-readout-deadline-planning-artifact.js';

export {
  verifyDistributedReadoutDeadlinePlanningArtifact,
  type DistributedReadoutDeadlinePlanningArtifactReport,
} from './core/qpu/distributed-readout-deadline-planning-artifact-replay.js';

export {
  compileDistributedReadoutWeightedEstimatorArtifact,
  type DistributedReadoutWeightedEstimatorArtifactRequest,
} from './core/qpu/distributed-readout-weighted-estimator-artifact.js';

export {
  verifyDistributedReadoutWeightedEstimatorArtifact,
  type DistributedReadoutWeightedEstimatorArtifactReport,
} from './core/qpu/distributed-readout-weighted-estimator-artifact-replay.js';

export {
  certifyDistributedBellFiniteScenarioAdmission,
  type DistributedBellFiniteScenarioAdmissionRequest,
} from './research/distributed-bell-finite-scenario-admission.js';

export {
  verifyDistributedBellFiniteScenarioAdmission,
  type DistributedBellFiniteScenarioAdmissionReport,
} from './research/distributed-bell-finite-scenario-admission-replay.js';

export {
  certifyDistributedBellScenarioArchitectureSelection,
  type DistributedBellScenarioArchitectureSelectionRequest,
} from './research/distributed-bell-scenario-architecture-selection.js';

export {
  verifyDistributedBellScenarioArchitectureSelection,
  type DistributedBellScenarioArchitectureSelectionReport,
} from './research/distributed-bell-scenario-architecture-selection-replay.js';

export {
  compileDistributedBellScenarioArchitectureAdmission,
  type DistributedBellScenarioArchitectureAdmissionRequest,
} from './core/qpu/distributed-bell-scenario-architecture-admission.js';

export {
  verifyDistributedBellScenarioArchitectureAdmission,
  type DistributedBellScenarioArchitectureAdmissionReport,
} from './core/qpu/distributed-bell-scenario-architecture-admission-replay.js';

export {
  certifyGkpWeylShotConfidence,
  type GkpWeylShotConfidenceRequest,
} from './research/gkp-weyl-shot-confidence.js';

export {
  verifyGkpWeylShotConfidence,
  type GkpWeylShotConfidenceReport,
} from './research/gkp-weyl-shot-confidence-replay.js';

export {
  optimizeGkpWeylUnequalShotPlan,
  type GkpWeylUnequalShotPlanRequest,
} from './research/gkp-weyl-unequal-shot-plan.js';

export {
  verifyGkpWeylUnequalShotPlan,
  type GkpWeylUnequalShotPlanReport,
} from './research/gkp-weyl-unequal-shot-plan-replay.js';

export {
  compileGkpWeylShotAdmissionArtifact,
  type GkpWeylShotAdmissionArtifactRequest,
} from './core/qpu/gkp-weyl-shot-admission-artifact.js';

export {
  verifyGkpWeylShotAdmissionArtifact,
  type GkpWeylShotAdmissionArtifactReport,
} from './core/qpu/gkp-weyl-shot-admission-artifact-replay.js';

export {
  certifyHunterEventUnionBound,
  type HunterEventUnionBoundRequest,
} from './research/hunter-event-union-bound.js';

export {
  verifyHunterEventUnionBound,
  type HunterEventUnionBoundReport,
} from './research/hunter-event-union-bound-replay.js';

export {
  describeColorCodeMovableFixedRouteRisk,
  compileColorCodeMovableHunterRiskArtifact,
  type ColorCodeMovableFixedRouteRiskRequest,
  type ColorCodeMovableHunterRiskArtifactRequest,
} from './core/qpu/color-code-movable-hunter-risk-artifact.js';

export {
  verifyColorCodeMovableHunterRiskArtifact,
  type ColorCodeMovableHunterRiskArtifactReport,
} from './core/qpu/color-code-movable-hunter-risk-artifact-replay.js';

export {
  certifyHunterJointShotConfidence,
  type HunterJointShotConfidenceRequest,
} from './research/hunter-joint-shot-confidence.js';

export {
  verifyHunterJointShotConfidence,
  type HunterJointShotConfidenceReport,
} from './research/hunter-joint-shot-confidence-replay.js';

export {
  compileColorCodeMovableHunterShotConfidenceArtifact,
  type ColorCodeMovableHunterShotConfidenceArtifactRequest,
} from './core/qpu/color-code-movable-hunter-shot-confidence-artifact.js';

export {
  verifyColorCodeMovableHunterShotConfidenceArtifact,
  type ColorCodeMovableHunterShotConfidenceArtifactReport,
} from './core/qpu/color-code-movable-hunter-shot-confidence-artifact-replay.js';

export {
  certifyEventUnionDualMenu,
  type EventUnionDualMenuRequest,
} from './research/event-union-dual-menu.js';

export {
  verifyEventUnionDualMenu,
  type EventUnionDualMenuReport,
} from './research/event-union-dual-menu-replay.js';

export {
  certifyHunterJointShotConfidenceProfileMenu,
  type HunterJointShotConfidenceProfileMenuRequest,
} from './research/hunter-joint-shot-confidence-profile-menu.js';

export {
  verifyHunterJointShotConfidenceProfileMenu,
  type HunterJointShotConfidenceProfileMenuReport,
} from './research/hunter-joint-shot-confidence-profile-menu-replay.js';

export {
  verifyAssignmentIsingRobustRadius,
  type AssignmentIsingRobustRadiusReport,
} from './research/assignment-ising-robust-radius-replay.js';

export {
  compileAssignmentMatchedQuboIsingRadiusAdmission,
  type AssignmentMatchedQuboIsingRadiusAdmissionRequest,
} from './core/qpu/assignment-matched-qubo-ising-radius-admission.js';

export {
  verifyAssignmentMatchedQuboIsingRadiusAdmission,
  type AssignmentMatchedQuboIsingRadiusAdmissionReport,
} from './core/qpu/assignment-matched-qubo-ising-radius-admission-replay.js';

export {
  certifyJobShopDisjunctiveProof,
  type JobShopDisjunctiveProofRequest,
  type JobShopDisjunctiveProofNode,
} from './research/job-shop-disjunctive-proof.js';

export {
  verifyJobShopDisjunctiveProof,
  type JobShopDisjunctiveProofReport,
} from './research/job-shop-disjunctive-proof-replay.js';

export {
  certifyJobShopMakespanProofArtifact,
  type JobShopMakespanProofArtifactRequest,
} from './research/job-shop-makespan-proof-artifact.js';

export {
  verifyJobShopMakespanProofArtifact,
  type JobShopMakespanProofArtifactReport,
} from './research/job-shop-makespan-proof-artifact-replay.js';

export {
  verifyCssDistanceProofBracket,
  type CssDistanceProofBracketModel,
  type CssDistanceProofBracketEvidence,
  type CssDistanceProofSectorEvidence,
} from './research/css-distance-proof-bracket.js';

export {
  compileCssDistanceProofAdmission,
  type CssDistanceProofAdmissionRequest,
} from './core/qpu/css-distance-proof-admission.js';

export {
  verifyCssDistanceProofAdmission,
  type CssDistanceProofAdmissionReport,
} from './core/qpu/css-distance-proof-admission-replay.js';

export {
  verifyQShellRouteOptimization,
  type QShellRouteOptimizationReport,
} from './research/qshell-route-optimization-replay.js';

export {
  compileQShellRoutePlanningArtifact,
  type QShellRoutePlanningArtifactRequest,
} from './core/qpu/qshell-route-planning-artifact.js';

export {
  verifyQShellRoutePlanningArtifact,
  type QShellRoutePlanningArtifactReport,
} from './core/qpu/qshell-route-planning-artifact-replay.js';

export {
  verifyQShellRoundRobinTrace,
  type QShellRoundRobinTraceReport,
} from './research/qshell-round-robin-trace-replay.js';

export {
  compileQShellTracePlanningArtifact,
  type QShellTracePlanningArtifactRequest,
} from './core/qpu/qshell-trace-planning-artifact.js';

export {
  verifyQShellTracePlanningArtifact,
  type QShellTracePlanningArtifactReport,
} from './core/qpu/qshell-trace-planning-artifact-replay.js';

export {
  optimizeQShellPhaseRouteMenu,
  type QShellPhaseRouteMenuRequest,
} from './research/qshell-phase-route-menu.js';

export {
  verifyQShellPhaseRouteMenu,
  type QShellPhaseRouteMenuReport,
} from './research/qshell-phase-route-menu-replay.js';

export {
  compileQShellPhaseRoutePlanningArtifact,
  type QShellPhaseRoutePlanningArtifactRequest,
} from './core/qpu/qshell-phase-route-planning-artifact.js';

export {
  verifyQShellPhaseRoutePlanningArtifact,
  type QShellPhaseRoutePlanningArtifactReport,
} from './core/qpu/qshell-phase-route-planning-artifact-replay.js';

export {
  compileQShellPhaseTracePlanningArtifact,
  type QShellPhaseTracePlanningArtifactRequest,
  type QShellPhaseTraceLedgerEntry,
} from './core/qpu/qshell-phase-trace-planning-artifact.js';

export {
  verifyQShellPhaseTracePlanningArtifact,
  type QShellPhaseTracePlanningArtifactReport,
} from './core/qpu/qshell-phase-trace-planning-artifact-replay.js';

export {
  searchCssDistanceProofBracket,
  type CssDistanceProofSearchRequest,
  type CssDistanceProofSearchAttempt,
} from './research/css-distance-proof-search.js';

export {
  verifyCssDistanceProofSearch,
  type CssDistanceProofSearchReport,
} from './research/css-distance-proof-search-replay.js';

export {
  compileCssAdaptiveDistanceResourceArtifact,
  type CssAdaptiveDistanceResourceArtifactRequest,
} from './core/qpu/css-adaptive-distance-resource-artifact.js';

export {
  verifyCssAdaptiveDistanceResourceArtifact,
  type CssAdaptiveDistanceResourceArtifactReport,
} from './core/qpu/css-adaptive-distance-resource-artifact-replay.js';

export {
  selectCssCertifiedStoragePortfolio,
  type CssCertifiedStoragePortfolioRequest,
  type CssCertifiedStoragePortfolioRow,
} from './core/qpu/css-certified-storage-portfolio.js';

export {
  verifyCssCertifiedStoragePortfolio,
  type CssCertifiedStoragePortfolioReport,
} from './core/qpu/css-certified-storage-portfolio-replay.js';

export {
  compileCssMixedErrorErasureAdmission,
  type CssMixedErrorErasureAdmissionRequest,
} from './core/qpu/css-mixed-error-erasure-admission.js';

export {
  verifyCssMixedErrorErasureAdmission,
  type CssMixedErrorErasureAdmissionReport,
} from './core/qpu/css-mixed-error-erasure-admission-replay.js';

export {
  certifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorRequest,
  type CssLocatedErasureCounterexample,
} from './research/css-located-erasure-unknown-error-guarantee.js';

export {
  verifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorReport,
} from './research/css-located-erasure-unknown-error-guarantee-replay.js';

export { compileCssLocatedErasureResourceArtifact } from './core/qpu/css-located-erasure-resource-artifact.js';

export {
  verifyCssLocatedErasureResourceArtifact,
  type CssLocatedErasureResourceArtifactReport,
} from './core/qpu/css-located-erasure-resource-artifact-replay.js';

export {
  compileCssLossAwareResourceAdmission,
  type CssLossAwareResourceAdmissionRequest,
} from './core/qpu/css-loss-aware-resource-admission.js';

export {
  verifyCssLossAwareResourceAdmission,
  type CssLossAwareResourceAdmissionReport,
} from './core/qpu/css-loss-aware-resource-admission-replay.js';

export {
  certifyCssLocatedErasureBlockGuarantee,
  type CssLocatedErasureBlockGuaranteeRequest,
  type CssLocatedErasureBlockRow,
} from './research/css-located-erasure-block-guarantee.js';

export {
  verifyCssLocatedErasureBlockGuarantee,
  type CssLocatedErasureBlockGuaranteeReport,
} from './research/css-located-erasure-block-guarantee-replay.js';

export { compileCssBlockLossResourceArtifact } from './core/qpu/css-block-loss-resource-artifact.js';

export {
  verifyCssBlockLossResourceArtifact,
  type CssBlockLossResourceArtifactReport,
} from './core/qpu/css-block-loss-resource-artifact-replay.js';

export {
  compileCssAutoBlockLossResourceArtifact,
  type CssAutoBlockLossResourceArtifactRequest,
} from './core/qpu/css-auto-block-loss-resource-artifact.js';

export {
  verifyCssAutoBlockLossResourceArtifact,
  type CssAutoBlockLossResourceArtifactReport,
} from './core/qpu/css-auto-block-loss-resource-artifact-replay.js';

export {
  compileCssHierarchicalLossResourceAdmission,
  type CssHierarchicalLossResourceAdmissionRequest,
} from './core/qpu/css-hierarchical-loss-resource-admission.js';

export {
  verifyCssHierarchicalLossResourceAdmission,
  type CssHierarchicalLossResourceAdmissionReport,
} from './core/qpu/css-hierarchical-loss-resource-admission-replay.js';

export {
  verifyBoundedMappingMerge,
  verifyBoundedLoopMappings,
  type BoundedMappingMergeReport,
  type BoundedLoopMappingsReport,
  type BoundedMappingRepairWitness,
} from './research/bounded-multi-mapping-replay.js';

export {
  compileBoundedMultiMappingPlanningArtifact,
  type BoundedMultiMappingPlanningArtifactRequest,
} from './core/qpu/bounded-multi-mapping-planning-artifact.js';

export {
  verifyBoundedMultiMappingPlanningArtifact,
  type BoundedMultiMappingPlanningArtifactReport,
} from './core/qpu/bounded-multi-mapping-planning-artifact-replay.js';

export {
  certifyCategoricalMappingRobustPrediction,
  type CategoricalMappingRobustPredictionRequest,
  type CategoricalMappingWorstWitness,
} from './research/categorical-mapping-robust-prediction.js';

export {
  verifyCategoricalMappingRobustPrediction,
  type CategoricalMappingRobustPredictionReport,
} from './research/categorical-mapping-robust-prediction-replay.js';

export {
  compileCategoricalMappingPredictionArtifact,
  type CategoricalMappingPredictionArtifactRequest,
} from './core/qpu/categorical-mapping-prediction-artifact.js';

export {
  verifyCategoricalMappingPredictionArtifact,
  type CategoricalMappingPredictionArtifactReport,
} from './core/qpu/categorical-mapping-prediction-artifact-replay.js';

export {
  certifyCategoricalShotConfidenceBox,
  type CategoricalShotConfidenceBoxRequest,
  type CategoricalShotEndpointBracket,
} from './research/categorical-shot-confidence-box.js';

export {
  verifyCategoricalShotConfidenceBox,
  type CategoricalShotConfidenceBoxReport,
} from './research/categorical-shot-confidence-box-replay.js';

export {
  compileCategoricalShotMappingPredictionArtifact,
  type CategoricalShotMappingPredictionArtifactRequest,
} from './core/qpu/categorical-shot-mapping-prediction-artifact.js';

export {
  verifyCategoricalShotMappingPredictionArtifact,
  type CategoricalShotMappingPredictionArtifactReport,
} from './core/qpu/categorical-shot-mapping-prediction-artifact-replay.js';

export {
  compileCategoricalMappingPhysicalCostTable,
  type CategoricalMappingPhysicalCostTableRequest,
  type CategoricalMappingPhysicalCostRow,
  type CategoricalMappingPhysicalCostEvidence,
} from './research/categorical-mapping-physical-cost-table.js';

export {
  verifyCategoricalMappingPhysicalCostTable,
  type CategoricalMappingPhysicalCostTableReport,
} from './research/categorical-mapping-physical-cost-table-replay.js';

export {
  compileCategoricalPhysicalShotMappingArtifact,
  type CategoricalPhysicalShotMappingArtifactRequest,
} from './core/qpu/categorical-physical-shot-mapping-artifact.js';

export {
  verifyCategoricalPhysicalShotMappingArtifact,
  type CategoricalPhysicalShotMappingArtifactReport,
} from './core/qpu/categorical-physical-shot-mapping-artifact-replay.js';

export {
  optimizeCategoricalConfidenceWidthDesign,
  type CategoricalConfidenceWidthDesignRequest,
  type CategoricalConfidenceWidthDesignRow,
} from './research/categorical-confidence-width-design.js';

export {
  verifyCategoricalConfidenceWidthDesign,
  type CategoricalConfidenceWidthDesignReport,
} from './research/categorical-confidence-width-design-replay.js';

export {
  compileCategoricalShotBudgetDesignArtifact,
  type CategoricalShotBudgetDesignArtifactRequest,
} from './core/qpu/categorical-shot-budget-design-artifact.js';

export {
  verifyCategoricalShotBudgetDesignArtifact,
  type CategoricalShotBudgetDesignArtifactReport,
} from './core/qpu/categorical-shot-budget-design-artifact-replay.js';

export {
  compileCategoricalPlannedPhysicalMappingArtifact,
  type CategoricalPlannedPhysicalMappingArtifactRequest,
} from './core/qpu/categorical-planned-physical-mapping-artifact.js';

export {
  verifyCategoricalPlannedPhysicalMappingArtifact,
  type CategoricalPlannedPhysicalMappingArtifactReport,
} from './core/qpu/categorical-planned-physical-mapping-artifact-replay.js';

export {
  deriveCssSectorWeightParity,
  verifyCssSectorParityDistanceProof,
  type CssSectorParityDistanceEvidence,
} from './research/css-sector-parity-distance-proof.js';

export {
  verifyCssDualSectorDistanceProof,
  verifyCssXzDualityPermutation,
  type CssDualSectorDistanceProofRequest,
} from './research/css-dual-sector-distance-proof.js';

export {
  searchCssXzDualityPermutation,
  type CssXzDualitySearchRequest,
} from './research/css-xz-duality-search.js';

export {
  compileCssDualDistanceResourceArtifact,
  type CssDualDistanceResourceArtifactRequest,
} from './core/qpu/css-dual-distance-resource-artifact.js';

export {
  verifyCssDualDistanceResourceArtifact,
  type CssDualDistanceResourceArtifactReport,
} from './core/qpu/css-dual-distance-resource-artifact-replay.js';

export {
  searchCssDualSectorDistanceProof,
  type CssDualSectorDistanceSearchRequest,
} from './research/css-dual-sector-distance-search.js';

export {
  verifyCssDualSectorDistanceSearch,
  type CssDualSectorDistanceSearchReport,
} from './research/css-dual-sector-distance-search-replay.js';

export {
  compileCssAdaptiveDualDistanceResourceArtifact,
  type CssAdaptiveDualDistanceResourceArtifactRequest,
} from './core/qpu/css-adaptive-dual-distance-resource-artifact.js';

export {
  verifyCssAdaptiveDualDistanceResourceArtifact,
  type CssAdaptiveDualDistanceResourceArtifactReport,
} from './core/qpu/css-adaptive-dual-distance-resource-artifact-replay.js';

export {
  compileCssAutomaticDistanceResourceArtifact,
  type CssAutomaticDistanceResourceArtifactRequest,
} from './core/qpu/css-automatic-distance-resource-artifact.js';

export {
  verifyCssAutomaticDistanceResourceArtifact,
  type CssAutomaticDistanceResourceArtifactReport,
} from './core/qpu/css-automatic-distance-resource-artifact-replay.js';

export { verifyCssParityDistanceBracket } from './research/css-parity-distance-bracket.js';

export {
  selectCssLossAwareStoragePortfolio,
  type CssLossAwareStoragePortfolioRequest,
  type CssLossAwareStorageRow,
} from './core/qpu/css-loss-aware-storage-portfolio.js';

export {
  verifyCssLossAwareStoragePortfolio,
  type CssLossAwareStoragePortfolioReport,
} from './core/qpu/css-loss-aware-storage-portfolio-replay.js';

export {
  compileCssLossAwareRoundScheduleArtifact,
  type CssLossAwareRoundScheduleRequest,
  type CssLossAwareRoundScheduleRow,
} from './core/qpu/css-loss-aware-round-schedule-artifact.js';

export {
  verifyCssLossAwareRoundScheduleArtifact,
  type CssLossAwareRoundScheduleReport,
} from './core/qpu/css-loss-aware-round-schedule-artifact-replay.js';

export {
  optimizeCssLossReloadSchedule,
  type CssLossReloadScheduleOptimizationRequest,
  type CssLossReloadGeometryEvidence,
} from './research/css-loss-reload-schedule-optimization.js';

export {
  verifyCssLossReloadSchedule,
  type CssLossReloadScheduleOptimizationReport,
} from './research/css-loss-reload-schedule-optimization-replay.js';

export {
  compileCssLossReloadPlanningArtifact,
  type CssLossReloadPlanningArtifactRequest,
  type CssLossReloadPlanningRow,
} from './core/qpu/css-loss-reload-planning-artifact.js';

export {
  verifyCssLossReloadPlanningArtifact,
  type CssLossReloadPlanningArtifactReport,
} from './core/qpu/css-loss-reload-planning-artifact-replay.js';

export {
  type CssLossScenarioPolicyAdmissionRequest,
  type CssLossScenarioPolicyRoundEvidence,
  type CssLossScenarioPolicyEvidence,
  certifyCssLossScenarioPolicyAdmission,
} from './research/css-loss-scenario-policy-admission.js';

export {
  type CssLossScenarioPolicyAdmissionReport,
  verifyCssLossScenarioPolicyAdmission,
} from './research/css-loss-scenario-policy-admission-replay.js';

export {
  type CssLossScenarioPolicyMenuRequest,
  type CssLossScenarioPolicyMenuRow,
  selectCssLossScenarioPolicyMenu,
} from './research/css-loss-scenario-policy-menu.js';

export {
  type CssLossScenarioPolicyMenuReport,
  verifyCssLossScenarioPolicyMenu,
} from './research/css-loss-scenario-policy-menu-replay.js';

export { compileCssLossScenarioPolicyPlanningArtifact } from './core/qpu/css-loss-scenario-policy-planning-artifact.js';

export {
  type CssLossScenarioPolicyPlanningArtifactReport,
  verifyCssLossScenarioPolicyPlanningArtifact,
} from './core/qpu/css-loss-scenario-policy-planning-artifact-replay.js';

export {
  type CssLossScenarioRobustPolicyRequest,
  certifyCssLossScenarioRobustPolicy,
} from './research/css-loss-scenario-robust-policy.js';

export {
  type CssLossScenarioRobustPolicyReport,
  verifyCssLossScenarioRobustPolicy,
} from './research/css-loss-scenario-robust-policy-replay.js';

export {
  type CssObservedScenarioRobustPolicyArtifactRequest,
  compileCssObservedScenarioRobustPolicyArtifact,
} from './core/qpu/css-observed-scenario-robust-policy-artifact.js';

export {
  type CssObservedScenarioRobustPolicyArtifactReport,
  verifyCssObservedScenarioRobustPolicyArtifact,
} from './core/qpu/css-observed-scenario-robust-policy-artifact-replay.js';

export {
  type CssLossScenarioRobustPolicyMenuRequest,
  type CssLossScenarioRobustPolicyMenuRow,
  selectCssLossScenarioRobustPolicyMenu,
} from './research/css-loss-scenario-robust-policy-menu.js';

export {
  type CssLossScenarioRobustPolicyMenuReport,
  verifyCssLossScenarioRobustPolicyMenu,
} from './research/css-loss-scenario-robust-policy-menu-replay.js';

export { compileCssLossScenarioRobustPolicyPlanningArtifact } from './core/qpu/css-loss-scenario-robust-policy-planning-artifact.js';

export {
  type CssLossScenarioRobustPolicyPlanningArtifactReport,
  verifyCssLossScenarioRobustPolicyPlanningArtifact,
} from './core/qpu/css-loss-scenario-robust-policy-planning-artifact-replay.js';

export {
  type CssObservedRobustLossPolicyMenuArtifactRequest,
  compileCssObservedRobustLossPolicyMenuArtifact,
} from './core/qpu/css-observed-robust-loss-policy-menu-artifact.js';

export {
  type CssObservedRobustLossPolicyMenuArtifactReport,
  verifyCssObservedRobustLossPolicyMenuArtifact,
} from './core/qpu/css-observed-robust-loss-policy-menu-artifact-replay.js';

export {
  verifyCanonicalGeneratorCovariance,
  type CanonicalGeneratorCovarianceReplayReport,
} from './research/canonical-generator-covariance-replay.js';

export {
  verifyTimeLocalGeneratorGksl,
  type TimeLocalGeneratorGkslReplayReport,
} from './research/time-local-generator-gksl-replay.js';

export {
  verifyFiniteGroupGeneratorTwirl,
  type FiniteGroupGeneratorTwirlReplayReport,
} from './research/finite-group-generator-twirl-replay.js';

export {
  compileFiniteGroupGeneratorPlanningArtifact,
  type FiniteGroupGeneratorPlanningArtifactRequest,
} from './core/qpu/finite-group-generator-planning-artifact.js';

export {
  verifyFiniteGroupGeneratorPlanningArtifact,
  type FiniteGroupGeneratorPlanningArtifactReport,
} from './core/qpu/finite-group-generator-planning-artifact-replay.js';

export {
  compileChargeDilationFiniteGroupPlanningArtifact,
  type ChargeDilationFiniteGroupPlanningArtifactRequest,
} from './core/qpu/charge-dilation-finite-group-planning-artifact.js';

export {
  verifyChargeDilationFiniteGroupPlanningArtifact,
  type ChargeDilationFiniteGroupPlanningArtifactReport,
} from './core/qpu/charge-dilation-finite-group-planning-artifact-replay.js';

export {
  verifyNeutralAtomWorldlineLedger,
  type NeutralAtomWorldlineReplayReport,
} from './research/neutral-atom-worldline-ledger-replay.js';

export {
  verifyNeutralAtomWorldlineComparison,
  type NeutralAtomWorldlineComparisonReplayReport,
} from './research/neutral-atom-worldline-comparison-replay.js';

export {
  evaluateNeutralAtomAodStrokeIndependently,
  verifyNeutralAtomAodStrokeEvidence,
} from './research/neutral-atom-aod-stroke-replay.js';

export {
  verifyNeutralAtomAodTransport,
  type NeutralAtomAodTransportReplayReport,
} from './research/neutral-atom-aod-transport-dp-replay.js';

export {
  verifyNeutralAtomFixedStageCompilation,
  type NeutralAtomFixedStageCompilationReplayReport,
} from './research/neutral-atom-fixed-stage-compiler-replay.js';

export {
  compileNeutralAtomFixedStagePlanningArtifact,
  type NeutralAtomFixedStagePlanningArtifactRequest,
} from './core/qpu/neutral-atom-fixed-stage-planning-artifact.js';

export {
  verifyNeutralAtomFixedStagePlanningArtifact,
  type NeutralAtomFixedStagePlanningArtifactReport,
} from './core/qpu/neutral-atom-fixed-stage-planning-artifact-replay.js';

export {
  verifyNeutralAtomPlacementBank,
  type NeutralAtomPlacementBankReplayReport,
} from './research/neutral-atom-placement-bank-replay.js';

export {
  compileNeutralAtomPlacementBankPlanningArtifact,
  type NeutralAtomPlacementBankPlanningArtifactRequest,
} from './core/qpu/neutral-atom-placement-bank-planning-artifact.js';

export {
  verifyNeutralAtomPlacementBankPlanningArtifact,
  type NeutralAtomPlacementBankPlanningArtifactReport,
} from './core/qpu/neutral-atom-placement-bank-planning-artifact-replay.js';

export {
  composeNeutralAtomLayeredPrograms,
  type NeutralAtomLayeredProgramCompositionRequest,
} from './research/neutral-atom-layered-program-composition.js';

export {
  verifyNeutralAtomLayeredProgramComposition,
  type NeutralAtomLayeredProgramCompositionReplayReport,
} from './research/neutral-atom-layered-program-composition-replay.js';

export {
  compileNeutralAtomMultiprogramPlanningArtifact,
  type NeutralAtomMultiprogramPlanningArtifactRequest,
} from './core/qpu/neutral-atom-multiprogram-planning-artifact.js';

export {
  verifyNeutralAtomMultiprogramPlanningArtifact,
  type NeutralAtomMultiprogramPlanningArtifactReport,
} from './core/qpu/neutral-atom-multiprogram-planning-artifact-replay.js';

export {
  selectNeutralAtomMultiprogramMenu,
  type NeutralAtomMultiprogramMenuRequest,
} from './core/qpu/neutral-atom-multiprogram-menu.js';

export {
  verifyNeutralAtomMultiprogramMenu,
  type NeutralAtomMultiprogramMenuReport,
} from './core/qpu/neutral-atom-multiprogram-menu-replay.js';

export {
  selectNeutralAtomMultiprogramReadinessRobustMenu,
  type NeutralAtomMultiprogramReadinessRobustMenuRequest,
} from './core/qpu/neutral-atom-multiprogram-readiness-robust-menu.js';

export {
  verifyNeutralAtomMultiprogramReadinessRobustMenu,
  type NeutralAtomMultiprogramReadinessRobustMenuReport,
} from './core/qpu/neutral-atom-multiprogram-readiness-robust-menu-replay.js';

export {
  selectNeutralAtomPriorityMultiprogramMenu,
  type NeutralAtomPriorityMultiprogramMenuRequest,
} from './core/qpu/neutral-atom-priority-multiprogram-menu.js';

export {
  verifyNeutralAtomPriorityMultiprogramMenu,
  type NeutralAtomPriorityMultiprogramMenuReport,
} from './core/qpu/neutral-atom-priority-multiprogram-menu-replay.js';

export {
  verifyProjectiveQpeCost,
  type ProjectiveQpeCostLedgerReplayReport,
} from './research/projective-qpe-cost-ledger-replay.js';

export {
  verifyProjectiveQpeFilterOptimization,
  type ProjectiveQpeFilterOptimizationReplayReport,
} from './research/projective-qpe-filter-optimization-replay.js';

export {
  compileProjectiveQpeFilterPlanningArtifact,
  type ProjectiveQpeFilterPlanningArtifactRequest,
} from './core/qpu/projective-qpe-filter-planning-artifact.js';

export {
  verifyProjectiveQpeFilterPlanningArtifact,
  type ProjectiveQpeFilterPlanningArtifactReport,
} from './core/qpu/projective-qpe-filter-planning-artifact-replay.js';

export {
  certifyProjectiveQpeAdaptiveResourcePolicy,
  type ProjectiveQpeAdaptiveResourcePolicyRequest,
} from './research/projective-qpe-adaptive-resource-policy.js';

export {
  verifyProjectiveQpeAdaptiveResourcePolicy,
  type ProjectiveQpeAdaptiveResourcePolicyReport,
} from './research/projective-qpe-adaptive-resource-policy-replay.js';

export {
  compileProjectiveQpeAdaptiveResourceArtifact,
  type ProjectiveQpeAdaptiveResourceArtifactRequest,
} from './core/qpu/projective-qpe-adaptive-resource-artifact.js';

export {
  verifyProjectiveQpeAdaptiveResourceArtifact,
  type ProjectiveQpeAdaptiveResourceArtifactReport,
} from './core/qpu/projective-qpe-adaptive-resource-artifact-replay.js';

export {
  deriveExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureRequest,
} from './research/exponent-weighted-prime-qudit-puncture.js';

export {
  verifyExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureReplayReport,
} from './research/exponent-weighted-prime-qudit-puncture-replay.js';

export {
  evaluateExponentWeightedPrimeQuditDistillation,
  type ExponentWeightedPrimeQuditDistillationRequest,
} from './research/exponent-weighted-prime-qudit-distillation.js';

export {
  verifyExponentWeightedPrimeQuditDistillation,
  type ExponentWeightedPrimeQuditDistillationReplayReport,
} from './research/exponent-weighted-prime-qudit-distillation-replay.js';

export {
  certifyExponentWeightedPrimeQuditZDistance,
  type ExponentWeightedPrimeQuditZDistanceRequest,
} from './research/exponent-weighted-prime-qudit-z-distance.js';

export {
  verifyExponentWeightedPrimeQuditZDistance,
  type ExponentWeightedPrimeQuditZDistanceReplayReport,
} from './research/exponent-weighted-prime-qudit-z-distance-replay.js';

export {
  compileExponentWeightedPrimeQuditResourceArtifact,
  type ExponentWeightedPrimeQuditResourceArtifactRequest,
} from './core/qpu/exponent-weighted-prime-qudit-resource-artifact.js';

export {
  verifyExponentWeightedPrimeQuditResourceArtifact,
  type ExponentWeightedPrimeQuditResourceArtifactReport,
} from './core/qpu/exponent-weighted-prime-qudit-resource-artifact-replay.js';

export {
  evaluateExponentWeightedPrimeQuditCorrelatedRound,
  type ExponentWeightedPrimeQuditCorrelatedRoundRequest,
} from './research/exponent-weighted-prime-qudit-correlated-round.js';

export {
  verifyExponentWeightedPrimeQuditCorrelatedRound,
  type ExponentWeightedPrimeQuditCorrelatedRoundReplayReport,
} from './research/exponent-weighted-prime-qudit-correlated-round-replay.js';

export {
  selectExponentWeightedPrimeQuditCorrelatedMenu,
  type ExponentWeightedPrimeQuditCorrelatedMenuRequest,
} from './core/qpu/exponent-weighted-prime-qudit-correlated-menu.js';

export {
  verifyExponentWeightedPrimeQuditCorrelatedMenu,
  type ExponentWeightedPrimeQuditCorrelatedMenuReport,
} from './core/qpu/exponent-weighted-prime-qudit-correlated-menu-replay.js';

export {
  certifyExponentWeightedPrimeQuditFactoryStopping,
  type ExponentWeightedPrimeQuditFactoryStoppingRequest,
} from './research/exponent-weighted-prime-qudit-factory-stopping.js';

export {
  verifyExponentWeightedPrimeQuditFactoryStopping,
  type ExponentWeightedPrimeQuditFactoryStoppingReport,
} from './research/exponent-weighted-prime-qudit-factory-stopping-replay.js';

export {
  compileExponentWeightedPrimeQuditFactoryPlanningArtifact,
  type ExponentWeightedPrimeQuditFactoryPlanningArtifactRequest,
} from './core/qpu/exponent-weighted-prime-qudit-factory-planning-artifact.js';

export {
  verifyExponentWeightedPrimeQuditFactoryPlanningArtifact,
  type ExponentWeightedPrimeQuditFactoryPlanningArtifactReport,
} from './core/qpu/exponent-weighted-prime-qudit-factory-planning-artifact-replay.js';

export {
  certifyExponentWeightedPrimeQuditLeadingErrors,
  type ExponentWeightedPrimeQuditLeadingErrorsRequest,
} from './research/exponent-weighted-prime-qudit-leading-errors.js';

export {
  verifyExponentWeightedPrimeQuditLeadingErrors,
  type ExponentWeightedPrimeQuditLeadingErrorsReport,
} from './research/exponent-weighted-prime-qudit-leading-errors-replay.js';

export {
  certifyExponentWeightedPrimeQuditErrorSpectrum,
  type ExponentWeightedPrimeQuditErrorSpectrumRequest,
} from './research/exponent-weighted-prime-qudit-error-spectrum.js';

export {
  verifyExponentWeightedPrimeQuditErrorSpectrum,
  type ExponentWeightedPrimeQuditErrorSpectrumReport,
} from './research/exponent-weighted-prime-qudit-error-spectrum-replay.js';

export {
  certifyExponentWeightedPrimeQuditThreshold,
  type ExponentWeightedPrimeQuditThresholdRequest,
} from './research/exponent-weighted-prime-qudit-threshold-bracket.js';

export {
  verifyExponentWeightedPrimeQuditThreshold,
  type ExponentWeightedPrimeQuditThresholdReport,
} from './research/exponent-weighted-prime-qudit-threshold-bracket-replay.js';

export {
  planNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillRequest,
  type ProtectedBackfillDemand,
  type ProtectedBackfillInterval,
} from './research/nonpreemptive-protected-backfill.js';

export {
  verifyNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillReport,
} from './research/nonpreemptive-protected-backfill-replay.js';

export {
  planNonpreemptiveProtectedQueueBackfill,
  type NonpreemptiveProtectedQueueBackfillRequest,
} from './research/nonpreemptive-protected-queue-backfill.js';

export {
  verifyNonpreemptiveProtectedQueueBackfill,
  type NonpreemptiveProtectedQueueBackfillReport,
} from './research/nonpreemptive-protected-queue-backfill-replay.js';

export {
  verifyStagedBellBufferPolicy,
  type StagedBellBufferReport,
} from './research/staged-bell-buffer-policy-replay.js';

export {
  evaluateBellDiagonalDejmpsIndependently,
  verifyBellDiagonalDejmps,
} from './research/bell-diagonal-dejmps-replay.js';

export {
  verifyStagedBellBufferOutcomes,
  type StagedBellBufferOutcomeReport,
} from './research/staged-bell-buffer-outcome-audit-replay.js';

export {
  planProtectedBellPairBackfill,
  type ProtectedBellPairBackfillRequest,
  type ProtectedBellPairWindow,
  type ProtectedBellPairDemand,
} from './research/protected-bell-pair-backfill.js';

export {
  verifyProtectedBellPairBackfill,
  type ProtectedBellPairBackfillReport,
} from './research/protected-bell-pair-backfill-replay.js';

export {
  compileStagedBellProtectedPairPlanningArtifact,
  type StagedBellProtectedPairPlanningArtifactRequest,
} from './core/qpu/staged-bell-protected-pair-planning-artifact.js';

export {
  verifyStagedBellProtectedPairPlanningArtifact,
  type StagedBellProtectedPairPlanningArtifactReport,
} from './core/qpu/staged-bell-protected-pair-planning-artifact-replay.js';

export {
  selectProtectedResourceBellBackfillMenu,
  type ProtectedResourceBellBackfillMenuRequest,
} from './core/qpu/protected-resource-bell-backfill-menu.js';

export {
  verifyProtectedResourceBellBackfillMenu,
  type ProtectedResourceBellBackfillMenuReport,
} from './core/qpu/protected-resource-bell-backfill-menu-replay.js';

export {
  verifyExactPassiveMidpoint,
  type ExactPassiveMidpointReport,
} from './research/exact-passive-midpoint-replay.js';

export {
  verifyExactPassiveMidpointLedger,
  type ExactPassiveMidpointLedgerReport,
} from './research/exact-passive-midpoint-ledger-replay.js';

export {
  verifyPassiveMidpointPiecewiseError,
  type ExactPassiveMidpointPiecewiseErrorReport,
} from './research/exact-passive-midpoint-error-replay.js';

export {
  verifyPassiveMidpointAllocation,
  type PassiveMidpointAllocationReport,
} from './research/exact-passive-midpoint-allocation-replay.js';

export {
  compilePassiveMidpointResourceArtifact,
  type PassiveMidpointResourceArtifactRequest,
} from './core/qpu/passive-midpoint-resource-artifact.js';

export {
  verifyPassiveMidpointResourceArtifact,
  type PassiveMidpointResourceArtifactReport,
} from './core/qpu/passive-midpoint-resource-artifact-replay.js';

export {
  allocateHeterogeneousPassiveMidpointSteps,
  type PassiveMidpointHeterogeneousAllocationRequest,
} from './research/exact-passive-midpoint-heterogeneous-allocation.js';

export {
  verifyHeterogeneousPassiveMidpointAllocation,
  type PassiveMidpointHeterogeneousAllocationReport,
} from './research/exact-passive-midpoint-heterogeneous-allocation-replay.js';

export {
  compilePassiveMidpointHeterogeneousResourceArtifact,
  type PassiveMidpointHeterogeneousResourceArtifactRequest,
} from './core/qpu/passive-midpoint-heterogeneous-resource-artifact.js';

export {
  verifyPassiveMidpointHeterogeneousResourceArtifact,
  type PassiveMidpointHeterogeneousResourceArtifactReport,
} from './core/qpu/passive-midpoint-heterogeneous-resource-artifact-replay.js';

export {
  certifyAffineEncodingWalshObstruction,
  type AffineEncodingWalshObstructionRequest,
} from './research/affine-encoding-walsh-obstruction.js';

export {
  verifyAffineEncodingWalshObstruction,
  type AffineEncodingWalshObstructionReport,
} from './research/affine-encoding-walsh-obstruction-replay.js';

export {
  auditAffineEncodingNetwork,
  type AffineEncodingNetworkAuditRequest,
} from './research/affine-encoding-network-audit.js';

export {
  verifyAffineEncodingNetworkAudit,
  type AffineEncodingNetworkAuditReport,
} from './research/affine-encoding-network-audit-replay.js';

export {
  certifyFinitePassiveCoherentSingleRailObstruction,
  type FinitePassiveCoherentSingleRailObstructionRequest,
  type PassiveSingleRailDensity,
} from './research/finite-passive-coherent-single-rail-obstruction.js';

export {
  verifyFinitePassiveCoherentSingleRailObstruction,
  type FinitePassiveCoherentSingleRailObstructionReport,
} from './research/finite-passive-coherent-single-rail-obstruction-replay.js';

export {
  selectRobustProtectedResourceBellBackfillMenu,
  type RobustProtectedResourceBellBackfillMenuRequest,
} from './core/qpu/robust-protected-resource-bell-backfill-menu.js';

export {
  verifyRobustProtectedResourceBellBackfillMenu,
  type RobustProtectedResourceBellBackfillMenuReport,
} from './core/qpu/robust-protected-resource-bell-backfill-menu-replay.js';

export {
  planNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyRequest,
  type NonanticipativeBellWindowPolicyRow,
} from './research/nonanticipative-bell-window-policy.js';

export {
  verifyNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyReport,
} from './research/nonanticipative-bell-window-policy-replay.js';

export {
  compileStagedBellNonanticipativePolicyArtifact,
  type StagedBellNonanticipativePolicyArtifactRequest,
} from './core/qpu/staged-bell-nonanticipative-policy-artifact.js';

export {
  verifyStagedBellNonanticipativePolicyArtifact,
  type StagedBellNonanticipativePolicyArtifactReport,
} from './core/qpu/staged-bell-nonanticipative-policy-artifact-replay.js';

export {
  verifyNonanticipativeBellWindowInfeasibility,
  type NonanticipativeBellWindowInfeasibilityReplayBudget,
} from './research/nonanticipative-bell-window-infeasibility-replay.js';

export {
  selectRobustNonanticipativeProtectedBellMenu,
  type RobustNonanticipativeProtectedBellMenuRequest,
} from './core/qpu/robust-nonanticipative-protected-bell-menu.js';

export {
  verifyRobustNonanticipativeProtectedBellMenu,
  type RobustNonanticipativeProtectedBellMenuReport,
} from './core/qpu/robust-nonanticipative-protected-bell-menu-replay.js';

export {
  synthesizeCommonAffineEncoding,
  type CommonAffineEncodingSynthesisRequest,
} from './research/common-affine-encoding-synthesis.js';

export {
  verifyCommonAffineEncodingSynthesis,
  type CommonAffineEncodingSynthesisReport,
} from './research/common-affine-encoding-synthesis-replay.js';

export {
  fitCommonAffineEncodingWeightedLeastSquares,
  type CommonAffineEncodingWeightedLeastSquaresRequest,
} from './research/common-affine-encoding-weighted-least-squares.js';

export {
  verifyCommonAffineEncodingWeightedLeastSquares,
  type CommonAffineEncodingWeightedLeastSquaresReport,
} from './research/common-affine-encoding-weighted-least-squares-replay.js';

export {
  selectCommonAffineEncodingMenu,
  type CommonAffineEncodingMenuRequest,
} from './core/qpu/common-affine-encoding-menu.js';

export {
  verifyCommonAffineEncodingMenu,
  type CommonAffineEncodingMenuReport,
} from './core/qpu/common-affine-encoding-menu-replay.js';

export {
  certifyFiniteFockNormalCumulants,
  type FiniteFockNormalCumulantsRequest,
} from './research/finite-fock-normal-cumulants.js';

export {
  verifyFiniteFockNormalCumulants,
  type FiniteFockNormalCumulantsReport,
} from './research/finite-fock-normal-cumulants-replay.js';

export {
  certifyFinitePassiveFockCumulantObstruction,
  type FinitePassiveFockCumulantObstructionRequest,
} from './research/finite-passive-fock-cumulant-obstruction.js';

export {
  verifyFinitePassiveFockCumulantObstruction,
  type FinitePassiveFockCumulantObstructionReport,
} from './research/finite-passive-fock-cumulant-obstruction-replay.js';

export {
  screenPassiveFockEncodingObstructionMenu,
  type PassiveFockEncodingObstructionMenuRequest,
} from './core/qpu/passive-fock-encoding-obstruction-menu.js';

export {
  verifyPassiveFockEncodingObstructionMenu,
  type PassiveFockEncodingObstructionMenuReport,
} from './core/qpu/passive-fock-encoding-obstruction-menu-replay.js';

export {
  certifyFinitePassiveFockSignalFidelity,
  type FinitePassiveFockSignalFidelityRequest,
} from './research/finite-passive-fock-signal-fidelity.js';

export {
  verifyFinitePassiveFockSignalFidelity,
  type FinitePassiveFockSignalFidelityReport,
} from './research/finite-passive-fock-signal-fidelity-replay.js';

export {
  selectPassiveFockPureSignalFidelityMenu,
  type PassiveFockPureSignalFidelityMenuRequest,
} from './core/qpu/passive-fock-pure-signal-fidelity-menu.js';

export {
  verifyPassiveFockPureSignalFidelityMenu,
  type PassiveFockPureSignalFidelityMenuReport,
} from './core/qpu/passive-fock-pure-signal-fidelity-menu-replay.js';

export {
  optimizePackedSpinRailPlacement,
  type PackedSpinRailPlacementRequest,
} from './research/packed-spin-rail-placement.js';

export {
  verifyPackedSpinRailPlacement,
  type PackedSpinRailPlacementReport,
} from './research/packed-spin-rail-placement-replay.js';

export {
  optimizePackedSpinRailReadout,
  type PackedSpinRailReadoutRequest,
} from './research/packed-spin-rail-readout.js';

export {
  verifyPackedSpinRailReadout,
  type PackedSpinRailReadoutReport,
} from './research/packed-spin-rail-readout-replay.js';

export {
  optimizePackedSpinRailTiming,
  type PackedSpinRailTimingRequest,
} from './research/packed-spin-rail-timing.js';

export {
  verifyPackedSpinRailTiming,
  type PackedSpinRailTimingReport,
} from './research/packed-spin-rail-timing-replay.js';

export {
  auditPackedSpinRailSyndromeObservables,
  type PackedSpinRailSyndromeObservableRequest,
} from './research/packed-spin-rail-syndrome-observables.js';

export {
  verifyPackedSpinRailSyndromeObservables,
  type PackedSpinRailSyndromeObservableReport,
} from './research/packed-spin-rail-syndrome-observables-replay.js';

export {
  censusPackedSpinRailDeclaredPauliFaults,
  type PackedSpinRailDeclaredPauliFaultCensusRequest,
} from './research/packed-spin-rail-declared-pauli-fault-census.js';

export {
  verifyPackedSpinRailDeclaredPauliFaultCensus,
  type PackedSpinRailDeclaredPauliFaultCensusReport,
} from './research/packed-spin-rail-declared-pauli-fault-census-replay.js';

export {
  compilePackedSpinRailFaultScreenArtifact,
  type PackedSpinRailFaultScreenArtifactRequest,
} from './core/qpu/packed-spin-rail-fault-screen-artifact.js';

export {
  verifyPackedSpinRailFaultScreenArtifact,
  type PackedSpinRailFaultScreenArtifactReport,
} from './core/qpu/packed-spin-rail-fault-screen-artifact-replay.js';

export {
  certifyPackedSpinRailCorrelatedPhaseLedger,
  type PackedSpinRailCorrelatedPhaseLedgerRequest,
} from './research/packed-spin-rail-correlated-phase-ledger.js';

export {
  verifyPackedSpinRailCorrelatedPhaseLedger,
  type PackedSpinRailCorrelatedPhaseLedgerReport,
} from './research/packed-spin-rail-correlated-phase-ledger-replay.js';

export {
  optimizePackedSpinRailCorrelatedEchoes,
  type PackedSpinRailCorrelatedEchoOptimizationRequest,
} from './research/packed-spin-rail-correlated-echo-optimization.js';

export {
  verifyPackedSpinRailCorrelatedEchoes,
  type PackedSpinRailCorrelatedEchoOptimizationReport,
} from './research/packed-spin-rail-correlated-echo-optimization-replay.js';

export {
  compilePackedSpinRailDeclaredResourceNoiseArtifact,
  type PackedSpinRailDeclaredResourceNoiseArtifactRequest,
} from './core/qpu/packed-spin-rail-declared-resource-noise-artifact.js';

export {
  verifyPackedSpinRailDeclaredResourceNoiseArtifact,
  type PackedSpinRailDeclaredResourceNoiseArtifactReport,
} from './core/qpu/packed-spin-rail-declared-resource-noise-artifact-replay.js';

export {
  optimizePackedDualSpinConveyorTiming,
  type PackedDualSpinConveyorTimingRequest,
} from './research/packed-dual-spin-conveyor-timing.js';

export {
  verifyPackedDualSpinConveyorTiming,
  type PackedDualSpinConveyorTimingReport,
} from './research/packed-dual-spin-conveyor-timing-replay.js';

export {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from './research/abstract-css-syndrome-order-equivalence.js';

export {
  verifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceReport,
} from './research/abstract-css-syndrome-order-equivalence-replay.js';

export {
  compilePackedDualSpinConveyorSyndromeArtifact,
  type PackedDualSpinConveyorSyndromeArtifactRequest,
} from './core/qpu/packed-dual-spin-conveyor-syndrome-artifact.js';

export {
  verifyPackedDualSpinConveyorSyndromeArtifact,
  type PackedDualSpinConveyorSyndromeArtifactReport,
} from './core/qpu/packed-dual-spin-conveyor-syndrome-artifact-replay.js';

export {
  censusAbstractCssRepeatedRoundFaults,
  type AbstractCssRepeatedRoundFaultCensusRequest,
} from './research/abstract-css-repeated-round-fault-census.js';

export {
  verifyAbstractCssRepeatedRoundFaultCensus,
  type AbstractCssRepeatedRoundFaultCensusReport,
} from './research/abstract-css-repeated-round-fault-census-replay.js';

export {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './core/qpu/packed-dual-spin-repeated-fault-artifact.js';

export {
  verifyPackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactReport,
} from './core/qpu/packed-dual-spin-repeated-fault-artifact-replay.js';

export {
  certifyPackedDualSpinCorrelatedPhaseLedger,
  type PackedDualSpinCorrelatedPhaseLedgerRequest,
} from './research/packed-dual-spin-correlated-phase-ledger.js';

export {
  verifyPackedDualSpinCorrelatedPhaseLedger,
  type PackedDualSpinCorrelatedPhaseLedgerReport,
} from './research/packed-dual-spin-correlated-phase-ledger-replay.js';

export {
  optimizeRobustCorrelatedExposureEchoes,
  type RobustCorrelatedExposureEchoOptimizationRequest,
} from './research/robust-correlated-exposure-echo-optimization.js';

export {
  verifyRobustCorrelatedExposureEchoes,
  type RobustCorrelatedExposureEchoOptimizationReport,
} from './research/robust-correlated-exposure-echo-optimization-replay.js';

export {
  optimizeTwoActionRobustBellChoice,
  type TwoActionRobustObliviousBellChoiceRequest,
} from './research/two-action-robust-oblivious-bell-choice.js';

export {
  verifyTwoActionRobustBellChoice,
  type TwoActionRobustBellChoiceReport,
} from './research/two-action-robust-oblivious-bell-choice-replay.js';

export {
  compilePackedDualSpinRobustCorrelatedEchoArtifact,
  type PackedDualSpinRobustCorrelatedEchoArtifactRequest,
} from './core/qpu/packed-dual-spin-robust-correlated-echo-artifact.js';

export {
  verifyPackedDualSpinRobustCorrelatedEchoArtifact,
  type PackedDualSpinRobustCorrelatedEchoArtifactReport,
} from './core/qpu/packed-dual-spin-robust-correlated-echo-artifact-replay.js';

export {
  optimizeFiniteObliviousRobustBellGame,
  type FiniteObliviousRobustBellGameRequest,
} from './research/finite-oblivious-robust-bell-game.js';

export {
  verifyFiniteObliviousRobustBellGame,
  type FiniteObliviousRobustBellGameReport,
} from './research/finite-oblivious-robust-bell-game-replay.js';

export {
  compileFiniteRobustBellChoiceTicketArtifact,
  type FiniteRobustBellChoiceTicketArtifactRequest,
} from './core/qpu/finite-robust-bell-choice-ticket-artifact.js';

export {
  verifyFiniteRobustBellChoiceTicketArtifact,
  resolveVerifiedFiniteRobustBellTicket,
  type FiniteRobustBellChoiceTicketArtifactReport,
} from './core/qpu/finite-robust-bell-choice-ticket-artifact-replay.js';

export {
  selectPackedDualSpinRepeatedFaultMenu,
  type PackedDualSpinRepeatedFaultMenuRequest,
} from './core/qpu/packed-dual-spin-repeated-fault-menu.js';

export {
  verifyPackedDualSpinRepeatedFaultMenu,
  type PackedDualSpinRepeatedFaultMenuReport,
} from './core/qpu/packed-dual-spin-repeated-fault-menu-replay.js';

export {
  selectPackedDualSpinMultiprogramMenu,
  type PackedDualSpinMultiprogramMenuRequest,
} from './core/qpu/packed-dual-spin-multiprogram-menu.js';

export {
  verifyPackedDualSpinMultiprogramMenu,
  type PackedDualSpinMultiprogramMenuReport,
} from './core/qpu/packed-dual-spin-multiprogram-menu-replay.js';

export {
  optimizeGappedSpinRailPlacement,
  type GappedSpinRailPlacementRequest,
} from './research/gapped-spin-rail-placement.js';

export {
  verifyGappedSpinRailPlacement,
  type GappedSpinRailPlacementReport,
} from './research/gapped-spin-rail-placement-replay.js';

export {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './research/abstract-css-repeated-fault-decoder-envelope.js';

export {
  verifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeReport,
} from './research/abstract-css-repeated-fault-decoder-envelope-replay.js';

export {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './core/qpu/packed-dual-spin-decoder-envelope-artifact.js';

export {
  verifyPackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactReport,
} from './core/qpu/packed-dual-spin-decoder-envelope-artifact-replay.js';

export {
  optimizeAbstractCssDetectorPostselectionEnvelope,
  type AbstractCssDetectorPostselectionEnvelopeRequest,
} from './research/abstract-css-detector-postselection-envelope.js';

export {
  verifyAbstractCssDetectorPostselectionEnvelope,
  type AbstractCssDetectorPostselectionEnvelopeReport,
} from './research/abstract-css-detector-postselection-envelope-replay.js';

export {
  optimizeAbstractCssRobustScenarioDecoder,
  type AbstractCssRobustScenarioDecoderRequest,
} from './research/abstract-css-robust-scenario-decoder.js';

export {
  verifyAbstractCssRobustScenarioDecoder,
  type AbstractCssRobustScenarioDecoderReport,
} from './research/abstract-css-robust-scenario-decoder-replay.js';

export {
  optimizeAbstractCssTwoScenarioRandomizedDecoder,
  type AbstractCssTwoScenarioRandomizedDecoderRequest,
} from './research/abstract-css-two-scenario-randomized-decoder.js';

export {
  verifyAbstractCssTwoScenarioRandomizedDecoder,
  type AbstractCssTwoScenarioRandomizedDecoderReport,
} from './research/abstract-css-two-scenario-randomized-decoder-replay.js';

export {
  certifyAbstractCssDetectorScenarioIdentifiability,
  type AbstractCssDetectorScenarioIdentifiabilityRequest,
} from './research/abstract-css-detector-scenario-identifiability.js';

export {
  verifyAbstractCssDetectorScenarioIdentifiability,
  type AbstractCssDetectorScenarioIdentifiabilityReport,
} from './research/abstract-css-detector-scenario-identifiability-replay.js';

export {
  optimizeOrderedBoundedResourceChoices,
  type OrderedBoundedResourceChoiceRequest,
} from './research/ordered-bounded-resource-choice.js';

export {
  verifyOrderedBoundedResourceChoices,
  type OrderedBoundedResourceChoiceReport,
} from './research/ordered-bounded-resource-choice-replay.js';

export {
  compileAbstractCssScenarioTableBundle,
  type AbstractCssScenarioTableBundleRequest,
  type AbstractCssVerifiedScenarioTableProof,
} from './research/abstract-css-scenario-table-bundle.js';

export {
  verifyAbstractCssScenarioTableBundle,
  type AbstractCssScenarioTableBundleReport,
} from './research/abstract-css-scenario-table-bundle-replay.js';

export {
  certifyAbstractCssBayesianHiddenScenarioDecoder,
  type AbstractCssBayesianHiddenScenarioDecoderRequest,
} from './research/abstract-css-bayesian-hidden-scenario-decoder.js';

export {
  verifyAbstractCssBayesianHiddenScenarioDecoder,
  type AbstractCssBayesianHiddenScenarioDecoderReport,
} from './research/abstract-css-bayesian-hidden-scenario-decoder-replay.js';

export {
  certifyAbstractCssDeclaredScenarioPosteriorEnvelope,
  type AbstractCssDeclaredScenarioPosteriorEnvelopeRequest,
} from './research/abstract-css-declared-scenario-posterior-envelope.js';

export {
  verifyAbstractCssDeclaredScenarioPosteriorEnvelope,
  type AbstractCssDeclaredScenarioPosteriorEnvelopeReport,
} from './research/abstract-css-declared-scenario-posterior-envelope-replay.js';

export {
  optimizeAbstractCssPosteriorBoxRobustDecoder,
  type AbstractCssPosteriorBoxRobustDecoderRequest,
} from './research/abstract-css-posterior-box-robust-decoder.js';

export {
  verifyAbstractCssPosteriorBoxRobustDecoder,
  type AbstractCssPosteriorBoxRobustDecoderReport,
} from './research/abstract-css-posterior-box-robust-decoder-replay.js';

export {
  certifyAbstractCssSectorDecoderComparison,
  type AbstractCssSectorDecoderComparisonRequest,
} from './research/abstract-css-sector-decoder-comparison.js';

export {
  verifyAbstractCssSectorDecoderComparison,
  type AbstractCssSectorDecoderComparisonReport,
} from './research/abstract-css-sector-decoder-comparison-replay.js';

export {
  certifyAbstractCssComponentHadamardDeformation,
  type AbstractCssComponentHadamardDeformationRequest,
} from './research/abstract-css-component-hadamard-deformation.js';

export {
  verifyAbstractCssComponentHadamardDeformation,
  type AbstractCssComponentHadamardDeformationReport,
} from './research/abstract-css-component-hadamard-deformation-replay.js';

export {
  selectPackedDualSpinComponentHadamardBiasMenu,
  type PackedDualSpinComponentHadamardBiasMenuRequest,
} from './core/qpu/packed-dual-spin-component-hadamard-bias-menu.js';

export {
  verifyPackedDualSpinComponentHadamardBiasMenu,
  type PackedDualSpinComponentHadamardBiasMenuReport,
} from './core/qpu/packed-dual-spin-component-hadamard-bias-menu-replay.js';

export {
  selectPackedDualSpinDecoderMultiprogramMenu,
  type PackedDualSpinDecoderMultiprogramMenuRequest,
} from './core/qpu/packed-dual-spin-decoder-multiprogram-menu.js';

export {
  verifyPackedDualSpinDecoderMultiprogramMenu,
  type PackedDualSpinDecoderMultiprogramMenuReport,
} from './core/qpu/packed-dual-spin-decoder-multiprogram-menu-replay.js';

export {
  compileFiniteBinaryPolicyDag,
  type FiniteBinaryPolicyDagRequest,
  type FiniteBinaryPolicyDagNode,
} from './research/finite-binary-policy-dag.js';

export {
  verifyFiniteBinaryPolicyDag,
  resolveVerifiedFiniteBinaryPolicyRecord,
  type FiniteBinaryPolicyDagReport,
} from './research/finite-binary-policy-dag-replay.js';

export {
  compileFiniteBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeRequest,
} from './research/finite-binary-policy-bytecode.js';

export {
  verifyFiniteBinaryPolicyBytecode,
  resolveVerifiedBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeReport,
} from './research/finite-binary-policy-bytecode-replay.js';

export {
  compileFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineRequest,
} from './research/finite-binary-policy-deadline.js';

export {
  verifyFiniteBinaryPolicyDeadline,
  resolveVerifiedBinaryPolicyDeadlineRecord,
  type FiniteBinaryPolicyDeadlineReport,
} from './research/finite-binary-policy-deadline-replay.js';

export {
  compileAbstractCssDecoderLookupControllerArtifact,
  type AbstractCssDecoderLookupControllerArtifactRequest,
} from './research/abstract-css-decoder-lookup-controller-artifact.js';

export {
  verifyAbstractCssDecoderLookupControllerArtifact,
  resolveVerifiedCssDecoderLookupControllerRecord,
  type AbstractCssDecoderLookupControllerArtifactReport,
} from './research/abstract-css-decoder-lookup-controller-artifact-replay.js';

export {
  compileAbstractCssPosteriorBoxFeedbackArtifact,
  type AbstractCssPosteriorBoxFeedbackArtifactRequest,
} from './research/abstract-css-posterior-box-feedback-artifact.js';

export {
  verifyAbstractCssPosteriorBoxFeedbackArtifact,
  resolveVerifiedCssPosteriorBoxFeedbackRecord,
  type AbstractCssPosteriorBoxFeedbackArtifactReport,
} from './research/abstract-css-posterior-box-feedback-artifact-replay.js';

export {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './core/qpu/packed-dual-spin-decoder-feedback-artifact.js';

export {
  verifyPackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactReport,
} from './core/qpu/packed-dual-spin-decoder-feedback-artifact-replay.js';

export {
  selectPackedDualSpinHeraldFeedbackMenu,
  type PackedDualSpinHeraldFeedbackMenuRequest,
} from './core/qpu/packed-dual-spin-herald-feedback-menu.js';

export {
  verifyPackedDualSpinHeraldFeedbackMenu,
  type PackedDualSpinHeraldFeedbackMenuReport,
} from './core/qpu/packed-dual-spin-herald-feedback-menu-replay.js';

export {
  optimizeFiniteFeedbackEngineScheduling,
  type FiniteFeedbackEngineSchedulingRequest,
} from './research/finite-feedback-engine-scheduling.js';

export {
  verifyFiniteFeedbackEngineScheduling,
  type FiniteFeedbackEngineSchedulingReport,
} from './research/finite-feedback-engine-scheduling-replay.js';

export {
  selectPackedDualSpinFeedbackEngineMenu,
  type PackedDualSpinFeedbackEngineMenuRequest,
} from './core/qpu/packed-dual-spin-feedback-engine-menu.js';

export {
  verifyPackedDualSpinFeedbackEngineMenu,
  type PackedDualSpinFeedbackEngineMenuReport,
} from './core/qpu/packed-dual-spin-feedback-engine-menu-replay.js';

export {
  compilePackedDualSpinPosteriorFeedbackArtifact,
  type PackedDualSpinPosteriorFeedbackArtifactRequest,
} from './core/qpu/packed-dual-spin-posterior-feedback-artifact.js';

export {
  verifyPackedDualSpinPosteriorFeedbackArtifact,
  resolveVerifiedPackedDualSpinPosteriorFeedbackRecord,
  type PackedDualSpinPosteriorFeedbackArtifactReport,
} from './core/qpu/packed-dual-spin-posterior-feedback-artifact-replay.js';

export {
  compileFiniteBinaryPolicyVectorBatch,
  type FiniteBinaryPolicyVectorBatchRequest,
} from './research/finite-binary-policy-vector-batch.js';

export {
  verifyFiniteBinaryPolicyVectorBatch,
  type FiniteBinaryPolicyVectorBatchReport,
} from './research/finite-binary-policy-vector-batch-replay.js';

export {
  compilePackedDualSpinVectorFeedbackBatch,
  type PackedDualSpinVectorFeedbackBatchRequest,
} from './core/qpu/packed-dual-spin-vector-feedback-batch.js';

export {
  verifyPackedDualSpinVectorFeedbackBatch,
  type PackedDualSpinVectorFeedbackBatchReport,
} from './core/qpu/packed-dual-spin-vector-feedback-batch-replay.js';

export {
  compileFiniteBinaryPolicySymbolicVectorBatch,
  type FiniteBinaryPolicySymbolicVectorBatchRequest,
} from './research/finite-binary-policy-symbolic-vector-batch.js';

export {
  verifyFiniteBinaryPolicySymbolicVectorBatch,
  type FiniteBinaryPolicySymbolicVectorBatchReport,
} from './research/finite-binary-policy-symbolic-vector-batch-replay.js';

export {
  materializeAbstractCssDecoderPauliFrameIntent,
  type AbstractCssDecoderPauliFrameIntentRequest,
} from './research/abstract-css-decoder-pauli-frame-intent.js';

export {
  verifyAbstractCssDecoderPauliFrameIntent,
  type AbstractCssDecoderPauliFrameIntentReport,
} from './research/abstract-css-decoder-pauli-frame-intent-replay.js';

export {
  certifyFiniteFeedbackEngineEnvelope,
  type FiniteFeedbackEngineEnvelopeRequest,
} from './research/finite-feedback-engine-envelope.js';

export {
  verifyFiniteFeedbackEngineEnvelope,
  type FiniteFeedbackEngineEnvelopeReport,
} from './research/finite-feedback-engine-envelope-replay.js';

export {
  optimizeFiniteFeedbackDagEngineScheduling,
  type FiniteFeedbackDagEngineSchedulingRequest,
} from './research/finite-feedback-dag-engine-scheduling.js';

export {
  verifyFiniteFeedbackDagEngineScheduling,
  type FiniteFeedbackDagEngineSchedulingReport,
} from './research/finite-feedback-dag-engine-scheduling-replay.js';

export {
  selectFiniteBinaryPolicyVariableOrderMenu,
  type FiniteBinaryPolicyVariableOrderMenuRequest,
} from './research/finite-binary-policy-variable-order-menu.js';

export {
  verifyFiniteBinaryPolicyVariableOrderMenu,
  resolveVerifiedFiniteBinaryPolicyVariableOrderRecord,
  type FiniteBinaryPolicyVariableOrderMenuReport,
} from './research/finite-binary-policy-variable-order-menu-replay.js';

export {
  compilePackedDualSpinDecoderVariableOrderFeedbackMenu,
  type PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
} from './core/qpu/packed-dual-spin-decoder-variable-order-feedback-menu.js';

export {
  verifyPackedDualSpinDecoderVariableOrderFeedbackMenu,
  resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord,
  type PackedDualSpinDecoderVariableOrderFeedbackMenuReport,
} from './core/qpu/packed-dual-spin-decoder-variable-order-feedback-menu-replay.js';

export {
  deriveAbstractCssDetectorBitOrderMenu,
  type AbstractCssDetectorBitOrderMenuRequest,
} from './research/abstract-css-detector-bit-order-menu.js';

export {
  verifyAbstractCssDetectorBitOrderMenu,
  type AbstractCssDetectorBitOrderMenuReport,
} from './research/abstract-css-detector-bit-order-menu-replay.js';

export {
  compilePackedDualSpinAutoDetectorOrderFeedback,
  type PackedDualSpinAutoDetectorOrderFeedbackRequest,
} from './core/qpu/packed-dual-spin-auto-detector-order-feedback.js';

export {
  verifyPackedDualSpinAutoDetectorOrderFeedback,
  resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord,
  type PackedDualSpinAutoDetectorOrderFeedbackReport,
} from './core/qpu/packed-dual-spin-auto-detector-order-feedback-replay.js';

export {
  certifyAbstractCssKnownStabilizerStateDecoderEnvelope,
  type AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
} from './research/abstract-css-known-stabilizer-state-decoder-envelope.js';

export {
  verifyAbstractCssKnownStabilizerStateDecoderEnvelope,
  type AbstractCssKnownStabilizerStateDecoderEnvelopeReport,
} from './research/abstract-css-known-stabilizer-state-decoder-envelope-replay.js';

export {
  compilePackedDualSpinKnownStateDecoderArtifact,
  type PackedDualSpinKnownStateDecoderArtifactRequest,
} from './core/qpu/packed-dual-spin-known-state-decoder-artifact.js';

export {
  verifyPackedDualSpinKnownStateDecoderArtifact,
  type PackedDualSpinKnownStateDecoderArtifactReport,
} from './core/qpu/packed-dual-spin-known-state-decoder-artifact-replay.js';

export {
  compileAbstractCssKnownStateFeedbackArtifact,
  type AbstractCssKnownStateFeedbackArtifactRequest,
} from './research/abstract-css-known-state-feedback-artifact.js';

export {
  verifyAbstractCssKnownStateFeedbackArtifact,
  resolveVerifiedCssKnownStateFeedbackRecord,
  type AbstractCssKnownStateFeedbackArtifactReport,
} from './research/abstract-css-known-state-feedback-artifact-replay.js';

export {
  compilePackedDualSpinKnownStateFeedbackArtifact,
  type PackedDualSpinKnownStateFeedbackArtifactRequest,
} from './core/qpu/packed-dual-spin-known-state-feedback-artifact.js';

export {
  verifyPackedDualSpinKnownStateFeedbackArtifact,
  resolveVerifiedPackedDualSpinKnownStateFeedbackRecord,
  type PackedDualSpinKnownStateFeedbackArtifactReport,
} from './core/qpu/packed-dual-spin-known-state-feedback-artifact-replay.js';

export {
  compileFiniteQsmAccessDag,
  type FiniteQsmAccessDagRequest,
  type FiniteQsmAccessOperation,
  type QsmGateKind,
  type QsmAccessMode,
} from './research/finite-qsm-access-dag.js';

export {
  verifyFiniteQsmAccessDag,
  type FiniteQsmAccessDagReport,
} from './research/finite-qsm-access-dag-replay.js';

export {
  compileFiniteQsmFixedSiteAuxiliaryPlan,
  type FiniteQsmFixedSiteAuxiliaryPlanRequest,
  type QsmAuxiliaryIdentity,
  type QsmAuxiliaryEvent,
} from './research/finite-qsm-fixed-site-auxiliary-plan.js';

export {
  verifyFiniteQsmFixedSiteAuxiliaryPlan,
  type FiniteQsmFixedSiteAuxiliaryPlanReport,
} from './research/finite-qsm-fixed-site-auxiliary-plan-replay.js';

export {
  simulateFiniteFtqcCycleFeedbackNetwork,
  type FiniteFtqcCycleFeedbackNetworkRequest,
  type FtqcCycleLinkDeclaration,
  type FtqcCycleSyndromePacket,
  type FtqcCycleFeedbackRow,
} from './research/finite-ftqc-cycle-feedback-network.js';

export {
  verifyFiniteFtqcCycleFeedbackNetwork,
  type FiniteFtqcCycleFeedbackNetworkReport,
} from './research/finite-ftqc-cycle-feedback-network-replay.js';

export {
  compilePackedDualSpinCycleFeedbackNetwork,
  type PackedDualSpinCycleFeedbackNetworkRequest,
} from './core/qpu/packed-dual-spin-cycle-feedback-network.js';

export {
  verifyPackedDualSpinCycleFeedbackNetwork,
  type PackedDualSpinCycleFeedbackNetworkReport,
} from './core/qpu/packed-dual-spin-cycle-feedback-network-replay.js';

export {
  type CatalystRationalInput,
  type CatalystQuadraticInput,
  type CatalystCyclotomicInput,
} from './research/bounded-catalyst-cyclotomic.js';

export {
  certifyExactSmallCatalystReturn,
  type ExactSmallCatalystReturnRequest,
} from './research/exact-small-catalyst-return.js';

export {
  verifyExactSmallCatalystReturn,
  type ExactSmallCatalystReturnReport,
} from './research/exact-small-catalyst-return-replay.js';

export {
  selectFiniteThetaCacheResourceMenu,
  type FiniteThetaCacheResourceMenuRequest,
  type ThetaCacheRationalBound,
} from './research/finite-theta-cache-resource-menu.js';

export {
  verifyFiniteThetaCacheResourceMenu,
  type FiniteThetaCacheResourceMenuReport,
} from './research/finite-theta-cache-resource-menu-replay.js';

export {
  certifyFiniteThetaCacheAngleCountBound,
  type FiniteThetaCacheAngleCountBoundRequest,
} from './research/finite-theta-cache-angle-count-bound.js';

export {
  verifyFiniteThetaCacheAngleCountBound,
  type FiniteThetaCacheAngleCountBoundReport,
} from './research/finite-theta-cache-angle-count-bound-replay.js';

export {
  compileFiniteThetaCacheOriginalRotationArtifact,
  type FiniteThetaCacheOriginalRotationArtifactRequest,
} from './research/finite-theta-cache-original-rotation-artifact.js';

export {
  verifyFiniteThetaCacheOriginalRotationArtifact,
  type FiniteThetaCacheOriginalRotationArtifactReport,
} from './research/finite-theta-cache-original-rotation-artifact-replay.js';

export {
  certifyExactRbStaticDetuningFilter,
  type ExactRbStaticDetuningFilterRequest,
  type RbSquareQuarterTurn,
} from './research/exact-rb-static-detuning-filter.js';

export {
  verifyExactRbStaticDetuningFilter,
  type ExactRbStaticDetuningFilterReport,
} from './research/exact-rb-static-detuning-filter-replay.js';

export {
  certifyFiniteWeightedUndetectedFaultProfile,
  type FiniteWeightedFaultProfileRequest,
  type FiniteWeightedFaultCostRow,
} from './research/finite-weighted-undetected-fault-profile.js';

export {
  verifyFiniteWeightedUndetectedFaultProfile,
  type FiniteWeightedUndetectedFaultProfileReport,
} from './research/finite-weighted-undetected-fault-profile-replay.js';

export {
  certifyFiniteWeightedFaultRefinement,
  type FiniteWeightedFaultRefinementRequest,
} from './research/finite-weighted-fault-refinement.js';

export {
  verifyFiniteWeightedFaultRefinement,
  type FiniteWeightedFaultRefinementReport,
} from './research/finite-weighted-fault-refinement-replay.js';

export {
  compilePackedDualSpinWeightedFaultProfileArtifact,
  type PackedDualSpinWeightedFaultProfileArtifactRequest,
} from './core/qpu/packed-dual-spin-weighted-fault-profile-artifact.js';

export {
  verifyPackedDualSpinWeightedFaultProfileArtifact,
  type PackedDualSpinWeightedFaultProfileArtifactReport,
} from './core/qpu/packed-dual-spin-weighted-fault-profile-artifact-replay.js';

export {
  compilePackedDualSpinWeightedFaultRefinementArtifact,
  type PackedDualSpinWeightedFaultRefinementArtifactRequest,
} from './core/qpu/packed-dual-spin-weighted-fault-refinement-artifact.js';

export {
  verifyPackedDualSpinWeightedFaultRefinementArtifact,
  type PackedDualSpinWeightedFaultRefinementArtifactReport,
} from './core/qpu/packed-dual-spin-weighted-fault-refinement-artifact-replay.js';

export {
  selectPackedDualSpinWeightedSafeRewriteMenu,
  type PackedDualSpinWeightedSafeRewriteMenuRequest,
} from './core/qpu/packed-dual-spin-weighted-safe-rewrite-menu.js';

export {
  verifyPackedDualSpinWeightedSafeRewriteMenu,
  type PackedDualSpinWeightedSafeRewriteMenuReport,
} from './core/qpu/packed-dual-spin-weighted-safe-rewrite-menu-replay.js';

export {
  evaluateRbFiniteFrequencyDetuningFilter,
  type RbFiniteFrequencyDetuningFilterRequest,
} from './research/rb-finite-frequency-detuning-filter.js';

export {
  verifyRbFiniteFrequencyDetuningFilter,
  type RbFiniteFrequencyDetuningFilterReport,
} from './research/rb-finite-frequency-detuning-filter-replay.js';

export {
  selectRbDeclaredSpectrumCompilationMenu,
  type RbDeclaredSpectrumCompilationMenuRequest,
} from './research/rb-declared-spectrum-compilation-menu.js';

export {
  verifyRbDeclaredSpectrumCompilationMenu,
  type RbDeclaredSpectrumCompilationMenuReport,
} from './research/rb-declared-spectrum-compilation-menu-replay.js';

export {
  compileFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceRequest,
  type QsmDynamicHomeEvent,
} from './research/finite-qsm-dynamic-home-trace.js';

export {
  verifyFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceReport,
} from './research/finite-qsm-dynamic-home-trace-replay.js';

export {
  searchFiniteQsmDynamicHome,
  type FiniteQsmDynamicHomeSearchRequest,
} from './research/finite-qsm-dynamic-home-search.js';

export {
  verifyFiniteQsmDynamicHomeSearch,
  type FiniteQsmDynamicHomeSearchReport,
} from './research/finite-qsm-dynamic-home-search-replay.js';

export {
  synthesizeFiniteDistributedCnotRegion,
  type DistributedCnotGate,
  type FiniteDistributedCnotRegionSynthesisRequest,
} from './research/finite-distributed-cnot-region-synthesis.js';

export {
  verifyFiniteDistributedCnotRegionSynthesis,
  type FiniteDistributedCnotRegionSynthesisReport,
} from './research/finite-distributed-cnot-region-synthesis-replay.js';

export {
  optimizeProgressiveDistributedCnotRegions,
  type ProgressiveDistributedCnotRegionOptimizerRequest,
} from './research/progressive-distributed-cnot-region-optimizer.js';

export {
  verifyProgressiveDistributedCnotRegions,
  type ProgressiveDistributedCnotRegionOptimizerReport,
} from './research/progressive-distributed-cnot-region-optimizer-replay.js';

export {
  compileProgressiveCnotQsmDynamicComparison,
  type ProgressiveCnotQsmDynamicComparisonRequest,
} from './research/progressive-cnot-qsm-dynamic-comparison.js';

export {
  verifyProgressiveCnotQsmDynamicComparison,
  type ProgressiveCnotQsmDynamicComparisonReport,
} from './research/progressive-cnot-qsm-dynamic-comparison-replay.js';

export {
  solveExactThreeBodyChainGround,
  type ExactThreeBodyChainGroundRequest,
  type ChainSpinInteger,
} from './research/exact-three-body-chain-ground.js';

export {
  verifyExactThreeBodyChainGround,
  type ExactThreeBodyChainGroundReport,
} from './research/exact-three-body-chain-ground-replay.js';

export {
  evaluateExactThreeBodyChainThermal,
  type ExactThreeBodyChainThermalRequest,
} from './research/exact-three-body-chain-thermal.js';

export {
  verifyExactThreeBodyChainThermal,
  type ExactThreeBodyChainThermalReport,
} from './research/exact-three-body-chain-thermal-replay.js';

export {
  matchExactThreeBodyChainThermalEnergy,
  type ExactThreeBodyChainThermalEnergyMatchRequest,
} from './research/exact-three-body-chain-thermal-energy-match.js';

export {
  verifyExactThreeBodyChainThermalEnergyMatch,
  type ExactThreeBodyChainThermalEnergyMatchReport,
} from './research/exact-three-body-chain-thermal-energy-match-replay.js';

export {
  compareFiniteThreeBodyChainThermalNullPair,
  type FiniteThreeBodyChainThermalNullPairRequest,
} from './research/finite-three-body-chain-thermal-null-pair.js';

export {
  verifyFiniteThreeBodyChainThermalNullPair,
  type FiniteThreeBodyChainThermalNullPairReport,
} from './research/finite-three-body-chain-thermal-null-pair-replay.js';

export {
  compareFiniteThreeBodyChainThermalNullCohort,
  type FiniteThreeBodyChainThermalNullCohortRequest,
} from './research/finite-three-body-chain-thermal-null-cohort.js';

export {
  verifyFiniteThreeBodyChainThermalNullCohort,
  type FiniteThreeBodyChainThermalNullCohortReport,
} from './research/finite-three-body-chain-thermal-null-cohort-replay.js';

export {
  certifyExactSmallQsmDynamicTraceSemantics,
  type ExactSmallQsmDynamicTraceSemanticsRequest,
} from './research/exact-small-qsm-dynamic-trace-semantics.js';
export { verifyExactSmallQsmDynamicTraceSemantics } from './research/exact-small-qsm-dynamic-trace-semantics-replay.js';

export {
  evaluateFiniteLinkRetryDebitSurvivalLaw,
  type FiniteLinkRetryDebitSurvivalRequest,
} from './research/finite-link-retry-debit-survival-law.js';
export { verifyFiniteLinkRetryDebitSurvivalLaw } from './research/finite-link-retry-debit-survival-law-replay.js';
export {
  optimizeFiniteHybridLinkService,
  type FiniteHybridLinkServiceRequest,
  type HybridLinkServiceAction,
  type HybridLinkServiceOutcome,
} from './research/finite-hybrid-link-service-plan.js';
export { verifyFiniteHybridLinkService } from './research/finite-hybrid-link-service-plan-replay.js';
export {
  evaluateExactRelaxationCollectionMemoryProfile,
  type ExactRelaxationCollectionMemoryRequest,
} from './research/exact-relaxation-collection-memory-profile.js';
export { verifyExactRelaxationCollectionMemoryProfile } from './research/exact-relaxation-collection-memory-profile-replay.js';
export {
  solvePrimePrescribedCommutationLinSat,
  type PrimePrescribedCommutationLinSatRequest,
} from './research/prime-prescribed-commutation-linsat.js';
export { verifyPrimePrescribedCommutationLinSat } from './research/prime-prescribed-commutation-linsat-replay.js';

export {
  evaluateExactHybridTraceSpeedMetrology,
  type ExactHybridTraceSpeedMetrologyRequest,
  type TraceSpeedRational,
} from './research/exact-hybrid-trace-speed-metrology.js';
export { verifyExactHybridTraceSpeedMetrology } from './research/exact-hybrid-trace-speed-metrology-replay.js';
export {
  optimizeExactHybridMetrologyReadoutPlan,
  type ExactHybridMetrologyReadoutPlanRequest,
} from './research/exact-hybrid-metrology-readout-plan.js';
export { verifyExactHybridMetrologyReadoutPlan } from './research/exact-hybrid-metrology-readout-plan-replay.js';
export {
  evaluateDdpPeriodicTwoStateProbability,
  type DdpPeriodicTwoStateRequest,
} from './research/ddp-periodic-two-state-probability.js';
export {
  replayDdpPeriodicTwoStateNumerically,
  type DdpNumericalReplayRequest,
} from './research/ddp-periodic-two-state-numerical-replay.js';
export {
  evaluateExactQecMeasurementMagicResourceEnvelope,
  type ExactQecMeasurementMagicResourceRequest,
} from './research/exact-qec-measurement-magic-resource-envelope.js';
export { verifyExactQecMeasurementMagicResourceEnvelope } from './research/exact-qec-measurement-magic-resource-envelope-replay.js';
export {
  compressFiniteSyndromeParities,
  type FiniteSyndromeParityCompressionRequest,
} from './research/finite-syndrome-parity-compression.js';
export { verifyFiniteSyndromeParityCompression } from './research/finite-syndrome-parity-compression-replay.js';
export {
  compileFiniteStabilizerCompressedRecovery,
  type FiniteStabilizerCompressedRecoveryRequest,
} from './research/finite-stabilizer-compressed-recovery-plan.js';
export { verifyFiniteStabilizerCompressedRecovery } from './research/finite-stabilizer-compressed-recovery-plan-replay.js';
export {
  optimizeExactSyndromeParityKernel,
  type ExactSyndromeParityKernelOptimumRequest,
} from './research/exact-syndrome-parity-kernel-optimum.js';
export { verifyExactSyndromeParityKernel } from './research/exact-syndrome-parity-kernel-optimum-replay.js';
export {
  evaluateExactProductGibbsSchmidtTruncation,
  type ExactProductGibbsSchmidtTruncationRequest,
} from './research/exact-product-gibbs-schmidt-truncation.js';
export { verifyExactProductGibbsSchmidtTruncation } from './research/exact-product-gibbs-schmidt-truncation-replay.js';
export {
  evaluatePurifiedGibbsRenyiCrossingThreshold,
  type PurifiedGibbsRenyiCrossingThresholdRequest,
} from './research/purified-gibbs-renyi-crossing-threshold.js';
export { verifyPurifiedGibbsRenyiCrossingThreshold } from './research/purified-gibbs-renyi-crossing-threshold-replay.js';
