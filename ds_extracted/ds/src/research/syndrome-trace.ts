/**
 * Audit a completed fixed-subset syndrome schedule, independent of the
 * policy that generated it. Inspired by arXiv:2612.35472 §IV.2 and App. H.1.
 * These describe acquisition, not logical decoding or realized error rates.
 */
import { validateSyndromePartition } from './syndrome-partition.js';
import type { SyndromeCheck, SyndromeGroup } from './syndrome-partition.js';
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';

export interface SuccessfulSyndromeMeasurement {
  readonly checkId: string;
  /** Complete successful acquisition interval, including its local buffer. */
  readonly startSlot: number;
  readonly endSlot: number;
}

export interface SyndromeSubsetWindow {
  readonly groupIndex: number;
  readonly startSlot: number;
  readonly endSlot: number;
  readonly successes: readonly SuccessfulSyndromeMeasurement[];
}

export interface SyndromeRoundTrace {
  readonly windows: readonly SyndromeSubsetWindow[];
}

export interface SyndromeScheduleTrace {
  readonly traceId: string;
  /** Canonical code, topology, slot duration and hardware/noise context. */
  readonly contextId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly startSlot: number;
  readonly rounds: readonly SyndromeRoundTrace[];
  /** First completed round with at least checks.length × this many acquisitions. */
  readonly targetMeanSuccesses: number;
}

export interface SyndromeTraceMetrics {
  readonly totalSlots: number;
  readonly rounds: number;
  readonly slotsPerRound: number;
  readonly totalSuccesses: number;
  readonly meanSuccessesPerCheck: number;
  readonly repeats: number;
  readonly repeatFraction: number | null;
  readonly missedCheckRounds: number;
  readonly missedFraction: number;
  readonly normalizedJainFairness: number | null;
  readonly temporalIrregularity: number | null;
  readonly checksEligibleForIrregularity: number;
  readonly checksWithNoSuccess: number;
  /** Includes waiting before first and after last successful completion. */
  readonly maxCompletionGapSlots: number;
  readonly firstTargetRound: number | null;
  readonly stoppedAtFirstTarget: boolean;
}

function count(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError('invalid syndrome trace slot/count');
}

function identity(value: unknown): void {
  if (typeof value !== 'string' || value.trim() === '')
    throw new RangeError('empty syndrome trace identity');
}

function origin(value: unknown): void {
  if (value !== 'synthetic' && value !== 'simulated' && value !== 'measured') {
    throw new RangeError('invalid syndrome trace evidence origin');
  }
}

/** Eq. (7), sample standard deviation of positive inter-completion gaps
 * divided by their mean. Fewer than three successful measurements is no evidence.
 */
function irregularity(completions: readonly number[]): number | null {
  if (completions.length < 3) return null;
  let mean = 0;
  let m2 = 0;
  let gaps = 0;
  for (let i = 1; i < completions.length; i++) {
    const gap = completions[i]! - completions[i - 1]!;
    gaps++;
    const delta = gap - mean;
    mean += delta / gaps;
    m2 += delta * (gap - mean);
  }
  return mean > 0 ? Math.sqrt(Math.max(0, m2 / (gaps - 1))) / mean : null;
}

/** Eq. (8), including zero-yield checks. Undefined for zero total yield or N=1. */
function normalizedJain(counts: readonly number[], total: number): number | null {
  if (counts.length < 2 || total === 0) return null;
  const n = counts.length;
  const sumSquares = counts.reduce((s, c) => s + (c / total) ** 2, 0);
  const jain = 1 / (n * sumSquares);
  return Math.max(0, Math.min(1, (jain - 1 / n) / (1 - 1 / n)));
}

/** A trace must contain each subset window in order in every represented
 * round, including zero-success windows. No unaccounted gaps, overlapping
 * windows or repeated simultaneous execution of the same check are allowed.
 */
