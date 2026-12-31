/**
 * Fixed-shot bias/variance benchmark for a two-node Richardson estimator of a
 * ±1 observable. Population means and ideal reference are known only in the
 * declared synthetic/exact-model fixture. This is not an estimator of hardware
 * MSE from a single experimental sample.
 */

export interface FixedShotMitigationModel {
  readonly reference: 'synthetic' | 'exact-simulation';
  readonly idealMean: number;
  readonly rawMean: number;
  readonly foldedMean: number;
  /** Second noise scale, with the first scale fixed at 1. */
  readonly foldedScale: number;
  readonly totalShots: number;
}

export interface MitigationModelError {
  readonly mean: number;
  readonly squaredBias: number;
  readonly variance: number;
  readonly mse: number;
}

export interface FixedShotMitigationReport {
  readonly reference: FixedShotMitigationModel['reference'];
  readonly totalShots: number;
  readonly raw: MitigationModelError;
  readonly extrapolated: MitigationModelError;
  /** Same extrapolation and allocation but the folded node has lost all signal. */
  readonly noSignalControl: MitigationModelError;
  readonly allocation: { readonly rawShots: number; readonly foldedShots: number };
  readonly weights: { readonly raw: number; readonly folded: number };
  /** True only within this model, never a device or quantum-advantage claim. */
  readonly modelImprovement: boolean;
  readonly reasons: ReadonlyArray<
    'no-raw-mse-improvement' | 'no-negative-control-improvement' | 'unphysical-extrapolation'
  >;
}

function assertReference(value: unknown): void {
  if (value !== 'synthetic' && value !== 'exact-simulation') {
    throw new Error('a known synthetic or exact-simulation reference is required');
  }
}

function assertMean(mean: number): void {
  if (!Number.isFinite(mean) || mean < -1 || mean > 1) {
    throw new Error('population means and ideal reference must be in [-1, 1]');
  }
}

function pauliVariance(mean: number): number {
  const abs = Math.abs(mean);
  return (1 - abs) * (1 + abs);
}

function errorOf(mean: number, ideal: number, variance: number): MitigationModelError {
  const squaredBias = (mean - ideal) ** 2;
  return { mean, squaredBias, variance, mse: squaredBias + variance };
}

/**
 * Minimize a/n + b/(N-n) for integer 1 <= n < N. The first difference
 * is monotone, so binary-search its zero crossing; O(log N), no budget-sized
 * arrays. Ties use the lower raw-shot count. Arithmetic is floating point.
 */
function optimalRawShots(a: number, b: number, total: number): number {
  let lo = 1;
  let hi = total - 1;
  while (lo < hi) {
    const n = lo + Math.floor((hi - lo) / 2);
    const m = total - n;
    const improvement = a / (n * (n + 1));
    const penalty = b / (m * (m - 1));
    if (improvement > penalty) lo = n + 1;
    else hi = n;
  }
  return lo;
}

/**
 * Match raw and extrapolation total shot counts; reuse the extrapolation
 * allocation for a zero-mean, independent folded-node negative control.
 * It matches modeled shots, not physical runtime, calibration or gate cost.
 * It assumes independent Bernoulli ±1 outcomes at each node.
 */
export function evaluateFixedShotMitigation(
  model: FixedShotMitigationModel,
): FixedShotMitigationReport {
  assertReference(model.reference);
  assertMean(model.idealMean);
  assertMean(model.rawMean);
  assertMean(model.foldedMean);
  if (!Number.isFinite(model.foldedScale) || model.foldedScale <= 1) {
    throw new Error('folded scale must be finite and greater than 1');
  }
  if (!Number.isSafeInteger(model.totalShots) || model.totalShots < 2) {
    throw new Error('total shots must be a safe integer of at least 2');
  }

  const foldedWeight = -1 / (model.foldedScale - 1);
  const rawWeight = 1 - foldedWeight;
  const a = rawWeight ** 2 * pauliVariance(model.rawMean);
  const b = foldedWeight ** 2 * pauliVariance(model.foldedMean);
  const rawShots = optimalRawShots(a, b, model.totalShots);
  const foldedShots = model.totalShots - rawShots;

  const raw = errorOf(
    model.rawMean,
    model.idealMean,
    pauliVariance(model.rawMean) / model.totalShots,
  );
  // Difference form preserves identical node means even for nearly equal scales.
  const extrapolated = errorOf(
    model.rawMean + foldedWeight * (model.foldedMean - model.rawMean),
    model.idealMean,
    a / rawShots + b / foldedShots,
  );
  const noSignalControl = errorOf(
    rawWeight * model.rawMean,
    model.idealMean,
    a / rawShots + foldedWeight ** 2 / foldedShots,
  );
  const reasons: Array<FixedShotMitigationReport['reasons'][number]> = [];
  if (!(extrapolated.mse < raw.mse)) reasons.push('no-raw-mse-improvement');
  if (!(extrapolated.mse < noSignalControl.mse)) {
    reasons.push('no-negative-control-improvement');
  }
  if (extrapolated.mean < -1 || extrapolated.mean > 1) {
    reasons.push('unphysical-extrapolation');
  }
  return {
    reference: model.reference,
    totalShots: model.totalShots,
    raw,
    extrapolated,
    noSignalControl,
    allocation: { rawShots, foldedShots },
    weights: { raw: rawWeight, folded: foldedWeight },
    modelImprovement: reasons.length === 0,
    reasons,
  };
}
