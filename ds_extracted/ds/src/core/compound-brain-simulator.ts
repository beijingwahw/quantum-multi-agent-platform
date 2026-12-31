/**
 * CompoundBrainSimulator —— CompoundBrain 的实验驱动器（08#11 关注点分离）
 *
 * 复利增长机制（allocateBatch/settle/WDP/校准）与实验工具（真实动力学
 * 抽样、DSIC 虚报）此前同居 CompoundBrain——实验关注点渗入核心机制类。
 * 本类把实验面整体迁出：机制类只保留 allocateBatch/settle 与只读的
 * 模拟驱动面（setBid/simFacts），真实学习动力学
 *    q = base + α(1−base)(1−e^{−βk})
 * 与成败抽样的 RNG 流完全由本模拟器持有。
 *
 * The RNG remains one draw per admitted assignment in allocation order.
 * Concurrent tasks now use the authoritative assignment-time capital rather
 * than learning from other settlements in the same batch. The shared stable
 * learning expression and committed outcome check preserve that model boundary.

 */

import { MechanismError } from '../utils/errors.js';
import { effectiveQuality } from './market-estimation.js';
import { Mulberry32, DEFAULT_SEED } from '../utils/rng.js';
import type {
  CompoundAllocation,
  CompoundBrain,
  CompoundTaskSpec,
  Settlement,
} from './compound-brain.js';

/** 模拟器选项：真实学习参数（机制不可见）与抽样种子 */
export interface CompoundBrainSimulatorOptions {
  /** 真实学习幅度 α（机制不可见；0 = 不可学习对照臂） */
  simAlpha: number;
  /** 真实学习速率 β（机制不可见） */
  simBeta: number;
  /** 抽样种子（缺省平台默认 42；与迁移前 config.seed 同源同流） */
  seed?: number;
}

export class CompoundBrainSimulator {
  private readonly brain: CompoundBrain;
  private readonly simAlpha: number;
  private readonly simBeta: number;
  private readonly rngSource: Mulberry32;

  // 04 P2-11（erasableSyntaxOnly）：参数属性改为显式字段 + 构造器赋值
  constructor(brain: CompoundBrain, options: CompoundBrainSimulatorOptions) {
    this.brain = brain;
    this.simAlpha = options.simAlpha;
    this.simBeta = options.simBeta;
    this.rngSource = new Mulberry32(options.seed ?? DEFAULT_SEED);
  }

  /** 实验用：虚报成本（DSIC 检验）。未知 id 立即抛错（与旧
   * CompoundBrain.misreport 同款）：静默跳过会让 DSIC 实验带着错误
   * 定价跑完全程 */
  misreport(agentId: string, bid: number): void {
    this.brain.setBid(agentId, bid);
  }

  /**
   * 一步模拟：分配 → 按真实动力学抽成败 → 结算。
   * 返回本批真实福利 Σ(v·success − trueCost)。
   */
  simulateBatch(tasks: CompoundTaskSpec[]): {
    allocation: CompoundAllocation;
    settlements: Settlement[];
    realizedWelfare: number;
  } {
    const allocation = this.brain.allocateBatch(tasks);
    const settlements: Settlement[] = [];
    let realized = 0;
    // Freeze each task's exact admitted capital before any settlement.
    const facts = allocation.assignments.map((asg) => {
      const fact = this.brain.simFactsAtAssignment(asg.taskId);
      if (fact?.agentId !== asg.agentId || fact.capability !== asg.capability)
        throw new MechanismError('Compound simulator allocation is no longer pending');
      return {
        asg,
        fact,
        q: effectiveQuality(
          fact.trueQuality,
          fact.capitalAtAssignment,
          this.simAlpha,
          this.simBeta,
        ),
      };
    });
    for (const { asg, fact, q } of facts) {
      const success = this.rngSource.next() < q;
      if (!this.brain.settle(asg.taskId, success))
        throw new MechanismError('Compound simulation result was not committed');
      realized += (success ? fact.taskValue : 0) - fact.trueCost;
      settlements.push({
        taskId: asg.taskId,
        agentId: asg.agentId,
        capability: asg.capability,
        success,
        capitalAtAssignment: fact.capitalAtAssignment,
      });
    }
    return { allocation, settlements, realizedWelfare: realized };
  }
}