export function auditSyndromeScheduleTrace(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  groups: readonly SyndromeGroup[],
  trace: SyndromeScheduleTrace,
): SyndromeTraceMetrics {
  identity(trace.traceId);
  identity(trace.contextId);
  origin(trace.evidenceOrigin);
  count(trace.startSlot);
  count(trace.targetMeanSuccesses, 1);
  const partition = validateSyndromePartition(moduleCount, checks, groups);
  if (!partition.valid) throw new Error(`invalid trace partition: ${partition.reasons.join(', ')}`);
  if (trace.rounds.length === 0)
    throw new RangeError('trace requires at least one completed round');
  const target = trace.targetMeanSuccesses * checks.length;
  const opportunities = trace.rounds.length * checks.length;
  count(target, 1);
  count(opportunities, 1);

  const completions = new Map(checks.map((c) => [c.id, [] as number[]]));
  let cursor = trace.startSlot;
  let totalSuccesses = 0;
  let firstSuccesses = 0;
  let firstTargetRound: number | null = null;

  for (const [roundIndex, round] of trace.rounds.entries()) {
    if (round.windows.length !== groups.length)
      throw new Error('trace round must include every group window');
    for (const [i, window] of round.windows.entries()) {
      count(window.startSlot);
      count(window.endSlot);
      if (
        window.groupIndex !== i ||
        window.startSlot !== cursor ||
        window.endSlot < window.startSlot
      ) {
        throw new Error('trace windows must be ordered, contiguous and nonoverlapping');
      }
      cursor = window.endSlot;
      const allowed = new Set(groups[i]!.checkIds);
      const byCheck = new Map<string, SuccessfulSyndromeMeasurement[]>();
      for (const success of window.successes) {
        count(success.startSlot);
        count(success.endSlot);
        if (!allowed.has(success.checkId)) throw new Error('success outside assigned group');
        if (
          success.startSlot < window.startSlot ||
          success.endSlot > window.endSlot ||
          success.endSlot <= success.startSlot
        ) {
          throw new Error('success interval outside group window');
        }
        const intervals = byCheck.get(success.checkId) ?? [];
        intervals.push(success);
        byCheck.set(success.checkId, intervals);
      }
      for (const [checkId, intervals] of byCheck) {
        firstSuccesses++;
        let previousEnd = window.startSlot;
        intervals.sort((a, b) => a.startSlot - b.startSlot || a.endSlot - b.endSlot);
        for (const interval of intervals) {
          if (interval.startSlot < previousEnd)
            throw new Error('overlapping success intervals for same check');
          previousEnd = interval.endSlot;
          completions.get(checkId)!.push(interval.endSlot);
          totalSuccesses++;
          count(totalSuccesses);
        }
      }
    }
    if (firstTargetRound === null && totalSuccesses >= target) firstTargetRound = roundIndex + 1;
  }

  const totalSlots = cursor - trace.startSlot;
  let maxCompletionGapSlots = 0;
  const values: number[] = [];
  for (const times of completions.values()) {
    const value = irregularity(times);
    if (value !== null) values.push(value);
    let previous = trace.startSlot;
    for (const time of times) {
      maxCompletionGapSlots = Math.max(maxCompletionGapSlots, time - previous);
      previous = time;
    }
    maxCompletionGapSlots = Math.max(maxCompletionGapSlots, cursor - previous);
  }
  const repeats = totalSuccesses - firstSuccesses;
  const missedCheckRounds = opportunities - firstSuccesses;
  const counts = [...completions.values()].map((times) => times.length);
  return {
    totalSlots,
    rounds: trace.rounds.length,
    slotsPerRound: totalSlots / trace.rounds.length,
    totalSuccesses,
    meanSuccessesPerCheck: totalSuccesses / checks.length,
    repeats,
    repeatFraction: totalSuccesses === 0 ? null : repeats / totalSuccesses,
    missedCheckRounds,
    missedFraction: missedCheckRounds / opportunities,
    normalizedJainFairness: normalizedJain(counts, totalSuccesses),
    temporalIrregularity:
      values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length,
    checksEligibleForIrregularity: values.length,
    checksWithNoSuccess: counts.filter((n) => n === 0).length,
    maxCompletionGapSlots,
    firstTargetRound,
    stoppedAtFirstTarget: firstTargetRound === trace.rounds.length,
  };
}

export interface SyndromeTraceComparison {
  readonly comparable: boolean;
  readonly reasons: readonly string[];
  readonly baseline: SyndromeTraceMetrics;
  readonly candidate: SyndromeTraceMetrics;
  /** The stopping target may overshoot; explicitly distinguish exact yield. */
  readonly equalAcquiredMeasurements: boolean;
  readonly slotDelta: number | null;
  readonly logicalAdvantageClaimAllowed: false;
}

/** Fixed-partition, fixed stopping-target comparison only. The schedules may
 * overshoot the same target differently; this is reported, never normalized
 * into an equal-measurement or logical-error claim.
 */
export function compareSyndromeScheduleTraces(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  groups: readonly SyndromeGroup[],
  baselineTrace: SyndromeScheduleTrace,
  candidateTrace: SyndromeScheduleTrace,
): SyndromeTraceComparison {
  const baseline = auditSyndromeScheduleTrace(moduleCount, checks, groups, baselineTrace);
  const candidate = auditSyndromeScheduleTrace(moduleCount, checks, groups, candidateTrace);
  const reasons: string[] = [];
  if (baselineTrace.traceId === candidateTrace.traceId) reasons.push('duplicate-trace');
  if (baselineTrace.contextId !== candidateTrace.contextId) reasons.push('context-mismatch');
  if (baselineTrace.evidenceOrigin !== candidateTrace.evidenceOrigin)
    reasons.push('evidence-origin-mismatch');
  if (baselineTrace.targetMeanSuccesses !== candidateTrace.targetMeanSuccesses)
    reasons.push('stopping-target-mismatch');
  if (!baseline.stoppedAtFirstTarget || !candidate.stoppedAtFirstTarget)
    reasons.push('stopping-target-not-respected');
  return {
    comparable: reasons.length === 0,
    reasons,
    baseline,
    candidate,
    equalAcquiredMeasurements: baseline.totalSuccesses === candidate.totalSuccesses,
    slotDelta: reasons.length === 0 ? candidate.totalSlots - baseline.totalSlots : null,
    logicalAdvantageClaimAllowed: false,
  };
}
