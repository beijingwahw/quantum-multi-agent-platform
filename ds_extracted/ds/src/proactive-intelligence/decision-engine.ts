/**
 * 决策引擎 (Brain)：规则存储、条件求值（事件/状态/时间/复合路径提取）
 * 与决策历史/指标。拆分自 index.ts——职责单一的决策层组件。
 *
 * 规则所有权契约：addRule 深拷贝入库，getRule/getAllRules 返回拷贝——
 * 引擎内部状态机（enabled/lastExecuted）与调用方对象彻底隔离。
 * 此前规则按引用入库：toggleRule/makeDecision 直接改写调用方对象、
 * 外部也能改 conditions 绕过冷却，EventEmitter 再把同一引用 emit
 * 出去放大别名风险。
 */

import { EventEmitter } from 'events';
import { performance } from 'node:perf_hooks';
import { ownNumber, setOwnNumber } from '../utils/label-record.js';
import { snapshotAction } from './action-snapshot.js';
import { logError } from '../utils/logger.js';
import { ConfigurationError } from '../utils/errors.js';
import type {
  Action,
  ActionExecution,
  BetweenCondition,
  Condition,
  DecisionContext,
  DecisionRecord,
  MatchesCondition,
  Metrics,
  MonitorEvent,
  Rule,
  ScalarCondition,
} from './types.js';

/**
 * 条件拷贝（边界防御）：between 的元组与 matches 的 RegExp 状态
 * （lastIndex）复制为新实例，标量值是不可变原语、原样传递。
 * 重载让判别联合的每个成员各自保持精确类型。
 */
function cloneCondition(c: ScalarCondition): ScalarCondition;
function cloneCondition(c: BetweenCondition): BetweenCondition;
function cloneCondition(c: MatchesCondition): MatchesCondition;
function cloneCondition(c: Condition): Condition;
function cloneCondition(c: Condition): Condition {
  switch (c.operator) {
    case 'between': {
      const [lower, upper] = c.value;
      return { ...c, value: [lower, upper] };
    }
    case 'matches':
      return {
        ...c,
        value: c.value instanceof RegExp ? new RegExp(c.value.source, c.value.flags) : c.value,
      };
    default:
      return { ...c };
  }
}

const cloneAction = snapshotAction;

/** 规则深拷贝（见类头「规则所有权契约」） */
function cloneRule(rule: Rule): Rule {
  const cloned: Rule = {
    ...rule,
    conditions: rule.conditions.map((c) => cloneCondition(c)),
    actions: rule.actions.map(cloneAction),
    ...(rule.lastExecuted === undefined
      ? {}
      : { lastExecuted: new Date(rule.lastExecuted.getTime()) }),
  };
  return cloned;
}

/**
 * 缺失值安全数值化：null/undefined/对象/NaN/空串一律返回 null。
 * 此前 Number(null)=0 使「字段缺失」在 greaterThan/lessThan/between
 * 中被当作 0 参与比较，比较条件可被缺失值误命中。
 */
function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

/**
 * 字符串形式 matches 模式的编译缓存（R13 性能）：以条件对象为弱键——
 * 条件随规则入库克隆而生、随规则移除而死，缓存生命周期与规则存储
 * 对齐。此前字符串模式在**每次条件求值**（每事件批 × 每规则）都
 * new RegExp 重编译。仅缓存成功编译的模式；非法模式保持逐次抛错
 * → false 的原路径。无 /g 旗标的 RegExp 无 lastIndex 状态，跨求值
 * 复用是纯函数语义。
 */
const compiledPatternCache = new WeakMap<object, RegExp>();

/**
 * 条件侧（规则作者书写的比较目标/边界）数值化：与字段侧 toNumber 的
 * 严格有限性不同，±Infinity 在这里是合法的规则语义——`between [5, Infinity]`
 * 表达「≥5」（预设规则 highCpuUsageRule 即此形态），若按 toNumber 拒绝，
 * 该上界恒为 null、条件恒假，规则永不触发（预设规则曾被整体判死）。
 * 仅拒绝 NaN/非数值形状；字段值（事件/状态侧）仍走 toNumber 严格口径。
 */
