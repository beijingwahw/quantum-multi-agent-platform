/**
 * Dynamic-depth QAOA controller.
 *
 * Depth is grown only when the previous circuit produced measurable progress.
 * Angles are transferred layer-wise, while orbit growth and hardware/resource
 * cost are part of the stopping rule.  This keeps "deeper is better" from
 * silently becoming "deeper is more expensive".
 */

export interface AdaptiveDepthResources {
  readonly twoQubitGates: number;
  readonly depth: number;
  readonly estimatedCost?: number;
}

export interface AdaptiveDepthEvaluation {
  /** Higher is better (e.g. welfare, approximation ratio, or success rate). */
  readonly score: number;
  readonly angles: readonly number[];
  readonly orbitDimension: number;
  readonly resources: AdaptiveDepthResources;
}

export interface AdaptiveDepthConfig {
  readonly minLayers?: number;
  readonly maxLayers: number;
  readonly patience?: number;
  readonly improvementTolerance?: number;
  readonly orbitGrowthTolerance?: number;
  readonly maxTwoQubitGates?: number;
}

export interface AdaptiveDepthStep extends AdaptiveDepthEvaluation {
  readonly layers: number;
  readonly transferredFrom: number | null;
}

export interface AdaptiveDepthResult {
  readonly best: AdaptiveDepthStep;
  readonly trace: readonly AdaptiveDepthStep[];
  readonly stopReason: 'max-layers' | 'converged' | 'resource-budget';
}

function safeLayerCount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0 || !Number.isSafeInteger(value * 2)) {
    throw new RangeError(`${label} must be a positive safe layer count`);
  }
}

function nonnegativeCount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a safe nonnegative integer`);
  }
}

/** Transfer [γ_1..γ_p, β_1..β_p] angles to p+1 layers without reinitialising. */
export function transferLayerAngles(angles: readonly number[], layers: number): number[] {
  safeLayerCount(layers, 'layers');
  if (angles.length !== layers * 2)
    throw new RangeError(`expected ${layers * 2} angles, got ${angles.length}`);
  if (angles.some((angle) => !Number.isFinite(angle)))
    throw new RangeError('Angles must be finite');
  const gammas = angles.slice(0, layers);
  const betas = angles.slice(layers);
  const gammaSeed = gammas.at(-1) ?? 0;
  const betaSeed = betas.at(-1) ?? 0;
  return [...gammas, gammaSeed, ...betas, betaSeed];
}

/** Run convergence-driven depth growth with explicit resource accounting. */
export function runAdaptiveDepth(
  config: AdaptiveDepthConfig,
  evaluate: (layers: number, initialAngles: readonly number[] | null) => AdaptiveDepthEvaluation,
): AdaptiveDepthResult {
  const minLayers = config.minLayers ?? 1;
  safeLayerCount(minLayers, 'minLayers');
  safeLayerCount(config.maxLayers, 'maxLayers');
  if (config.maxLayers < minLayers) throw new RangeError('maxLayers must be >= minLayers');
  const patience = config.patience ?? 2;
  const tolerance = config.improvementTolerance ?? 1e-8;
  const orbitTolerance = config.orbitGrowthTolerance ?? 0;
  if (!Number.isSafeInteger(patience) || patience < 1)
    throw new RangeError('patience must be >= 1');
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new RangeError('improvementTolerance must be >= 0');
  nonnegativeCount(orbitTolerance, 'orbitGrowthTolerance');
  if (config.maxTwoQubitGates !== undefined)
    nonnegativeCount(config.maxTwoQubitGates, 'maxTwoQubitGates');
  const trace: AdaptiveDepthStep[] = [];
  let best: AdaptiveDepthStep | null = null;
  let previous: AdaptiveDepthStep | null = null;
  let stalled = 0;
  let initialAngles: readonly number[] | null = null;
  let stopReason: AdaptiveDepthResult['stopReason'] = 'max-layers';

  for (let layers = minLayers; layers <= config.maxLayers; layers++) {
    const evaluation = evaluate(layers, initialAngles);
    if (evaluation.angles.length !== layers * 2)
      throw new Error(`evaluation returned invalid angle length at layer ${layers}`);
    if (
      !Number.isFinite(evaluation.score) ||
      evaluation.angles.some((angle) => !Number.isFinite(angle))
    ) {
      throw new RangeError('Adaptive-depth score and angles must be finite');
    }
    nonnegativeCount(evaluation.orbitDimension, 'orbitDimension');
    nonnegativeCount(evaluation.resources.twoQubitGates, 'twoQubitGates');
    nonnegativeCount(evaluation.resources.depth, 'depth');
    if (
      evaluation.resources.estimatedCost !== undefined &&
      (!Number.isFinite(evaluation.resources.estimatedCost) ||
        evaluation.resources.estimatedCost < 0)
    ) {
      throw new RangeError('estimatedCost must be finite and nonnegative');
    }
    const step: AdaptiveDepthStep = {
      ...evaluation,
      angles: [...evaluation.angles],
      resources: { ...evaluation.resources },
      layers,
      transferredFrom: layers === minLayers ? null : layers - 1,
    };
    trace.push(step);
    if (
      config.maxTwoQubitGates !== undefined &&
      step.resources.twoQubitGates > config.maxTwoQubitGates
    ) {
      stopReason = 'resource-budget';
      break;
    }

    if (!best || step.score > best.score) best = step;
    const improvement = previous ? step.score - previous.score : Infinity;
    const orbitGrowth = previous ? step.orbitDimension - previous.orbitDimension : Infinity;
    stalled =
      previous && improvement <= tolerance && orbitGrowth <= orbitTolerance ? stalled + 1 : 0;
    if (stalled >= patience) {
      stopReason = 'converged';
      break;
    }
    previous = step;
    initialAngles = transferLayerAngles(step.angles, layers);
  }
  if (!best) throw new RangeError('Adaptive-depth produced no budget-feasible evaluation');
  return { best, trace, stopReason };
}
