import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import type {
  PackedDualSpinHeraldFeedbackMenuRequest,
  selectPackedDualSpinHeraldFeedbackMenu,
} from './packed-dual-spin-herald-feedback-menu.js';
export type PackedDualSpinHeraldFeedbackMenuReport = ReturnType<
  typeof selectPackedDualSpinHeraldFeedbackMenu
>;
export function verifyPackedDualSpinHeraldFeedbackMenu(
  input: PackedDualSpinHeraldFeedbackMenuRequest,
  claimed: PackedDualSpinHeraldFeedbackMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (Object.is(c, null) || Object.is(c, undefined))
    return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.candidates.length,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 16) ||
      c.proofs.length !== n ||
      new Set(r.candidates.map((x) => x.id)).size !== n ||
      r.candidates.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          new Set(x.heraldedKinds).size !== x.heraldedKinds.length ||
          x.heraldedKinds.some((k) => !['prep', 'gate', 'idle', 'measurement'].includes(k)) ||
          !safe(x.extraDeclaredHeraldReadyTicks, 0),
      ) ||
      'heraldedFaultKinds' in r.base.risk.noise ||
      'heraldedFaultLocationIds' in r.base.risk.noise ||
      !safe(r.base.declaredTerminalDetectorReadyDelayTicks, 0) ||
      !safe(r.maximumAggregateDeclaredWork, 1, 10000000000)
    )
      return mismatch('Original ideal herald comparison model invalid');
    const f0 = r.base,
      b = f0.risk.repeated,
      t = b.syndrome.timing,
      budgets = [
        b.maximumFaultWork,
        b.maximumIndependentFaultWork,
        b.maximumAggregateOrderWork,
        b.syndrome.maximumIndependentTimingWork,
        b.syndrome.maximumAbstractObservableWork,
        b.syndrome.maximumIndependentAbstractWork,
        t.maximumSearchWork,
        t.maximumIndependentReadoutWork,
        ...t.readouts.flatMap((x) => [
          x.maximumMatchingWork,
          x.maximumIndependentPlacementWork,
          x.placement.maximumWork,
        ]),
        f0.risk.noise.maximumDecoderWork,
        f0.risk.maximumIndependentDecoderWork,
        f0.lookup.maximumDagWork,
      ];
    if (budgets.some((x) => !safe(x, 1, 100000000)))
      return mismatch('Original herald candidate declared work cap invalid');
    const aggregate = n * 3 * budgets.reduce((s, v) => s + v, 0);
    if (aggregate > r.maximumAggregateDeclaredWork)
      return mismatch('Original aggregate declared herald menu work exceeded');
    type Certificate = NonNullable<PackedDualSpinHeraldFeedbackMenuReport['certificate']>;
    const proofs: Certificate['proofs'] = [],
      rows: Certificate['rows'] = [];
    for (const [i, candidate] of r.candidates.entries()) {
      const q: Certificate['proofs'][number] = c.proofs[i]!,
        delay =
          r.base.declaredTerminalDetectorReadyDelayTicks + candidate.extraDeclaredHeraldReadyTicks;
      if (q.id !== candidate.id || !safe(delay, 0))
        return mismatch('Original herald candidate or readiness identity differs');
      const request = {
          ...r.base,
          risk: {
            ...r.base.risk,
            noise: { ...r.base.risk.noise, heraldedFaultKinds: [...candidate.heraldedKinds] },
          },
          declaredTerminalDetectorReadyDelayTicks: delay,
        },
        replay = verifyPackedDualSpinDecoderFeedbackArtifact(request, q.feedback);
      if (JSON.stringify(replay) !== JSON.stringify(q.replay))
        return mismatch('Original candidate feedback and risk proof differs');
      proofs.push({ id: candidate.id, feedback: q.feedback, replay });
      const admission = replay.certificate?.admission ?? null,
        classification =
          admission === null
            ? ('feedback-proof-withheld' as const)
            : !admission.riskCapCertified
              ? ('declared-risk-cap-not-certified' as const)
              : !admission.declaredFeedbackDeadlineMet
                ? ('declared-feedback-deadline-missed' as const)
                : ('verified-declared-risk-and-feedback-caps' as const);
      rows.push({ id: candidate.id, classification, admission });
    }
    const a = boundedComplexRational(r.base.risk.noise.maxRationalBits),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      eligible = rows.filter(
        (x) => x.classification === 'verified-declared-risk-and-feedback-caps' && x.admission,
      ),
      ordered = [...eligible].sort((x, y) => {
        const a = x.admission!,
          b = y.admission!,
          difference = cmp(f(a.risk.upper), f(b.risk.upper));
        if (difference !== 0n) return difference < 0n ? -1 : 1;
        const endA = BigInt(a.lookupTiming.worstCaseLookupCompleteTick),
          endB = BigInt(b.lookupTiming.worstCaseLookupCompleteTick);
        return endA === endB
          ? a.lookupTiming.encodedStorageBytes - b.lookupTiming.encodedStorageBytes
          : endA < endB
            ? -1
            : 1;
      }),
      best = ordered[0],
      selectedId = best?.id ?? null,
      minimumProved = best?.admission
        ? rows.every(
            (row) =>
              row.id === best.id ||
              (row.admission !== null &&
                (!row.admission.declaredFeedbackDeadlineMet ||
                  cmp(f(best.admission!.risk.upper), f(row.admission.risk.lower)) <= 0n)),
          )
        : false;
    const expected = {
        proofs,
        rows,
        selectedId,
        minimumVerifiedRiskUpperAmongAdmittedCandidatesEstablished: selectedId !== null,
        declaredRiskMinimumAmongAllDeadlineFeasibleCandidatesEstablished: minimumProved,
        aggregateDeclaredWork: aggregate,
        actualPhysicalHeraldEfficiencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-dual-spin-herald-feedback-menu') ||
      !Object.is(
        p.scope,
        'finite-original-dual-spin-ideal-herald-observation-risk-feedback-codesign-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact ideal-herald risk/deadline selection or scope differs');
    return {
      status: 'independently-verified-declared-dual-spin-herald-feedback-menu' as const,
      certificate: {
        artifactDigest: digest,
        rows,
        selectedId,
        declaredRiskMinimumAmongAllDeadlineFeasibleCandidatesEstablished: minimumProved,
        actualPhysicalHeraldEfficiencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
