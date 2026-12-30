import { evaluateQaoaTangentQfim, type QaoaIsingGeometryRequest } from './qaoa-tangent-qfim.js';
import {
  normalizedQaoaMetricFactor,
  normalizedQaoaDescentDirection,
} from './qaoa-matched-geometry-step.js';
export interface QaoaGeometryRefinementRequest {
  readonly geometry: QaoaIsingGeometryRequest;
  readonly candidateFactor: ReadonlyArray<readonly number[]>;
  readonly maximumStepLength: number;
  readonly minimumStepLength: number;
  readonly ridge: number;
  readonly minimumDecrease: number;
  readonly maxEvaluationsPerArm: number;
  readonly maxAcceptedIterations: number;
  readonly maxTotalWork: number;
}
const int = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
/** Multi-step matched classical geometry comparison (arXiv:2612.45824v1).
 * Each arm has an identical evaluation cap after one shared baseline.
 * Backtracking trials count even if rejected. The exact tangent work
 * depends only on dimensions, not parameters; no hidden training or QPU
 * query claim. All accepted transitions strictly improve evaluated energy.
 */
export function refineQaoaGeometryWithinBudget(r: QaoaGeometryRefinementRequest) {
  if (
    !Number.isFinite(r.maximumStepLength) ||
    r.maximumStepLength <= 0 ||
    r.maximumStepLength > 1 ||
    !Number.isFinite(r.minimumStepLength) ||
    r.minimumStepLength < 1e-9 ||
    r.minimumStepLength > r.maximumStepLength ||
    !Number.isFinite(r.ridge) ||
    r.ridge < 1e-6 ||
    r.ridge > 1000 ||
    !Number.isFinite(r.minimumDecrease) ||
    r.minimumDecrease < 1e-12 ||
    !int(r.maxEvaluationsPerArm, 1, 256) ||
    !int(r.maxAcceptedIterations, 1, 128) ||
    !int(r.maxTotalWork, 1, 200_000_000)
  )
    throw new RangeError('Invalid budgeted QAOA geometry refinement');
  const m = r.geometry.angles.length,
    baseline = evaluateQaoaTangentQfim({
      ...r.geometry,
      maxWork: Math.min(r.geometry.maxWork, r.maxTotalWork),
    });
  const candidate = normalizedQaoaMetricFactor(r.candidateFactor, m),
    identity = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, j) => Number(i === j)),
    );
  const cap = Math.min(
    r.maxEvaluationsPerArm,
    Math.floor((r.maxTotalWork - baseline.work) / (3 * baseline.work)),
  );
  type Method = 'identity' | 'exact-qfim' | 'supplied-psd';
  let totalWork = baseline.work;
  function run(method: Method) {
    let angles = [...r.geometry.angles],
      current = baseline,
      evaluations = 0,
      accepted = 0,
      reason:
        | 'evaluation-budget'
        | 'converged-gradient'
        | 'degenerate-metric'
        | 'no-improving-step'
        | 'iteration-cap' = 'evaluation-budget';
    const trials: Array<{
      iteration: number;
      stepLength: number;
      energy: number;
      decrease: number;
      accepted: boolean;
      firstOrderChange: number;
    }> = [];
    while (evaluations < cap && accepted < r.maxAcceptedIterations) {
      if (Math.hypot(...current.gradient) <= 1e-12) {
        reason = 'converged-gradient';
        break;
      }
      const metric =
        method === 'identity'
          ? identity
          : method === 'supplied-psd'
            ? candidate
            : current.normalizedMetric;
      if (metric === null) {
        reason = 'degenerate-metric';
        break;
      }
      const unit = normalizedQaoaDescentDirection(metric, current.gradient, r.ridge);
      let improved = false,
        step = r.maximumStepLength;
      for (; step >= r.minimumStepLength && evaluations < cap; step *= 0.5) {
        const proposal = angles.map((v, i) => Math.max(-1e6, Math.min(1e6, v + unit[i]! * step))),
          delta = proposal.map((v, i) => v - angles[i]!);
        const trial = evaluateQaoaTangentQfim({
          ...r.geometry,
          angles: proposal,
          maxWork: baseline.work,
        });
        if (trial.work !== baseline.work)
          throw new Error('QAOA geometry evaluation work changed across matched arms');
        totalWork += trial.work;
        evaluations++;
        const decrease = current.energy - trial.energy,
          numeric = Math.max(
            r.minimumDecrease,
            32 * Number.EPSILON * Math.max(1, Math.abs(current.energy), Math.abs(trial.energy)),
          );
        const accept = decrease > numeric;
        trials.push({
          iteration: accepted,
          stepLength: step,
          energy: trial.energy,
          decrease,
          accepted: accept,
          firstOrderChange: delta.reduce((sum, v, i) => sum + v * current.gradient[i]!, 0),
        });
        if (accept) {
          angles = proposal;
          current = trial;
          accepted++;
          improved = true;
          break;
        }
      }
      if (!improved) {
        reason = evaluations >= cap ? 'evaluation-budget' : 'no-improving-step';
        break;
      }
    }
    if (accepted >= r.maxAcceptedIterations) reason = 'iteration-cap';
    return {
      method,
      finalAngles: angles,
      finalEnergy: current.energy,
      improvement: baseline.energy - current.energy,
      acceptedIterations: accepted,
      evaluations,
      work: evaluations * baseline.work,
      trials,
      stopReason: reason,
    };
  }
  const arms = (['identity', 'exact-qfim', 'supplied-psd'] as const).map(run);
  if (totalWork > r.maxTotalWork || arms.some((a) => a.finalEnergy > baseline.energy))
    throw new Error('Budgeted QAOA refinement invariant');
  return {
    baselineEnergy: baseline.energy,
    baselineWork: baseline.work,
    equalEvaluationCapPerArm: cap,
    totalWork,
    arms,
    scope: 'matched-budget-classical-statevector-refinement-not-quantum-advantage' as const,
  };
}
