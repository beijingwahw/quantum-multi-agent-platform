import {
  auditQaoaMatchedLandscape,
  type QaoaLandscapePlan,
  type QaoaLandscapePolynomial,
  type QaoaLandscapeCohort,
} from './qaoa-landscape-audit.js';
export interface QaoaShotConfidenceRequest {
  readonly plan: QaoaLandscapePlan;
  readonly ideal: QaoaLandscapeCohort;
  readonly condition: QaoaLandscapeCohort;
  readonly errorProbability: number;
  /** Caller declaration: complete independent fresh shots per fixed grid point. */
  readonly independentShotsDeclared: true;
}
export interface QaoaShotInterval {
  lower: number;
  upper: number;
}
const value = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
function spanBounds(rows: readonly QaoaShotInterval[]): QaoaShotInterval {
  const lower = Math.max(
    0,
    Math.max(...rows.map((x) => x.lower)) - Math.min(...rows.map((x) => x.upper)),
  );
  const upper = Math.max(
    0,
    Math.max(...rows.map((x) => x.upper)) - Math.min(...rows.map((x) => x.lower)),
  );
  return { lower, upper };
}
function compression(a: QaoaShotInterval, b: QaoaShotInterval) {
  if (a.lower <= 0) return null;
  return { lower: 1 - b.upper / a.lower, upper: 1 - b.lower / a.upper };
}
function candidates(rows: ReadonlyArray<{ id: string; total: QaoaShotInterval }>) {
  const bestUpper = Math.min(...rows.map((x) => x.total.upper));
  return rows.filter((x) => x.total.lower <= bestUpper).map((x) => x.id);
}
/** Conservative simultaneous Hoeffding intervals for shot noise only.
 * No inference about calibration drift, qubit placement, or device origin. */
export function boundQaoaLandscapeShotConfidence(r: QaoaShotConfidenceRequest) {
  if (
    ![true].includes(r.independentShotsDeclared) ||
    !Number.isFinite(r.errorProbability) ||
    r.errorProbability <= 0 ||
    r.errorProbability >= 1
  )
    throw new RangeError('A valid declared IID shot confidence level is required');
  const a = auditQaoaMatchedLandscape(r.plan, r.ideal, r.condition),
    n = r.plan.variables,
    N = 1 << n;
  function range(p: QaoaLandscapePolynomial) {
    // QaoaShotInterval enclosing all binary polynomial energies by summing term
    // minima/maxima. Safe even when correlations make it conservative.
    let lower = p.constant,
      upper = p.constant;
    for (const v of [...p.linear, ...p.couplings.map((c) => c.coefficient)]) {
      lower += Math.min(0, v);
      upper += Math.max(0, v);
    }
    return { lower, upper };
  }
  const objective = range(r.plan.objective),
    penalty = range(r.plan.penalty);
  // The exact audit already checked nonnegative penalty on all states.
  penalty.lower = Math.max(0, penalty.lower);
  const total = { lower: objective.lower + penalty.lower, upper: objective.upper + penalty.upper };
  const comparisons = 2 * r.plan.grid.length * 4;
  const factor = Math.log((2 * comparisons) / r.errorProbability);
  function bound(mean: number, limits: QaoaShotInterval, shots: number) {
    const radius = (limits.upper - limits.lower) * Math.sqrt(factor / (2 * shots));
    // Deliberate numeric padding at energy scale; no formal IEEE interval
    // claim is made for transcendental floating-point calculations.
    const pad =
      32 *
      Number.EPSILON *
      Math.max(1, Math.abs(mean), Math.abs(limits.lower), Math.abs(limits.upper), radius);
    return {
      lower: Math.max(limits.lower, mean - radius - pad),
      upper: Math.min(limits.upper, mean + radius + pad),
    };
  }
  function rows(x: typeof a.ideal) {
    return x.map((p) => {
      const shots = Number(p.shots);
      return {
        id: p.id,
        total: bound(value(p.total), total, shots),
        objective: bound(value(p.objective), objective, shots),
        penalty: bound(value(p.penalty), penalty, shots),
        feasible: bound(value(p.feasible), { lower: 0, upper: 1 }, shots),
      };
    });
  }
  const ideal = rows(a.ideal),
    condition = rows(a.condition);
  const metrics = ['total', 'objective', 'penalty'] as const;
  const spans = Object.fromEntries(
    metrics.map((k) => [
      k,
      {
        ideal: spanBounds(ideal.map((p) => p[k])),
        condition: spanBounds(condition.map((p) => p[k])),
      },
    ]),
  ) as Record<(typeof metrics)[number], { ideal: QaoaShotInterval; condition: QaoaShotInterval }>;
  const compressionBounds = Object.fromEntries(
    metrics.map((k) => [k, compression(spans[k].ideal, spans[k].condition)]),
  );
  return {
    planDigest: a.planDigest,
    errorProbability: r.errorProbability,
    simultaneousComparisons: comparisons,
    binaryStates: N,
    spans,
    compressionBounds,
    idealBestCandidates: candidates(ideal),
    conditionBestCandidates: candidates(condition),
    ideal,
    condition,
    scope: 'conditional-iid-fixed-grid-hoeffding-shot-noise-not-calibration' as const,
  };
}
