import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyRbFiniteFrequencyDetuningFilter } from './rb-finite-frequency-detuning-filter-replay.js';
import type {
  RbDeclaredSpectrumCompilationMenuRequest,
  selectRbDeclaredSpectrumCompilationMenu,
} from './rb-declared-spectrum-compilation-menu.js';
export type RbDeclaredSpectrumCompilationMenuReport = ReturnType<
  typeof selectRbDeclaredSpectrumCompilationMenu
>;
export function verifyRbDeclaredSpectrumCompilationMenu(
  input: RbDeclaredSpectrumCompilationMenuRequest,
  claimed: RbDeclaredSpectrumCompilationMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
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
      'frequencyTimesPulseDuration' in r.common ||
      c.rows.length !== r.candidates.length
    )
      return mismatch('Original declared RB spectrum population invalid');
    const totalWeight = r.discreteSpectrum.reduce((s, x) => s + x.weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 0)
      return mismatch('Original declared RB weights invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      pulseCap = f(r.maximumMeanPhysicalPulses),
      staticCap = f(r.maximumScaledStaticFilter);
    if (pulseCap.n < 0n || staticCap.n < 0n) return mismatch('Original declared RB caps invalid');
    const rows = [];
    let min = Infinity;
    for (const [i, candidate] of r.candidates.entries()) {
      const row = c.rows[i]!,
        request = {
          ...r.common,
          compilation: candidate.compilation,
          frequencyTimesPulseDuration: r.discreteSpectrum.map((x) => x.frequencyTimesPulseDuration),
        };
      if (row.id !== candidate.id || JSON.stringify(row.request) !== JSON.stringify(request))
        return mismatch('Original declared spectrum candidate input differs');
      const replay = verifyRbFiniteFrequencyDetuningFilter(request, row.proof);
      if (
        !replay.certificate ||
        Object.is(row.proof.certificate.staticReplay.certificate, null) ||
        Object.is(row.proof.certificate.staticReplay.certificate, undefined) ||
        JSON.stringify(replay) !== JSON.stringify(row.replay)
      )
        return mismatch('Original independently reproduced numerical filter differs');
      const s = row.proof.certificate.staticReplay.certificate,
        pulse = f(s.meanPhysicalPulses),
        staticValue = f(s.asymptoticScaledStaticFilter),
        pulseCapMet = pulse.n * pulseCap.d <= pulseCap.n * pulse.d,
        staticCapMet = staticValue.n * staticCap.d <= staticCap.n * staticValue.d,
        eligible = pulseCapMet && staticCapMet;
      let declaredNumericalSpectrumScore = 0;
      for (const [j, x] of row.proof.certificate.rows.entries())
        declaredNumericalSpectrumScore +=
          (r.discreteSpectrum[j]!.weight / totalWeight) *
          x.normalizedFiniteSequenceFilterPerClifford;
      if (!Number.isFinite(declaredNumericalSpectrumScore))
        return mismatch('Original numerical spectrum score nonfinite');
      if (eligible) min = Math.min(min, declaredNumericalSpectrumScore);
      rows.push({
        id: candidate.id,
        request,
        proof: row.proof,
        replay,
        pulseCapMet,
        staticCapMet,
        eligible,
        declaredNumericalSpectrumScore,
      });
    }
    const comparisonMargin = 2 * r.common.replayAbsoluteTolerance,
      near = rows
        .filter((x) => x.eligible && x.declaredNumericalSpectrumScore - min <= comparisonMargin)
        .sort(
          (a, b) =>
            a.declaredNumericalSpectrumScore - b.declaredNumericalSpectrumScore ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        ),
      expected = {
        rows,
        numericalComparisonMargin: comparisonMargin,
        nearBestCandidateIds: near.map((x) => x.id),
        selectedId: near.length === 1 ? near[0]!.id : null,
        completeFiniteDeclaredMenuScreened: true as const,
        rigorousSpectralOptimalityEstablished: false as const,
        physicalNoiseCalibrationOrHardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'screened-declared-RB-spectrum-compilation-menu') ||
      !Object.is(
        p.scope,
        'finite-declared-spectrum-numerically-screened-Clifford-compilation-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original numerical spectrum menu or scope differs');
    return {
      status: 'independently-reproduced-declared-RB-spectrum-compilation-menu' as const,
      certificate: {
        artifactDigest: digest,
        selectedId: expected.selectedId,
        nearBestCandidateIds: expected.nearBestCandidateIds,
        completeFiniteDeclaredMenuScreened: true as const,
        rigorousSpectralOptimalityEstablished: false as const,
        physicalNoiseCalibrationOrHardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
