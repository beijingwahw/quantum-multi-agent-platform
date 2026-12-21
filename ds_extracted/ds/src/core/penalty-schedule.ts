/** Feasibility-driven penalty schedules; no quantum-advantage claim. */
export interface PenaltySchedule {
  readonly start: number;
  readonly end: number;
  readonly piecewiseAt?: number;
}
export interface PenaltySchedulePoint {
  readonly penalties: readonly number[];
  readonly feasibility: number;
  readonly objective: number;
  readonly loss: number;
}
export function evaluatePenaltySchedule(
  schedules: readonly PenaltySchedule[],
  points: readonly PenaltySchedulePoint[],
  feasibilityWeight: number,
): { readonly best: PenaltySchedulePoint | null; readonly score: number } {
  if (
    !schedules.length ||
    !points.length ||
    !Number.isFinite(feasibilityWeight) ||
    feasibilityWeight < 0
  ) {
    throw new RangeError('Expected schedules, points, and nonnegative feasibility weight');
  }
  if (
    schedules.some(
      (s) => !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end < s.start,
    )
  ) {
    throw new RangeError('Invalid penalty schedule');
  }
  const valid = points.filter(
    (p) =>
      p.penalties.length === schedules.length &&
      p.penalties.every((x) => Number.isFinite(x) && x >= 0) &&
      Number.isFinite(p.feasibility) &&
      p.feasibility >= 0 &&
      p.feasibility <= 1 &&
      Number.isFinite(p.objective) &&
      Number.isFinite(p.loss),
  );
  if (!valid.length) return { best: null, score: Number.POSITIVE_INFINITY };
  const best = valid.reduce((a, b) =>
    b.loss + feasibilityWeight * (1 - b.feasibility) <
    a.loss + feasibilityWeight * (1 - a.feasibility)
      ? b
      : a,
  );
  return { best, score: best.loss + feasibilityWeight * (1 - best.feasibility) };
}
