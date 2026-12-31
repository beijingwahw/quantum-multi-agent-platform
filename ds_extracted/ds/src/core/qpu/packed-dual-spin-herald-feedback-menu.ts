import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './packed-dual-spin-decoder-feedback-artifact.js';
import {
  verifyPackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactReport,
} from './packed-dual-spin-decoder-feedback-artifact-replay.js';
type Kind = 'prep' | 'gate' | 'idle' | 'measurement';
type Base = Omit<PackedDualSpinDecoderFeedbackArtifactRequest, 'risk'> & {
  readonly risk: Omit<PackedDualSpinDecoderFeedbackArtifactRequest['risk'], 'noise'> & {
    readonly noise: Omit<
      PackedDualSpinDecoderFeedbackArtifactRequest['risk']['noise'],
      'heraldedFaultKinds' | 'heraldedFaultLocationIds'
    >;
  };
};
export interface PackedDualSpinHeraldFeedbackMenuRequest {
  readonly base: Base;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly heraldedKinds: readonly Kind[];
    readonly extraDeclaredHeraldReadyTicks: number;
  }>;
  readonly maximumAggregateDeclaredWork: number;
}
type Admission = NonNullable<
  ReturnType<typeof verifyPackedDualSpinDecoderFeedbackArtifact>['certificate']
>['admission'];
type Proof = {
  id: string;
  feedback: PackedDualSpinDecoderFeedbackArtifactReport;
  replay: ReturnType<typeof verifyPackedDualSpinDecoderFeedbackArtifact>;
};
type Row = {
  id: string;
  classification:
    | 'feedback-proof-withheld'
    | 'declared-risk-cap-not-certified'
    | 'declared-feedback-deadline-missed'
    | 'verified-declared-risk-and-feedback-caps';
  admission: Admission | null;
};
/** Evaluate finite ideal herald-by-kind observation maps against the
 * identical original circuit/noise probabilities, portable lookup storage
 * and declared extra herald readiness ticks. Not actual erasure hardware. */
export function selectPackedDualSpinHeraldFeedbackMenu(
  input: PackedDualSpinHeraldFeedbackMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-dual-spin-ideal-herald-observation-risk-feedback-codesign-menu' as const,
    n = r.candidates.length,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 16) ||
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
    throw new RangeError('Invalid original ideal-herald feedback comparison model');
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
    throw new RangeError('Invalid original herald candidate work cap');
  const aggregate = n * 3 * budgets.reduce((s, v) => s + v, 0);
  if (aggregate > r.maximumAggregateDeclaredWork)
    throw new RangeError('Original aggregate declared herald menu work exceeded');
  const a = boundedComplexRational(r.base.risk.noise.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    proofs: Proof[] = [],
    rows: Row[] = [];
  let best: Row | null = null;
  for (const candidate of r.candidates) {
    const delay =
      r.base.declaredTerminalDetectorReadyDelayTicks + candidate.extraDeclaredHeraldReadyTicks;
    if (!safe(delay, 0))
      throw new RangeError('Original candidate herald readiness exceeds safe integer tick');
    const model: PackedDualSpinDecoderFeedbackArtifactRequest = {
        ...r.base,
        risk: {
          ...r.base.risk,
          noise: { ...r.base.risk.noise, heraldedFaultKinds: [...candidate.heraldedKinds] },
        },
        declaredTerminalDetectorReadyDelayTicks: delay,
      },
      feedback = compilePackedDualSpinDecoderFeedbackArtifact(model),
      replay = verifyPackedDualSpinDecoderFeedbackArtifact(model, feedback);
    proofs.push({ id: candidate.id, feedback, replay });
    const admission = replay.certificate?.admission ?? null,
      classification =
        admission === null
          ? ('feedback-proof-withheld' as const)
          : !admission.riskCapCertified
            ? ('declared-risk-cap-not-certified' as const)
            : !admission.declaredFeedbackDeadlineMet
              ? ('declared-feedback-deadline-missed' as const)
              : ('verified-declared-risk-and-feedback-caps' as const),
      row = { id: candidate.id, classification, admission };
    rows.push(row);
    if (classification === 'verified-declared-risk-and-feedback-caps' && admission) {
      if (
        !best?.admission ||
        cmp(f(admission.risk.upper), f(best.admission.risk.upper)) < 0n ||
        (cmp(f(admission.risk.upper), f(best.admission.risk.upper)) === 0n &&
          (BigInt(admission.lookupTiming.worstCaseLookupCompleteTick) <
            BigInt(best.admission.lookupTiming.worstCaseLookupCompleteTick) ||
            (admission.lookupTiming.worstCaseLookupCompleteTick ===
              best.admission.lookupTiming.worstCaseLookupCompleteTick &&
              admission.lookupTiming.encodedStorageBytes <
                best.admission.lookupTiming.encodedStorageBytes)))
      )
        best = row;
    }
  }
  const selectedId = best?.id ?? null,
    minimumProved = best?.admission
      ? rows.every(
          (row) =>
            row.id === best.id ||
            (row.admission !== null &&
              (!row.admission.declaredFeedbackDeadlineMet ||
                cmp(f(best.admission!.risk.upper), f(row.admission.risk.lower)) <= 0n)),
        )
      : false;
  const certificate = {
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
  };
  return {
    status: 'verified-declared-dual-spin-herald-feedback-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
