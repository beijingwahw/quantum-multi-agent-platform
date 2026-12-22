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

function finitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0)
    throw new RangeError(`${label} must be positive and finite`);
}

/** Transfer [γ_1..γ_p, β_1..β_p] angles to p+1 layers without reinitialising. */
export function transferLayerAngles(angles: readonly number[], layers: number): number[] {
  finitePositive(layers, 'layers');
  if (angles.length !== layers * 2)
    throw new RangeError(`expected ${layers * 2} angles, got ${angles.length}`);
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
  if (!Number.isInteger(minLayers) || minLayers < 1) throw new RangeError('minLayers must be >= 1');
  if (!Number.isInteger(config.maxLayers) || config.maxLayers < minLayers)
    throw new RangeError('maxLayers must be >= minLayers');
  const patience = config.patience ?? 2;
  const tolerance = config.improvementTolerance ?? 1e-8;
  const orbitTolerance = config.orbitGrowthTolerance ?? 0;
  if (!Number.isInteger(patience) || patience < 1) throw new RangeError('patience must be >= 1');
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new RangeError('improvementTolerance must be >= 0');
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
    const step: AdaptiveDepthStep = {
      ...evaluation,
      layers,
      transferredFrom: layers === minLayers ? null : layers - 1,
    };
    trace.push(step);
    if (!best || step.score > best.score) best = step;
    const improvement = previous ? step.score - previous.score : Infinity;
    const orbitGrowth = previous ? step.orbitDimension - previous.orbitDimension : Infinity;
    stalled =
      previous && improvement <= tolerance && orbitGrowth <= orbitTolerance ? stalled + 1 : 0;
    if (
      config.maxTwoQubitGates !== undefined &&
      step.resources.twoQubitGates > config.maxTwoQubitGates
    ) {
      stopReason = 'resource-budget';
      break;
    }
    if (stalled >= patience) {
      stopReason = 'converged';
      break;
    }
    previous = step;
    initialAngles = transferLayerAngles(step.angles, layers);
  }
  if (!best) throw new Error('adaptive-depth produced no evaluation');
  return { best, trace, stopReason };
}
