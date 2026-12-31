/**
 * Bounded adaptive subset scheduling. The yield update follows Eq. (2)–(4)
 * of arXiv:2612.35472 using a declared fixed baseline. Gap-responsive and
 * complete-subset directives are explicitly capped variants of the paper's
 * unbounded policies; a cap hit cannot guarantee every check succeeds.
 */
import { validateSyndromePartition } from './syndrome-partition.js';
import type { SyndromeCheck, SyndromeGroup } from './syndrome-partition.js';
import { auditSyndromeScheduleTrace } from './syndrome-trace.js';
import type { SyndromeScheduleTrace } from './syndrome-trace.js';
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';

export type SyndromeAllocationStrategy =
  'fixed' | 'yield-tracking' | 'gap-responsive' | 'complete-subset';

export interface SyndromeGroupAllocation {
  readonly groupIndex: number;
  readonly baselineSlots: number;
  readonly bufferSlots: number;
  readonly hardCapSlots: number;
}

export interface AdaptiveSyndromePolicy {
  readonly strategy: SyndromeAllocationStrategy;
  readonly contextId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly targetYield: number;
  readonly adjustmentStrength: number;
  readonly maxRoundSlots: number;
}

export interface SyndromeSubsetDirective {
  readonly groupIndex: number;
  readonly checkIds: readonly string[];
  readonly priorityCheckIds: readonly string[];
  readonly mode: 'fixed-cutoff' | 'until-priority-or-cap';
  /** Maximum allocation consumed by this directive. */
  readonly cutoffSlots: number;
  readonly minimumAcquisitionSlots: number;
  readonly previousYield: number | null;
  readonly requestedSlotsBeforeCap: number;
}

export interface AdaptiveSyndromeRound {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly directives: readonly SyndromeSubsetDirective[];
  readonly worstCaseRoundSlots: number;
}

function count(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError('invalid adaptive syndrome slot/count');
}

function strategy(value: unknown): void {
  if (
    value !== 'fixed' &&
    value !== 'yield-tracking' &&
    value !== 'gap-responsive' &&
    value !== 'complete-subset'
  ) {
    throw new Error('invalid syndrome allocation strategy');
  }
}

function validMode(value: unknown): boolean {
  return value === 'fixed-cutoff' || value === 'until-priority-or-cap';
}

function validOrigin(value: unknown): boolean {
  return value === 'synthetic' || value === 'simulated' || value === 'measured';
}

/** Generate directives without executing QEC or inventing missing successes.
 * The previous trace, when present, must be in the same context and have
 * not yet reached its declared stopping target. Resource infeasibility is
 * reported explicitly, never hidden by a silent global rescaling.
 */
