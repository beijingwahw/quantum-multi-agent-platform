import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import type { PackedDualSpinDecoderEnvelopeArtifactRequest } from './packed-dual-spin-decoder-envelope-artifact.js';
/** Validate candidate-comparable declared noise and risk caps before
 * filtering resource-ineligible or deformation-withheld alternatives. */
export function validateDeclaredDecoderMenuNoise(
  noise: Omit<
    PackedDualSpinDecoderEnvelopeArtifactRequest['noise'],
    | 'perLocationOverrides'
    | 'perLocationConditionalPauliProbabilities'
    | 'heraldedFaultLocationIds'
    | 'correlatedLocationPairs'
  >,
  cap: PackedDualSpinDecoderEnvelopeArtifactRequest['maximumDeclaredOptimalLogicalFailure'],
) {
  if (
    'perLocationOverrides' in noise ||
    'perLocationConditionalPauliProbabilities' in noise ||
    'heraldedFaultLocationIds' in noise ||
    'correlatedLocationPairs' in noise ||
    !Number.isSafeInteger(noise.maximumDecoderWork) ||
    noise.maximumDecoderWork < 1 ||
    noise.maximumDecoderWork > 100000000 ||
    !Number.isSafeInteger(noise.maximumDetectorCosetEntries) ||
    noise.maximumDetectorCosetEntries < 1 ||
    noise.maximumDetectorCosetEntries > 100000
  )
    throw new RangeError('Invalid candidate-comparable declared decoder noise caps');
  const a = boundedComplexRational(noise.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = a.f(1n),
    zero = a.f(0n),
    kinds = ['prep', 'gate', 'idle', 'measurement'] as const,
    counts = { prep: 3, gate: 15, idle: 3, measurement: 1 } as const;
  const herald = noise.heraldedFaultKinds ?? [];
  if (new Set(herald).size !== herald.length || herald.some((k) => !kinds.some((v) => v === k)))
    throw new RangeError('Original declared menu perfect herald kind identity invalid');
  const threshold = f(cap);
  if (threshold.n < 0n || threshold.n > threshold.d)
    throw new RangeError('Declared logical failure cap outside [0,1]');
  if (
    Object.keys(noise.faultProbabilityByKind).length !== kinds.length ||
    Object.keys(noise.faultProbabilityByKind).some((k) => !kinds.some((v) => v === k))
  )
    throw new RangeError('Original declared noise kind population invalid');
  for (const kind of kinds) {
    const p = f(noise.faultProbabilityByKind[kind]);
    if (p.n < 0n || p.n > p.d)
      throw new RangeError('Original declared occurrence probability invalid');
  }
  const conditional = noise.conditionalPauliProbabilitiesByKind ?? {};
  if (Object.keys(conditional).some((k) => !kinds.some((v) => v === k)))
    throw new RangeError('Original declared conditional noise kind invalid');
  for (const kind of kinds) {
    const list = conditional[kind];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length !== counts[kind])
      throw new RangeError('Original declared conditional Pauli alternative population invalid');
    const weights = list.map(f);
    if (
      weights.some((p) => p.n < 0n || p.n > p.d) ||
      a.sub(
        weights.reduce((s, p) => a.add(s, p), zero),
        one,
      ).n !== 0n
    )
      throw new RangeError('Original declared conditional Pauli probabilities must normalize');
  }
}
