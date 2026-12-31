import { evaluateQaoaTangentQfim, type QaoaIsingGeometryRequest } from './qaoa-tangent-qfim.js';

export interface QaoaMatchedStepRequest {
  readonly geometry: QaoaIsingGeometryRequest;
  /** Rows of a supplied factor L, defining LL^T; not evidence of training. */
  readonly candidateFactor: ReadonlyArray<readonly number[]>;
  readonly stepLength: number;
  readonly ridge: number;
  readonly minEnergyDecrease: number;
  readonly maxTotalWork: number;
}

export function normalizedQaoaMetricFactor(
  factor: QaoaMatchedStepRequest['candidateFactor'],
  m: number,
) {
  if (
    factor.length !== m ||
    factor.some(
      (row) =>
        row.length !== m || !Array.from(row).every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6),
    )
  )
    throw new RangeError('Invalid candidate metric factor');
  const trace = factor.reduce((sum, row) => sum + row.reduce((s, x) => s + x * x, 0), 0);
  if (trace <= 1e-20) throw new RangeError('Candidate metric has zero trace');
  return factor.map((a) =>
    factor.map((b) => (a.reduce((sum, v, k) => sum + v * b[k]!, 0) * m) / trace),
  );
}

/** Cholesky of the symmetric trace-normalized Gram plus a positive ridge. */
export function normalizedQaoaDescentDirection(
  matrix: number[][],
  gradient: number[],
  ridge: number,
) {
  const n = gradient.length;
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let v = matrix[i]![j]! + (i === j ? ridge : 0);
      for (let k = 0; k < j; k++) v -= l[i]![k]! * l[j]![k]!;
      if (i === j) {
        if (!(v > 0)) throw new Error('Positive ridge did not produce a positive pivot');
        l[i]![j] = Math.sqrt(v);
      } else l[i]![j] = v / l[j]![j]!;
    }
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    let v = -gradient[i]!;
    for (let j = 0; j < i; j++) v -= l[i]![j]! * y[j]!;
    y.push(v / l[i]![i]!);
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = y[i]!;
    for (let j = i + 1; j < n; j++) v -= l[j]![i]! * x[j]!;
    x[i] = v / l[i]![i]!;
  }
  const norm = Math.hypot(...x);
  if (!Number.isFinite(norm) || norm <= 0) throw new Error('Unusable geometry direction');
  return x.map((v) => v / norm);
}

/**
 * Compare three fixed-length proposals without adaptive trial selection.
 * Only strictly lower evaluated energy constitutes observed improvement.
 * Counts refer to this bounded classical tangent reference, not QPU queries.
 */
export function compareQaoaMatchedGeometrySteps(r: QaoaMatchedStepRequest) {
  const m = r.geometry.angles.length;
  if (
    !Number.isFinite(r.stepLength) ||
    r.stepLength <= 0 ||
    r.stepLength > 1 ||
    !Number.isFinite(r.ridge) ||
    r.ridge < 1e-6 ||
    r.ridge > 1000 ||
    !Number.isFinite(r.minEnergyDecrease) ||
    r.minEnergyDecrease < 1e-12 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 200_000_000
  )
    throw new RangeError('Invalid matched geometry comparison bounds');
  let work = 0;
  let evaluations = 0;
  function evaluate(angles: readonly number[]) {
    const remaining = r.maxTotalWork - work;
    if (remaining < 1) throw new RangeError('Matched geometry total work exhausted');
    const result = evaluateQaoaTangentQfim({
      ...r.geometry,
      angles,
      maxWork: Math.min(r.geometry.maxWork, remaining),
    });
    work += result.work;
    evaluations++;
    return result;
  }
  const base = evaluate(r.geometry.angles);
  const candidate = normalizedQaoaMetricFactor(r.candidateFactor, m);
  const identity = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (_, j) => Number(i === j)),
  );
  const common = {
    baselineEnergy: base.energy,
    gradient: base.gradient,
    stepLength: r.stepLength,
    scope: 'matched-classical-statevector-trials-not-quantum-advantage' as const,
  };
  if (Math.hypot(...base.gradient) <= 1e-12 || base.normalizedMetric === null)
    return {
      ...common,
      status: 'degenerate-baseline' as const,
      trials: [],
      bestObserved: null,
      evaluations,
      work,
    };
  const methods = [
    ['identity', identity],
    ['exact-qfim', base.normalizedMetric],
    ['supplied-psd', candidate],
  ] as const;
  const trials = methods.map(([method, matrix]) => {
    const unit = normalizedQaoaDescentDirection(matrix, base.gradient, r.ridge);
    const delta = unit.map((v) => r.stepLength * v);
    const angles = r.geometry.angles.map((v, i) => v + delta[i]!);
    const trial = evaluate(angles);
    const decrease = base.energy - trial.energy;
    // A numerical floor scales with the energy being subtracted.
    const floor = Math.max(
      r.minEnergyDecrease,
      32 * Number.EPSILON * Math.max(1, Math.abs(base.energy), Math.abs(trial.energy)),
    );
    return {
      method,
      delta,
      energy: trial.energy,
      decrease,
      accepted: decrease > floor,
      firstOrderChange: delta.reduce((sum, v, i) => sum + v * base.gradient[i]!, 0),
    };
  });
  const best = trials.filter((t) => t.accepted).sort((a, b) => b.decrease - a.decrease)[0];
  return {
    ...common,
    status: 'compared' as const,
    trials,
    bestObserved: best?.method ?? null,
    evaluations,
    work,
  };
}
