import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  evaluateExactHybridTraceSpeedMetrology,
  type ExactHybridTraceSpeedMetrologyRequest,
} from './exact-hybrid-trace-speed-metrology.js';
import { verifyExactHybridTraceSpeedMetrology } from './exact-hybrid-trace-speed-metrology-replay.js';
export interface ExactHybridMetrologyReadoutPlanRequest {
  readonly probe: ExactHybridTraceSpeedMetrologyRequest;
  readonly localShotTicks: number;
  readonly jointShotTicks: number;
  readonly jointShotBellPairs: number;
  readonly maximumLocalShots: number;
  readonly maximumJointShots: number;
  readonly maximumTotalTicks: number;
  readonly maximumBellPairs: number;
  readonly maximumJointCandidates: number;
}
const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
/** Declared independent repetitions at a known, locally aligned operating
 * phase. Exact CFI is additive. Optimize Fisher information under hard
 * time/shot/Bell budgets; this is not an achieved estimator variance. */
export function optimizeExactHybridMetrologyReadoutPlan(
  input: ExactHybridMetrologyReadoutPlanRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-independent-aligned-hybrid-metrology-readout-Fisher-resource-menu' as const;
  if (
    !valid(r.localShotTicks, 1, 1000000000) ||
    !valid(r.jointShotTicks, 1, 1000000000) ||
    !valid(r.jointShotBellPairs, 0, 1000000000) ||
    !valid(r.maximumLocalShots, 0, 1000000) ||
    !valid(r.maximumJointShots, 0, 1000000) ||
    !valid(r.maximumTotalTicks, 0, 1000000000) ||
    !valid(r.maximumBellPairs, 0, 1000000000) ||
    !valid(r.maximumJointCandidates, 1, 1000000)
  )
    throw new RangeError('Invalid resource menu bounds');
  const probe = evaluateExactHybridTraceSpeedMetrology(r.probe),
    probeReplay = verifyExactHybridTraceSpeedMetrology(r.probe, probe);
  if (!probeReplay.certificate)
    return { status: 'hybrid-metrology-probe-proof-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.probe.maximumRationalBits),
    parse = (x: { numerator: string; denominator: string }) =>
      a.f(BigInt(x.numerator), BigInt(x.denominator)),
    L = parse(probe.certificate.singleCopySeparableAndUnassistedLoccCfiCeiling),
    J = parse(probe.certificate.attainableJointBellCfi),
    cap = Math.min(
      r.maximumJointShots,
      Math.floor(r.maximumTotalTicks / r.jointShotTicks),
      r.jointShotBellPairs === 0
        ? r.maximumJointShots
        : Math.floor(r.maximumBellPairs / r.jointShotBellPairs),
    );
  if (cap + 1 > r.maximumJointCandidates)
    return { status: 'hybrid-metrology-readout-work-withheld' as const, scope, certificate: null };
  const rows = Array.from({ length: cap + 1 }, (_, jointShots) => {
    const localShots =
        L.n === 0n
          ? 0
          : Math.min(
              r.maximumLocalShots,
              Math.floor((r.maximumTotalTicks - jointShots * r.jointShotTicks) / r.localShotTicks),
            ),
      ticks = localShots * r.localShotTicks + jointShots * r.jointShotTicks,
      bellPairs = jointShots * r.jointShotBellPairs;
    return {
      localShots,
      jointShots,
      ticks,
      bellPairs,
      totalFisher: serializeSignedRational(
        a.add(a.scale(L, BigInt(localShots)), a.scale(J, BigInt(jointShots))),
      ),
    };
  });
  const better = (x: (typeof rows)[number], y: (typeof rows)[number]) => {
    const a = parse(x.totalFisher),
      b = parse(y.totalFisher),
      d = a.n * b.d - b.n * a.d;
    return (
      d > 0n ||
      (d === 0n &&
        (x.ticks < y.ticks ||
          (x.ticks === y.ticks &&
            (x.bellPairs < y.bellPairs ||
              (x.bellPairs === y.bellPairs && x.jointShots < y.jointShots)))))
    );
  };
  const selected = rows.reduce((x, y) => (better(y, x) ? y : x));
  const payload = {
    probe,
    probeReplay,
    rows,
    selected,
    objective: 'maximum-declared-Fisher-then-minimum-ticks-Bell-pairs-joint-shots' as const,
    knownPhaseIndependentShotAssumption: true as const,
    estimatorVarianceOrHardwareAdvantageEstablished: false as const,
  };
  return {
    status: 'certified-exact-hybrid-metrology-readout-plan' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
