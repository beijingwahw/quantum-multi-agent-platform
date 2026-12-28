import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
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
  /** Nearest finite binary64 display value; threshold decisions use the exact moments. */
  readonly variance: number;
  readonly exactVariance: {
    readonly numerator: string;
    readonly denominator: string;
    readonly exponent2: -2148;
  };
  readonly reason: 'imbalanced' | 'balanced' | 'too-large' | 'unavailable' | 'no-variables';
  readonly action: 'quantum' | 'classical' | 'reject';
}
const isArray = (value: unknown): boolean => Array.isArray(value);
/** Population variance in exact binary64 units avoids mean overflow and
 * catastrophic cancellation. A rounded-to-zero display value cannot silently
 * change the variance threshold decision. */
export function decideHybridRefinement(
  input: RefinementGateInput,
  config: RefinementGateConfig,
): RefinementGateDecision {
  if (
    !isArray(input.loads) ||
    input.loads.length < 1 ||
    input.loads.length > 100000 ||
    Array.from(input.loads).some((x) => !Number.isFinite(x) || x < 0)
  )
    throw new RangeError('Invalid loads');
  const availability: unknown = input.quantumAvailable,
    fallback: unknown = config.fallback;
  if (
    !Number.isSafeInteger(input.quantumVariables) ||
    input.quantumVariables < 0 ||
    typeof availability !== 'boolean' ||
    !Number.isFinite(config.minVariance) ||
    config.minVariance < 0 ||
    !Number.isSafeInteger(config.maxQuantumVariables) ||
    config.maxQuantumVariables < 0 ||
    (fallback !== 'classical' && fallback !== 'reject')
  )
    throw new RangeError('Invalid gate configuration');
  const n = BigInt(input.loads.length);
  let sum = 0n,
    squares = 0n;
  // Subtract an exact anchor: this is algebraically identical, but suppresses
  // huge intermediate squares when the population is nearly constant.
  const anchor = exactBinary64Units(input.loads[0]!);
  for (const load of input.loads) {
    const x = exactBinary64Units(load) - anchor;
    sum += x;
    squares += x * x;
  }
  const numerator = n * squares - sum * sum,
    denominator = n * n;
  if (numerator < 0n) throw new Error('Exact population variance invariant failed');
  const scaledDenominator = denominator << 1074n;
  if (numerator > exactBinary64Units(Number.MAX_VALUE) * scaledDenominator)
    throw new RangeError('Load variance exceeds finite binary64 reporting range');
  const variance = roundExactBinary64Units(numerator, scaledDenominator);
  if (variance === null)
    throw new RangeError('Load variance exceeds finite binary64 reporting range');
  const exactVariance = {
    numerator: numerator.toString(),
    denominator: denominator.toString(),
    exponent2: -2148 as const,
  };
  const result = (reason: RefinementGateDecision['reason']): RefinementGateDecision => ({
    refine: reason === 'imbalanced',
    variance,
    exactVariance,
    reason,
    action: reason === 'imbalanced' ? 'quantum' : config.fallback,
  });
  if (input.quantumVariables === 0) return result('no-variables');
  if (input.quantumVariables > config.maxQuantumVariables) return result('too-large');
  if (!input.quantumAvailable) return result('unavailable');
  if (numerator === 0n || numerator < exactBinary64Units(config.minVariance) * scaledDenominator)
    return result('balanced');
  return result('imbalanced');
}