function toBound(value: unknown): number | null {
  if (typeof value === 'number') return Number.isNaN(value) ? null : value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export class DecisionEngine extends EventEmitter {
  private rules = new Map<string, Rule>();
  /** 规则最后执行时间旁路表：不写回规则对象，拷贝出库时合并呈现 */
  private lastExecutedById = new Map<string, { wall: Date; elapsed: number }>();
  private decisionHistory: DecisionRecord[] = [];
  private metrics: Metrics = {
    totalEventsProcessed: 0,
    totalDecisionsMade: 0,
    totalActionsExecuted: 0,
    actionsCompleted: 0,
    actionsFailed: 0,
    actionsRejected: 0,
    actionsSkipped: 0,
    averageDecisionTime: 0,
    averageExecutionTime: 0,
    rulesTriggered: {},
  };

  // 无构造配置（02#7）：引擎的全部行为参数都活在规则本身（阈值/窗口/
  // 重试策略），不存在引擎级旋钮——曾经保留的 _config 参数承诺了不
  // 存在的可配置性，是签名层面的谎言，删除而非实现假配置。
  constructor() {
    super();
  }

  private deliver(event: string, factory: () => unknown): void {
    for (const listener of this.rawListeners(event)) {
      try {
        Reflect.apply(listener, this, [factory()]);
      } catch (error) {
        logError('DecisionEngine', `'${event}' observer failed:`, error);
      }
    }
  }
  private copyActions(actions: Map<string, Action[]>): Map<string, Action[]> {
    return new Map([...actions].map(([id, list]) => [id, list.map(cloneAction)]));
  }

  /** 添加规则（深拷贝入库，见类头「规则所有权契约」） */
  addRule(rule: Rule): void {
    // 规则域守卫（负对照契约）：空 id 会以 '' 为键静默入库（按 id 的
    // 查询/删除语义全部失效）；非有限或负的 cooldown 会让
    // `elapsed < cooldown` 恒假——冷却被静默解除，规则每轮决策都触发。
    // 以 unknown 视图校验：类型标注对 JS 调用方不构成约束。
    const raw = rule as { id?: unknown; cooldown?: unknown } | null;
    if (raw === null || typeof raw.id !== 'string' || raw.id.length === 0) {
      throw new ConfigurationError(
        `Rule id must be a non-empty string, got ${String(raw === null ? raw : raw.id)}`,
      );
    }
    if (typeof raw.cooldown !== 'number' || !Number.isFinite(raw.cooldown) || raw.cooldown < 0) {
      throw new ConfigurationError(
        `Rule '${raw.id}' cooldown must be a finite non-negative number, got ${String(raw.cooldown)}`,
      );
    }
    // Imported wall metadata establishes cooldown age once at admission;
    // subsequent checks use a private elapsed timestamp and a copied Date.
    let restored: { wall: Date; elapsed: number } | undefined;
    if (rule.lastExecuted !== undefined) {
      if (!(rule.lastExecuted instanceof Date) || !Number.isFinite(rule.lastExecuted.getTime()))
        throw new ConfigurationError('Rule lastExecuted must be a valid Date');
      const wall = new Date(rule.lastExecuted.getTime());
      restored = { wall, elapsed: performance.now() - (Date.now() - wall.getTime()) };
    }
    this.rules.set(rule.id, cloneRule(rule));
    if (restored !== undefined) this.lastExecutedById.set(rule.id, restored);
    this.deliver('rule_added', () => this.snapshotRule(rule.id));
  }

  /** 移除规则 */
  removeRule(ruleId: string): boolean {
    const deleted = this.rules.delete(ruleId);
    if (deleted) {
      this.lastExecutedById.delete(ruleId);
      this.deliver('rule_removed', () => ruleId);
    }
    return deleted;
  }

  /** 出库快照（合并旁路 lastExecuted；对内部存储零别名） */
  private snapshotRule(ruleId: string): Rule | null {
    const rule = this.rules.get(ruleId);
    if (!rule) return null;
    const lastExecuted = this.lastExecutedById.get(ruleId);
    const snapshot = cloneRule(rule);
    if (lastExecuted) snapshot.lastExecuted = new Date(lastExecuted.wall.getTime());
    return snapshot;
  }

  /** 获取规则（拷贝出库） */
  getRule(ruleId: string): Rule | undefined {
    const snapshot = this.snapshotRule(ruleId);
    return snapshot ?? undefined;
  }

  /** 获取所有规则（拷贝出库） */
  getAllRules(): Rule[] {
    return Array.from(this.rules.keys())
      .map((id) => this.snapshotRule(id))
      .filter((r): r is Rule => r !== null);
  }

  /** 启用/禁用规则 */
  toggleRule(ruleId: string, enabled: boolean): boolean {
    const rule = this.rules.get(ruleId);
    if (!rule) return false;

    rule.enabled = enabled;
    this.deliver('rule_toggled', () => ({ ruleId, enabled }));
    return true;
  }

  /**
   * 做决策。
   *
   * 返回 Promise 是刻意的接口预留而非实现缺陷（02#8）：调用方（插件
   * 主循环）以 await 消费，未来执行链路异步化（如决策期引入异步特征
   * 提取）时签名不必破坏性变更。同步内核被 Promise.resolve 包装的
   * 「半异步」成本是一次微任务跳转，在此显式声明以正名。
   */
  makeDecision(context: DecisionContext): Promise<Map<string, Action[]>> {
    const startTime = performance.now();

    // 更新指标
    this.metrics.totalEventsProcessed += context.events.length;

    // 找到所有触发的规则
    const triggeredRules = this.evaluateRules(context);

    // 对规则按优先级排序
    triggeredRules.sort((a, b) => b.priority - a.priority);

    // 收集要执行的动作（每条规则至多出现一次，直接收集）。
    // 出库动作数组是逐动作拷贝（R12）：makeDecision 的返回值交给调用方
    // （插件层 brain 路径会向其 push 分配动作）——曾直接 set 内部存储
    // 引用，调用方改写会写穿规则存储（同名 'brain' 规则随批次无限
    // 膨胀且陈旧动作反复执行），违反类头「出库无别名」契约。
    const actions = new Map<string, Action[]>();
    for (const rule of triggeredRules) {
      actions.set(rule.id, rule.actions.map(cloneAction));

      // 更新规则触发计数
      setOwnNumber(
        this.metrics.rulesTriggered,
        rule.id,
        (ownNumber(this.metrics.rulesTriggered, rule.id) ?? 0) + 1,
      );

      // 更新最后执行时间（旁路表，不写回规则对象）
      this.lastExecutedById.set(rule.id, {
        wall: new Date(Date.now()),
        elapsed: performance.now(),
      });

      // 事件负载发只读快照（含冷却字段），不泄漏内部存储引用
      this.deliver('rule_triggered', () => this.snapshotRule(rule.id));
    }

    // 记录决策历史（事件只保留尾部快照：完整事件缓冲区由监控器管理，
    // 此处整表引用会让已被清理的事件随历史记录再存活1000轮）
    this.decisionHistory.push({
      timestamp: new Date(),
      context: { ...context, events: context.events.slice(-10) },
      triggeredRules: triggeredRules.map((r) => r.id),
      actions: Array.from(this.copyActions(actions).entries()),
    });

    // 限制历史记录大小
    if (this.decisionHistory.length > 1000) {
      this.decisionHistory = this.decisionHistory.slice(-1000);
    }

    // 更新决策时间指标
    const decisionTime = performance.now() - startTime;
    this.metrics.totalDecisionsMade += 1;
    this.metrics.averageDecisionTime =
      (this.metrics.averageDecisionTime * (this.metrics.totalDecisionsMade - 1) + decisionTime) /
      this.metrics.totalDecisionsMade;

    this.deliver('decision_made', () => ({
      triggeredRules: triggeredRules.map((r) => r.id),
      actions: this.copyActions(actions),
    }));

    return Promise.resolve(actions);
  }

  /** 评估规则 */
  private evaluateRules(context: DecisionContext): Rule[] {
    const triggered: Rule[] = [];

    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;

      // 检查冷却时间（旁路表读取）
      const lastExecuted = this.lastExecutedById.get(rule.id);
      if (lastExecuted) {
        const elapsed = performance.now() - lastExecuted.elapsed;
        if (elapsed < rule.cooldown) continue;
      }

      // 评估所有条件
      if (this.evaluateConditions(rule.conditions, context)) {
        triggered.push(rule);
      }
    }

    return triggered;
  }

  /**
   * 评估条件
   * logicalOperator 语义：该条件与「前面累计结果」之间的连接词
   * （首条件的连接词无意义、被忽略）；混合链从左到右求值、无优先级。
   * 短路只做「跳过不影响累计结果的项」（true OR x / false AND x），
   * 不得终止整条链——后面以 AND 连接的条件（或 OR 条件）仍可能
   * 翻转结果。[A=true, B(OR), C(AND)] 的正确值是 C，提前 break 会
   * 错误地返回 true（混合链规则误触发/漏触发的根源）。
   */
  private evaluateConditions(conditions: Condition[], context: DecisionContext): boolean {
    if (conditions.length === 0) return true;

    let result: boolean | null = null;

    for (let i = 0; i < conditions.length; i++) {
      const condition = conditions[i]!;
      const op = i === 0 ? 'AND' : (condition.logicalOperator ?? 'AND');

      // 该条件已无法改变累计结果：跳过求值，但继续扫描后续条件
      if (result === true && op === 'OR') continue;
      if (result === false && op === 'AND') continue;

      const conditionResult = this.evaluateCondition(condition, context);
      result =
        result === null
          ? conditionResult
          : op === 'AND'
            ? result && conditionResult
            : result || conditionResult;
    }

    return result ?? true;
  }

  /** 评估单个条件 */
  private evaluateCondition(condition: Condition, context: DecisionContext): boolean {
    let value: unknown;

    // 根据条件类型获取值
    switch (condition.type) {
      case 'event':
        value = this.extractEventValue(context.events, condition.field);
        break;
      case 'state':
        value = this.extractStateValue(context.currentState, condition.field);
        break;
      case 'time':
        value = this.extractTimeValue(condition.field);
        break;
      default:
        return false;
    }

    // 根据运算符比较。缺失值（null/undefined）一律不参与比较：
    // Number(null)=0 曾使 greaterThan/lessThan/between 被缺失值误命中，
    // String(undefined) 曾使 contains 命中 "undefined" 子串。
    switch (condition.operator) {
      case 'equals':
        return value === condition.value;
      case 'notEquals':
        return value !== condition.value;
      case 'contains':
      case 'notContains': {
        // 缺失值不参与（String(undefined) 曾使 contains 命中 "undefined" 子串）
        if (value == null || condition.value == null) return false;
        const contains = condition.operator === 'contains';
        // 数组成员语义：目标值按原值精确匹配（不字符串化）
        if (Array.isArray(value)) {
          return contains ? value.includes(condition.value) : !value.includes(condition.value);
        }
        // 02#6 remainder：子串语义仅存在于「值与条件值都是字符串」时
        // （string→includes）。数字/布尔排除在外——`12` 经隐式字符串化
        // "包含" `1` 是数值形状泄漏进子串域，不是语义；对象同样排除
        // （默认字符串化 '[object Object]' 无子串语义）。域外一律按
        // 条件不成立处理（notContains 不因「不含」而翻转成立）。
        if (typeof value !== 'string' || typeof condition.value !== 'string') {
          return false;
        }
        const hit = value.includes(condition.value);
        return contains ? hit : !hit;
      }
      case 'greaterThan': {
        const [num, target] = [toNumber(value), toBound(condition.value)];
        return num !== null && target !== null && num > target;
      }
      case 'lessThan': {
        const [num, target] = [toNumber(value), toBound(condition.value)];
        return num !== null && target !== null && num < target;
      }
      case 'between': {
        const num = toNumber(value);
        const lower = toBound(condition.value[0]);
        const upper = toBound(condition.value[1]);
        return num !== null && lower !== null && upper !== null && num >= lower && num <= upper;
      }
      case 'matches': {
        if (value == null) return false;
        // 对象/数组的默认字符串化无匹配语义（'[object Object]'）
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
          return false;
        }
        // 规则值约定为字符串或 RegExp；非法模式按条件不成立处理而非抛错
        try {
          const pattern = condition.value;
          if (pattern instanceof RegExp) {
            pattern.lastIndex = 0;
            try {
              return pattern.test(String(value));
            } finally {
              pattern.lastIndex = 0;
            }
          }
          // 字符串模式：按条件对象弱缓存编译产物（见 compiledPatternCache）
          let re = compiledPatternCache.get(condition);
          if (re === undefined) {
            re = new RegExp(pattern);
            compiledPatternCache.set(condition, re);
          }
          return re.test(String(value));
        } catch {
          return false;
        }
      }
      default:
        return false;
    }
  }

  /**
   * 从事件中提取值
   * 字段约定「事件类型.路径」：先按事件顶层字段解析（id/severity 等元数据），
   * 解析不到时回落到事件载荷 event.data（规则字段 'system_metrics.cpu'
   * 实际读取的是 data.cpu——修复此前只查事件根导致预设规则永不触发的缺陷）。
   */
  private extractEventValue(events: MonitorEvent[], field: string): unknown {
    if (events.length === 0) return null;

    const [eventType, ...path] = field.split('.');

    // 尾部反向扫描取该类型的最新事件（R13 性能：原 filter 分配整份匹配
    // 数组只为取末元素——这是每事件批 × 每事件条件的最高频求值面。
    // 反向首个命中 == filter 序的末位，选中事件逐点一致）
    let latestEvent: MonitorEvent | undefined;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]!.type === eventType) {
        latestEvent = events[i]!;
        break;
      }
    }
    if (latestEvent === undefined) return null;

    const fromRoot = this.extractNestedValue(latestEvent, path);
    if (fromRoot !== undefined) return fromRoot;
    return this.extractNestedValue(latestEvent.data, path);
  }

  /** 从状态中提取值 */
  private extractStateValue(state: unknown, field: string): unknown {
    const path = field.split('.');
    return this.extractNestedValue(state, path);
  }

  /** 提取时间值 */
  private extractTimeValue(field: string): number | boolean | null {
    const now = new Date();

    switch (field) {
      case 'hour':
        return now.getHours();
      case 'dayOfWeek':
        return now.getDay();
      case 'isWeekend':
        return now.getDay() === 0 || now.getDay() === 6;
      case 'isBusinessHours': {
        const hour = now.getHours();
        return hour >= 9 && hour < 18;
      }
      default:
        return null;
    }
  }

  /** 提取嵌套值 */
  private extractNestedValue(obj: unknown, path: string[]): unknown {
    let value = obj;
    for (const key of path) {
      if (value == null) return null;
      // Undefined preserves the documented event-root → payload fallback.
      // An explicit own null remains explicit, and inherited keys are absent.
      if (!Object.hasOwn(value, key)) return undefined;
      // 载荷形状动态：按字符串键逐层取值（非对象值同样透传，行为与旧实现一致）
      value = (value as Record<string, unknown>)[key];
    }
    return value;
  }

  /** 获取指标（rulesTriggered 深拷贝：浅拷贝会把内部计数表按引用泄漏出去） */
  getMetrics(): Metrics {
    return { ...this.metrics, rulesTriggered: { ...this.metrics.rulesTriggered } };
  }

  /**
   * 记录一次动作执行结果（由插件层在执行器完成后回调）。
   * 修复：此前 actionsCompleted/actionsFailed/averageExecutionTime
   * 恒为 0——执行器与决策引擎分离后结果从不回流。
   * rejected/skipped 计入独立字段且不进入 totalActionsExecuted
   * 与平均时延——它们从未真正执行。
   */
  recordExecution(execution: ActionExecution): void {
    if (execution.status === 'rejected') {
      this.metrics.actionsRejected += 1;
      return;
    }
    if (execution.status === 'skipped') {
      this.metrics.actionsSkipped += 1;
      return;
    }

    const explicit = execution.durationMs;
    const wallDuration =
      (execution.endTime ?? new Date()).getTime() - execution.startTime.getTime();
    const duration =
      explicit !== undefined && Number.isFinite(explicit) && explicit >= 0
        ? explicit
        : Number.isFinite(wallDuration)
          ? Math.max(0, wallDuration)
          : 0;
    this.metrics.totalActionsExecuted += 1;
    if (execution.status === 'completed') {
      this.metrics.actionsCompleted += 1;
    } else {
      this.metrics.actionsFailed += 1;
    }
    const n = this.metrics.totalActionsExecuted;
    this.metrics.averageExecutionTime =
      (this.metrics.averageExecutionTime * (n - 1) + duration) / n;
  }

  /** 重置指标 */
  resetMetrics(): void {
    this.metrics = {
      totalEventsProcessed: 0,
      totalDecisionsMade: 0,
      totalActionsExecuted: 0,
      actionsCompleted: 0,
      actionsFailed: 0,
      actionsRejected: 0,
      actionsSkipped: 0,
      averageDecisionTime: 0,
      averageExecutionTime: 0,
      rulesTriggered: {},
    };
  }

  private snapshotRecord(record: DecisionRecord): DecisionRecord {
    return {
      ...record,
      timestamp: new Date(record.timestamp.getTime()),
      triggeredRules: [...record.triggeredRules],
      actions: record.actions.map(([id, list]) => [id, list.map(cloneAction)]),
      context: {
        ...record.context,
        events: record.context.events.slice(),
        rules: record.context.rules.map(cloneRule),
        history: record.context.history.slice(),
      },
    };
  }
  /** 获取决策历史 */
  getDecisionHistory(limit?: number): DecisionRecord[] {
    // limit 域守卫（负对照契约）：此前的 falsy 判定让 limit=0 返回「全部」
    // 历史（0 被理解为无限制）；负数经 slice(-limit) 反而丢弃头部若干条。
    // 0 的正确语义是「取最近 0 条」（空数组），非法值显式拒绝。
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) {
      throw new ConfigurationError(
        `getDecisionHistory() limit must be a non-negative integer, got ${String(limit)}`,
      );
    }
    if (limit !== undefined) {
      return this.decisionHistory
        .slice(Math.max(0, this.decisionHistory.length - limit))
        .map((r) => this.snapshotRecord(r));
    }
    return this.decisionHistory.map((r) => this.snapshotRecord(r));
  }
}
