/** Decide whether a quantum refinement is justified by measurable imbalance. */
export interface RefinementGateConfig {
  readonly minVariance: number;
  readonly maxQuantumVariables: number;
  readonly fallback: 'classical' | 'reject';
}
export interface RefinementGateInput {
  readonly loads: readonly number[];
  readonly quantumVariables: number;
  readonly quantumAvailable: boolean;
}
export interface RefinementGateDecision {
  readonly refine: boolean;
  readonly variance: number;
  readonly reason: 'imbalanced' | 'balanced' | 'too-large' | 'unavailable';
}
export function decideHybridRefinement(
  input: RefinementGateInput,
  config: RefinementGateConfig,
): RefinementGateDecision {
  if (!input.loads.length || input.loads.some((x) => !Number.isFinite(x) || x < 0))
    throw new RangeError('Invalid loads');
  if (
    !Number.isSafeInteger(input.quantumVariables) ||
    input.quantumVariables < 0 ||
    config.minVariance < 0 ||
    !Number.isSafeInteger(config.maxQuantumVariables) ||
    config.maxQuantumVariables < 0
  )
    throw new RangeError('Invalid gate configuration');
  const mean = input.loads.reduce((a, b) => a + b, 0) / input.loads.length;
  const variance = input.loads.reduce((a, x) => a + (x - mean) ** 2, 0) / input.loads.length;
  if (input.quantumVariables > config.maxQuantumVariables)
    return { refine: false, variance, reason: 'too-large' };
  if (!input.quantumAvailable) return { refine: false, variance, reason: 'unavailable' };
  if (variance < config.minVariance) return { refine: false, variance, reason: 'balanced' };
  return { refine: true, variance, reason: 'imbalanced' };
}
