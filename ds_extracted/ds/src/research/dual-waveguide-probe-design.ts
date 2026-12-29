import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import {
  certifyDualWaveguideCavityScattering,
  type DualWaveguideCavityScatteringRequest,
} from './dual-waveguide-cavity-scattering.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';
type ProbeModel = Omit<DualWaveguideCavityScatteringRequest, 'incidentDetuning' | 'phaseQuarterPi'>;
export interface DualWaveguideProbeDesignRequest {
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly signal: ProbeModel;
    readonly reference: ProbeModel;
  }>;
  readonly settings: ReadonlyArray<{
    readonly id: string;
    readonly phaseQuarterPi: number;
    readonly incidentDetuning: Rational;
  }>;
  readonly readoutMode: 'all-attempts' | 'aux-click-conditioned';
  /** Required positive threshold for conditional detection. */
  readonly minimumAuxDetection?: Rational;
  readonly errorProbability: Rational;
  readonly maxEvaluations?: number;
}
/** Choose one fixed setting, one fixed event, and one fixed threshold across
 * every declared scenario. Pairwise contrast alone is insufficient when
 * signal and reference probabilities overlap across different scenarios. */
export function planDualWaveguideProbeDetection(o: DualWaveguideProbeDesignRequest) {
  const work = o.maxEvaluations ?? 4096,
    n = o.scenarios.length,
    m = o.settings.length;
  if (
    n < 1 ||
    m < 1 ||
    !Number.isSafeInteger(work) ||
    work < 1 ||
    work > 4096 ||
    2 * n * m > work ||
    !['all-attempts', 'aux-click-conditioned'].includes(o.readoutMode)
  )
    throw new RangeError('Invalid bounded dual-waveguide detection bank');
  const A = boundedComplexRational(4096),
    { f, add, sub, mul, scale } = A,
    z = f(0n),
    one = f(1n);
  const parse = (x: Rational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    abs = (a: R) => f(a.n < 0n ? -a.n : a.n, a.d);
  const min = (a: R, b: R) => (cmp(a, b) <= 0n ? a : b);
  const div = (a: R, b: R) => {
    if (b.n <= 0n) throw new RangeError('Positive auxiliary click mass required');
    return f(a.n * b.d, a.d * b.n);
  };
  const conditional = o.readoutMode === 'aux-click-conditioned',
    floor = o.minimumAuxDetection === undefined ? z : parse(o.minimumAuxDetection),
    delta = parse(o.errorProbability);
  if (
    floor.n < 0n ||
    cmp(floor, one) > 0n ||
    (conditional && floor.n <= 0n) ||
    delta.n <= 0n ||
    cmp(delta, one) >= 0n
  )
    throw new RangeError('Invalid detection floor or error probability');
  const unique = (ids: readonly string[]) => {
    if (ids.some((x) => typeof x !== 'string' || !x.trim()) || new Set(ids).size !== ids.length)
      throw new RangeError('Invalid detection bank identity census');
  };
  unique(o.scenarios.map((x) => x.id));
  unique(o.settings.map((x) => x.id));
  const sortedScenarios = [...o.scenarios].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    sortedSettings = [...o.settings].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const settingKeys = sortedSettings.map((s) =>
    JSON.stringify([s.phaseQuarterPi, ser(parse(s.incidentDetuning))]),
  );
  if (new Set(settingKeys).size !== settingKeys.length)
    throw new RangeError('Duplicate physical detection setting');
  const labels = conditional
    ? ['reflection', 'transmission']
    : ['reflection', 'transmission', 'outside-auxiliary-ports'];
  const ledger = sortedSettings.map((s) => {
    let minClick = one;
    const rows = sortedScenarios.map((t) => {
      const response = (model: ProbeModel) => {
        const c = certifyDualWaveguideCavityScattering({
            ...model,
            phaseQuarterPi: s.phaseQuarterPi,
            incidentDetuning: s.incidentDetuning,
          }),
          r = parse(c.reflectionProbability),
          t = parse(c.transmissionProbability),
          outside = parse(c.probabilityOutsideAuxiliaryPorts),
          click = add(r, t);
        minClick = min(minClick, click);
        return { modelDigest: c.modelDigest, r, t, outside, click };
      };
      return { id: t.id, signal: response(t.signal), reference: response(t.reference) };
    });
    const meta = {
      settingId: s.id,
      phaseQuarterPi: s.phaseQuarterPi,
      incidentDetuning: ser(parse(s.incidentDetuning)),
      minimumAuxDetection: ser(minClick),
      responseDigest: createHash('sha256')
        .update(
          JSON.stringify({
            mode: o.readoutMode,
            phase: s.phaseQuarterPi,
            detuning: ser(parse(s.incidentDetuning)),
            rows: rows.map((r) => ({
              id: r.id,
              signal: {
                digest: r.signal.modelDigest,
                reflection: ser(r.signal.r),
                transmission: ser(r.signal.t),
                outside: ser(r.signal.outside),
              },
              reference: {
                digest: r.reference.modelDigest,
                reflection: ser(r.reference.r),
                transmission: ser(r.reference.t),
                outside: ser(r.reference.outside),
              },
            })),
          }),
        )
        .digest('hex'),
    };
    if (cmp(minClick, floor) < 0n)
      return {
        ...meta,
        eligible: false as const,
        rejectionReason: 'auxiliary-detection-floor' as const,
      };
    const probabilities = (r: { r: R; t: R; outside: R; click: R }) =>
      conditional ? [div(r.r, r.click), div(r.t, r.click)] : [r.r, r.t, r.outside];
    const distributions = rows.map((r) => ({
      id: r.id,
      signal: probabilities(r.signal),
      reference: probabilities(r.reference),
    }));
    const pairedTv = distributions.reduce(
      (worst, r) =>
        min(
          worst,
          scale(
            r.signal.reduce((s, p, i) => add(s, abs(sub(p, r.reference[i]!))), z),
            1n,
            2n,
          ),
        ),
      one,
    );
    let best: {
      subset: number;
      gap: R;
      signalLower: R;
      referenceUpper: R;
      signalScenario: string;
      referenceScenario: string;
    } | null = null;
    for (let mask = 1; mask < (1 << labels.length) - 1; mask++) {
      const event = (p: R[]) => p.reduce((s, x, i) => (mask & (1 << i) ? add(s, x) : s), z);
      let slo = one,
        rhi = z,
        si = '',
        ri = '';
      for (const row of distributions) {
        const a = event(row.signal),
          b = event(row.reference);
        if (!si || cmp(a, slo) < 0n) {
          slo = a;
          si = row.id;
        }
        if (!ri || cmp(b, rhi) > 0n) {
          rhi = b;
          ri = row.id;
        }
      }
      const gap = sub(slo, rhi);
      if (best === null || cmp(gap, best.gap) > 0n)
        best = {
          subset: mask,
          gap,
          signalLower: slo,
          referenceUpper: rhi,
          signalScenario: si,
          referenceScenario: ri,
        };
    }
    if (best === null) throw new Error('Empty detector event census');
    return {
      ...meta,
      eligible: true as const,
      event: labels.filter((_, i) => best.subset & (1 << i)),
      worstCrossScenarioGap: ser(best.gap),
      minimumPairedTotalVariation: ser(pairedTv),
      signalProbabilityLower: ser(best.signalLower),
      referenceProbabilityUpper: ser(best.referenceUpper),
      worstSignalScenario: best.signalScenario,
      worstReferenceScenario: best.referenceScenario,
    };
  });
  const eligible = ledger.filter((x) => x.eligible);
  const best = eligible.reduce<(typeof eligible)[number] | null>(
    (a, b) =>
      a === null || cmp(parse(b.worstCrossScenarioGap), parse(a.worstCrossScenarioGap)) > 0n
        ? b
        : a,
    null,
  );
  const admitted = best !== null && parse(best.worstCrossScenarioGap).n > 0n;
  const decision = !admitted
    ? null
    : (() => {
        const gap = parse(best.worstCrossScenarioGap),
          threshold = scale(
            add(parse(best.signalProbabilityLower), parse(best.referenceProbabilityUpper)),
            1n,
            2n,
          );
        // Hoeffding one-sided error <= exp(-N gap²/2). Since e>2, choose
        // integer k with 2^-k <= delta and N >= 2k/gap² exactly.
        let k = 0n;
        while ((1n << k) * delta.n < delta.d) k++;
        const g2 = mul(gap, gap),
          numerator = 2n * k * g2.d,
          denominator = g2.n,
          shots = (numerator + denominator - 1n) / denominator;
        return {
          settingId: best.settingId,
          event: best.event,
          fixedThreshold: ser(threshold),
          signalWhenEmpiricalFrequencyAtLeastThreshold: true as const,
          sufficientIndependentObservations: shots.toString(),
          observationsFitSafeInteger: shots <= BigInt(Number.MAX_SAFE_INTEGER),
          observationUnit: conditional ? 'accepted-auxiliary-click' : 'tracked-input-attempt',
          targetOneSidedErrorUpper: ser(delta),
          attemptedPhotonBudgetCertified: false as const,
        };
      })();
  return {
    readoutMode: o.readoutMode,
    modelEvaluations: 2 * n * m,
    scenarioCount: n,
    candidates: ledger,
    robustFixedDecisionAdmitted: admitted,
    ...(best === null ? {} : { bestCandidate: best }),
    ...(decision === null ? {} : { decision }),
    allAttemptsRequireTrackingEveryInput: !conditional,
    conditionalRequiresAcceptedClickCount: conditional,
    idealModelForecastOnly: true as const,
    experimentalCalibrationVerified: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
