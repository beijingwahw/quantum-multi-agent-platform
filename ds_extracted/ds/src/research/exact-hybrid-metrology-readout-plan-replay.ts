import { createHash } from 'node:crypto';
import { verifyExactHybridTraceSpeedMetrology } from './exact-hybrid-trace-speed-metrology-replay.js';
import type {
  ExactHybridMetrologyReadoutPlanRequest,
  optimizeExactHybridMetrologyReadoutPlan,
} from './exact-hybrid-metrology-readout-plan.js';
type Result = ReturnType<typeof optimizeExactHybridMetrologyReadoutPlan>;
export function verifyExactHybridMetrologyReadoutPlan(
  r: ExactHybridMetrologyReadoutPlanRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
    if (
      !Object.is(p.status, 'certified-exact-hybrid-metrology-readout-plan') ||
      !Object.is(
        p.scope,
        'finite-declared-independent-aligned-hybrid-metrology-readout-Fisher-resource-menu',
      ) ||
      !Object.is(
        c.objective,
        'maximum-declared-Fisher-then-minimum-ticks-Bell-pairs-joint-shots',
      ) ||
      !Object.is(c.knownPhaseIndependentShotAssumption, true) ||
      !Object.is(c.estimatorVarianceOrHardwareAdvantageEstablished, false) ||
      !valid(r.localShotTicks, 1, 1000000000) ||
      !valid(r.jointShotTicks, 1, 1000000000) ||
      !valid(r.jointShotBellPairs, 0, 1000000000) ||
      !valid(r.maximumLocalShots, 0, 1000000) ||
      !valid(r.maximumJointShots, 0, 1000000) ||
      !valid(r.maximumTotalTicks, 0, 1000000000) ||
      !valid(r.maximumBellPairs, 0, 1000000000) ||
      !valid(r.maximumJointCandidates, 1, 1000000)
    )
      return fail('scope or bounds');
    const v = verifyExactHybridTraceSpeedMetrology(r.probe, c.probe);
    if (!v.certificate || JSON.stringify(v) !== JSON.stringify(c.probeReplay))
      return fail('probe proof');
    const L = c.probe.certificate.singleCopySeparableAndUnassistedLoccCfiCeiling,
      J = c.probe.certificate.attainableJointBellCfi,
      ln = BigInt(L.numerator),
      ld = BigInt(L.denominator),
      jn = BigInt(J.numerator),
      jd = BigInt(J.denominator);
    const feasible = (x: number, y: number) =>
      x >= 0 &&
      y >= 0 &&
      x <= r.maximumLocalShots &&
      y <= r.maximumJointShots &&
      x * r.localShotTicks + y * r.jointShotTicks <= r.maximumTotalTicks &&
      y * r.jointShotBellPairs <= r.maximumBellPairs;
    let best = -1,
      bestN = -1n;
    for (let j = 0; j < c.rows.length; j++) {
      const x = c.rows[j]!;
      if (
        x.jointShots !== j ||
        !feasible(x.localShots, j) ||
        !valid(x.localShots, 0, r.maximumLocalShots) ||
        (ln === 0n ? x.localShots !== 0 : feasible(x.localShots + 1, j)) ||
        x.ticks !== x.localShots * r.localShotTicks + j * r.jointShotTicks ||
        x.bellPairs !== j * r.jointShotBellPairs
      )
        return fail('wrong feasible resource row');
      const value = BigInt(x.localShots) * ln * jd + BigInt(j) * jn * ld;
      if (
        BigInt(x.totalFisher.numerator) * ld * jd !== BigInt(x.totalFisher.denominator) * value ||
        BigInt(x.totalFisher.denominator) <= 0n
      )
        return fail('wrong resource Fisher value');
      const b = c.rows[best];
      if (
        value > bestN ||
        (value === bestN &&
          b &&
          (x.ticks < b.ticks ||
            (x.ticks === b.ticks &&
              (x.bellPairs < b.bellPairs ||
                (x.bellPairs === b.bellPairs && x.jointShots < b.jointShots)))))
      ) {
        best = j;
        bestN = value;
      }
    }
    if (
      c.rows.length < 1 ||
      c.rows.length > r.maximumJointCandidates ||
      feasible(0, c.rows.length) ||
      JSON.stringify(c.selected) !== JSON.stringify(c.rows[best])
    )
      return fail('missing feasible candidate or nonoptimal winner');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-hybrid-metrology-readout-plan' as const,
      certificate: {
        artifactDigest,
        verifiedJointCandidates: c.rows.length,
        allFeasibleLocalCountsDominatedOrZeroInformation: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid plan proof');
  }
}