export function planAdaptiveSyndromeRound(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  groups: readonly SyndromeGroup[],
  allocations: readonly SyndromeGroupAllocation[],
  policy: AdaptiveSyndromePolicy,
  previous?: SyndromeScheduleTrace,
): AdaptiveSyndromeRound {
  const certificate = validateSyndromePartition(moduleCount, checks, groups);
  if (!certificate.valid) throw new Error('invalid adaptive syndrome partition');
  strategy(policy.strategy);
  if (
    typeof policy.contextId !== 'string' ||
    !policy.contextId.trim() ||
    !validOrigin(policy.evidenceOrigin)
  ) {
    throw new RangeError('missing adaptive syndrome context');
  }
  count(policy.maxRoundSlots, 1);
  if (
    !Number.isFinite(policy.targetYield) ||
    policy.targetYield <= 0 ||
    !Number.isFinite(policy.adjustmentStrength) ||
    policy.adjustmentStrength < 0 ||
    policy.adjustmentStrength > 1
  ) {
    throw new RangeError('invalid yield target or adjustment strength');
  }
  if (allocations.length !== groups.length) throw new Error('allocation missing subset');
  for (const [i, allocation] of allocations.entries()) {
    count(allocation.baselineSlots, 1);
    count(allocation.bufferSlots);
    count(allocation.hardCapSlots, 1);
    count(allocation.bufferSlots + 1, 1);
    if (
      allocation.groupIndex !== i ||
      allocation.baselineSlots < allocation.bufferSlots + 1 ||
      allocation.hardCapSlots < allocation.baselineSlots
    ) {
      throw new RangeError('noncanonical group allocation or invalid cutoff bounds');
    }
  }

  if (previous !== undefined) {
    if (
      previous.contextId !== policy.contextId ||
      previous.evidenceOrigin !== policy.evidenceOrigin
    ) {
      throw new Error('previous trace context mismatch');
    }
    const metrics = auditSyndromeScheduleTrace(moduleCount, checks, groups, previous);
    if (metrics.firstTargetRound !== null) {
      return {
        eligible: false,
        reasons: ['stopping-target-reached'],
        directives: [],
        worstCaseRoundSlots: 0,
      };
    }
  }
  const lastRound = previous?.rounds[previous.rounds.length - 1];
  const reasons: string[] = [];
  const directives: SyndromeSubsetDirective[] = [];
  let worstCaseRoundSlots = 0;
  for (const [i, group] of groups.entries()) {
    const allocation = allocations[i]!;
    const last = lastRound?.windows[i];
    const previousYield = last === undefined ? null : last.successes.length / group.checkIds.length;
    const missed =
      last === undefined
        ? []
        : group.checkIds.filter((id) => !last.successes.some((s) => s.checkId === id));
    let priority: readonly string[] = [];
    if (policy.strategy === 'complete-subset') priority = group.checkIds;
    if (policy.strategy === 'gap-responsive' && last !== undefined) priority = missed;
    let requested = allocation.baselineSlots;
    if (priority.length > 0) {
      requested = allocation.hardCapSlots;
    } else if (policy.strategy === 'yield-tracking' && previousYield !== null) {
      const ratio =
        previousYield === 0 ? 2 : Math.max(0.5, Math.min(2, policy.targetYield / previousYield));
      // Anchored to the fixed baseline, not the last allocation.
      requested = Math.max(
        allocation.bufferSlots + 1,
        Math.round(allocation.baselineSlots * (1 + policy.adjustmentStrength * (ratio - 1))),
      );
      count(requested, 1);
    }
    if (requested > allocation.hardCapSlots) reasons.push(`subset-cap:${i}`);
    const cutoffSlots = Math.min(requested, allocation.hardCapSlots);
    worstCaseRoundSlots += cutoffSlots;
    count(worstCaseRoundSlots);
    directives.push({
      groupIndex: i,
      checkIds: [...group.checkIds],
      priorityCheckIds: [...priority],
      mode: priority.length > 0 ? 'until-priority-or-cap' : 'fixed-cutoff',
      cutoffSlots,
      minimumAcquisitionSlots: allocation.bufferSlots + 1,
      previousYield,
      requestedSlotsBeforeCap: requested,
    });
  }
  if (worstCaseRoundSlots > policy.maxRoundSlots) reasons.push('round-slot-budget');
  return { eligible: reasons.length === 0, reasons, directives, worstCaseRoundSlots };
}

/** Evaluate the modeled stop rule for a directive from an admitted plan.
 * The caller must only count successfully completed acquisitions; this
 * function does not manufacture a completion event or execute a check.
 */
export function evaluateSyndromeSubsetStop(
  directive: SyndromeSubsetDirective,
  elapsedSlots: number,
  succeededCheckIds: readonly string[],
): {
  readonly stop: boolean;
  readonly reason: 'continue' | 'fixed-cutoff' | 'priority-complete' | 'hard-cap';
  readonly missingPriority: readonly string[];
} {
  if (!validMode(directive.mode)) throw new Error('invalid subset stop mode');
  count(elapsedSlots);
  count(directive.cutoffSlots, 1);
  count(directive.minimumAcquisitionSlots, 1);
  if (
    elapsedSlots > directive.cutoffSlots ||
    directive.cutoffSlots < directive.minimumAcquisitionSlots
  ) {
    throw new RangeError('subset execution exceeded declared cutoff or invalid minimum');
  }
  const allowed = new Set(directive.checkIds);
  if (
    allowed.size === 0 ||
    allowed.size !== directive.checkIds.length ||
    new Set(directive.priorityCheckIds).size !== directive.priorityCheckIds.length ||
    directive.priorityCheckIds.some((id) => !allowed.has(id)) ||
    succeededCheckIds.some((id) => !allowed.has(id))
  ) {
    throw new Error('invalid subset success or priority evidence');
  }
  if (succeededCheckIds.length > 0 && elapsedSlots < directive.minimumAcquisitionSlots) {
    throw new Error('success cannot precede the minimum acquisition time');
  }
  const succeeded = new Set(succeededCheckIds);
  const missingPriority = directive.priorityCheckIds.filter((id) => !succeeded.has(id));
  if (directive.mode === 'fixed-cutoff') {
    if (directive.priorityCheckIds.length > 0)
      throw new Error('fixed cutoff must not have priority checks');
    return {
      stop: elapsedSlots === directive.cutoffSlots,
      reason: elapsedSlots === directive.cutoffSlots ? 'fixed-cutoff' : 'continue',
      missingPriority,
    };
  }
  if (directive.priorityCheckIds.length === 0) {
    throw new Error('invalid priority stop directive');
  }
  if (missingPriority.length === 0)
    return { stop: true, reason: 'priority-complete', missingPriority };
  if (elapsedSlots === directive.cutoffSlots)
    return { stop: true, reason: 'hard-cap', missingPriority };
  return { stop: false, reason: 'continue', missingPriority };
}
