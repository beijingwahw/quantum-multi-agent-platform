import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  evaluateRbFiniteFrequencyDetuningFilter,
  type RbFiniteFrequencyDetuningFilterRequest,
} from './rb-finite-frequency-detuning-filter.js';
import { verifyRbFiniteFrequencyDetuningFilter } from './rb-finite-frequency-detuning-filter-replay.js';
export interface RbDeclaredSpectrumCompilationMenuRequest {
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly compilation: RbFiniteFrequencyDetuningFilterRequest['compilation'];
  }>;
  readonly common: Omit<
    RbFiniteFrequencyDetuningFilterRequest,
    'compilation' | 'frequencyTimesPulseDuration'
  >;
  readonly discreteSpectrum: ReadonlyArray<{
    readonly frequencyTimesPulseDuration: number;
    readonly weight: number;
  }>;
  readonly maximumMeanPhysicalPulses: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maximumScaledStaticFilter: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxRationalBits: number;
}
/** Compare full original Clifford compilations in one declared discrete
 * spectral model. Exact static/pulse caps and numerical independent
 * cross-checks are separate. Near-score candidates are left undecided;
 * the tolerance is not a rigorous physical performance interval. */
export function selectRbDeclaredSpectrumCompilationMenu(
  input: RbDeclaredSpectrumCompilationMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-spectrum-numerically-screened-Clifford-compilation-menu' as const;
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 16 ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    r.discreteSpectrum.length < 1 ||
    r.discreteSpectrum.length > 1024 ||
    r.discreteSpectrum.some(
      (x) =>
        !Number.isFinite(x.frequencyTimesPulseDuration) ||
        x.frequencyTimesPulseDuration < 0 ||
        x.frequencyTimesPulseDuration > 100 ||
        !Number.isFinite(x.weight) ||
        x.weight < 0,
    ) ||
    new Set(r.discreteSpectrum.map((x) => x.frequencyTimesPulseDuration)).size !==
      r.discreteSpectrum.length ||
    'compilation' in r.common ||
    'frequencyTimesPulseDuration' in r.common
  )
    throw new RangeError('Invalid original declared RB spectral menu population or override');
  const totalWeight = r.discreteSpectrum.reduce((s, x) => s + x.weight, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0)
    throw new RangeError('Original declared spectrum must have positive finite total weight');
  const a = boundedComplexRational(r.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    pulseCap = f(r.maximumMeanPhysicalPulses),
    staticCap = f(r.maximumScaledStaticFilter);
  if (pulseCap.n < 0n || staticCap.n < 0n)
    throw new RangeError('Original declared RB static or pulse cap invalid');
  const rows = [];
  for (const candidate of r.candidates) {
    const request = {
        ...r.common,
        compilation: candidate.compilation,
        frequencyTimesPulseDuration: r.discreteSpectrum.map((x) => x.frequencyTimesPulseDuration),
      },
      proof = evaluateRbFiniteFrequencyDetuningFilter(request),
      replay = verifyRbFiniteFrequencyDetuningFilter(request, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'RB-spectrum-menu-source-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const s = proof.certificate.staticReplay.certificate,
      pulseCapMet = a.sub(f(s.meanPhysicalPulses), pulseCap).n <= 0n,
      staticCapMet = a.sub(f(s.asymptoticScaledStaticFilter), staticCap).n <= 0n,
      declaredNumericalSpectrumScore = proof.certificate.rows.reduce(
        (sum, x, i) =>
          sum +
          (r.discreteSpectrum[i]!.weight / totalWeight) *
            x.normalizedFiniteSequenceFilterPerClifford,
        0,
      );
    if (!Number.isFinite(declaredNumericalSpectrumScore))
      throw new Error('Nonfinite declared RB spectral score');
    rows.push({
      id: candidate.id,
      request,
      proof,
      replay,
      pulseCapMet,
      staticCapMet,
      eligible: pulseCapMet && staticCapMet,
      declaredNumericalSpectrumScore,
    });
  }
  const ranked = rows
      .filter((x) => x.eligible)
      .sort(
        (a, b) =>
          a.declaredNumericalSpectrumScore - b.declaredNumericalSpectrumScore ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      ),
    best = ranked[0],
    comparisonMargin = 2 * r.common.replayAbsoluteTolerance,
    close = best
      ? ranked.filter(
          (x) =>
            x.declaredNumericalSpectrumScore - best.declaredNumericalSpectrumScore <=
            comparisonMargin,
        )
      : [],
    certificate = {
      rows,
      numericalComparisonMargin: comparisonMargin,
      nearBestCandidateIds: close.map((x) => x.id),
      selectedId: close.length === 1 ? close[0]!.id : null,
      completeFiniteDeclaredMenuScreened: true as const,
      rigorousSpectralOptimalityEstablished: false as const,
      physicalNoiseCalibrationOrHardwareExecuted: false as const,
    };
  return {
    status: 'screened-declared-RB-spectrum-compilation-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
