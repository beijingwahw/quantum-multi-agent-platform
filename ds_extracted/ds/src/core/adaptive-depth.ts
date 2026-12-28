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

export type AdaptiveDepthTransferMode = 'repeat-last' | 'identity-append';

export interface AdaptiveDepthConfig {
  readonly minLayers?: number;
  readonly maxLayers: number;
  readonly patience?: number;
  readonly improvementTolerance?: number;
  readonly orbitGrowthTolerance?: number;
  readonly maxTwoQubitGates?: number;
  /** Default retains the historical repeat-last warm-start. */
  readonly transferMode?: AdaptiveDepthTransferMode;
  /** Certified upper resource bounds for the proposed evaluation, not heuristic estimates. */
  readonly preflightResources?: (
    layers: number,
    initialAngles: readonly number[] | null,
  ) => AdaptiveDepthResources;
}

export interface AdaptiveDepthStep extends AdaptiveDepthEvaluation {
  readonly layers: number;
  readonly transferredFrom: number | null;
  readonly preflightResources?: AdaptiveDepthResources;
}

export interface AdaptiveDepthResult {
  readonly best: AdaptiveDepthStep;
  readonly trace: readonly AdaptiveDepthStep[];
  readonly stopReason: 'max-layers' | 'converged' | 'resource-budget';
  /** A candidate rejected before invoking the evaluator; never a completed trace step. */
  readonly preflightRejected?: {
    readonly layers: number;
    readonly upperResources: AdaptiveDepthResources;
  };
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

function validateResources(resources: AdaptiveDepthResources): void {
  nonnegativeCount(resources.twoQubitGates, 'twoQubitGates');
  nonnegativeCount(resources.depth, 'depth');
  if (
    resources.estimatedCost !== undefined &&
    (!Number.isFinite(resources.estimatedCost) || resources.estimatedCost < 0)
  ) {
    throw new RangeError('estimatedCost must be finite and nonnegative');
  }
}

function validateTransferMode(mode: unknown): void {
  if (mode !== 'repeat-last' && mode !== 'identity-append') {
    throw new RangeError('Unknown adaptive-depth transferMode');
  }
}

function validateAngles(angles: readonly number[]): void {
  // Array.some skips holes, unlike iteration. A sparse angle vector is not a valid circuit.
  for (const angle of angles) {
    if (!Number.isFinite(angle)) throw new RangeError('Angles must be finite');
  }
}

/** Transfer [γ_1..γ_p, β_1..β_p] to p+1 layers. An identity append preserves the parent unitary. */
export function transferLayerAngles(
  angles: readonly number[],
  layers: number,
  mode: AdaptiveDepthTransferMode = 'repeat-last',
): number[] {
  safeLayerCount(layers, 'layers');
  if (angles.length !== layers * 2)
    throw new RangeError(`expected ${layers * 2} angles, got ${angles.length}`);
  validateTransferMode(mode);
  validateAngles(angles);
  const gammas = angles.slice(0, layers);
  const betas = angles.slice(layers);
  const gammaSeed = mode === 'identity-append' ? 0 : (gammas.at(-1) ?? 0);
  const betaSeed = mode === 'identity-append' ? 0 : (betas.at(-1) ?? 0);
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
  const mode = config.transferMode ?? 'repeat-last';
  validateTransferMode(mode);
  if (config.preflightResources !== undefined && typeof config.preflightResources !== 'function')
    throw new TypeError('preflightResources must be a function');
  const trace: AdaptiveDepthStep[] = [];
  let best: AdaptiveDepthStep | null = null;
  let previous: AdaptiveDepthStep | null = null;
  let stalled = 0;
  let initialAngles: readonly number[] | null = null;
  let stopReason: AdaptiveDepthResult['stopReason'] = 'max-layers';

  let preflightRejected: AdaptiveDepthResult['preflightRejected'];
  for (let layers = minLayers; layers <= config.maxLayers; layers++) {
    // Both callbacks receive independent snapshots of the same proposed seed.
    const seed = () => (initialAngles === null ? null : [...initialAngles]);
    const planned = config.preflightResources?.(layers, seed());
    if (config.preflightResources && !planned) {
      throw new Error('preflightResources returned no upper resource bound');
    }
    const preflight = planned ? { ...planned } : undefined;
    if (preflight) {
      validateResources(preflight);
      if (
        config.maxTwoQubitGates !== undefined &&
        preflight.twoQubitGates > config.maxTwoQubitGates
      ) {
        preflightRejected = { layers, upperResources: preflight };
        stopReason = 'resource-budget';
        break;
      }
    }
    const evaluation = evaluate(layers, seed());
    if (evaluation.angles.length !== layers * 2)
      throw new Error(`evaluation returned invalid angle length at layer ${layers}`);
    if (!Number.isFinite(evaluation.score))
      throw new RangeError('Adaptive-depth score must be finite');
    validateAngles(evaluation.angles);
    nonnegativeCount(evaluation.orbitDimension, 'orbitDimension');
    validateResources(evaluation.resources);
    if (
      preflight &&
      (evaluation.resources.twoQubitGates > preflight.twoQubitGates ||
        evaluation.resources.depth > preflight.depth ||
        (preflight.estimatedCost !== undefined &&
          (evaluation.resources.estimatedCost === undefined ||
            evaluation.resources.estimatedCost > preflight.estimatedCost)))
    ) {
      throw new Error(`evaluation contradicted preflight upper resource bound at layer ${layers}`);
    }
    const step: AdaptiveDepthStep = {
      ...evaluation,
      angles: [...evaluation.angles],
      resources: { ...evaluation.resources },
      layers,
      transferredFrom: layers === minLayers ? null : layers - 1,
      ...(preflight ? { preflightResources: preflight } : {}),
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
    if (layers < config.maxLayers) initialAngles = transferLayerAngles(step.angles, layers, mode);
  }
  if (!best) throw new RangeError('Adaptive-depth produced no budget-feasible evaluation');
  return { best, trace, stopReason, ...(preflightRejected ? { preflightRejected } : {}) };
}
