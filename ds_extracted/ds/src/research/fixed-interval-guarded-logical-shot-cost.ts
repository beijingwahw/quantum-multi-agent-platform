import {
  compareFixedIntervalGuardedShots,
  type FixedIntervalGuardedShotComparisonRequest,
} from './fixed-interval-guarded-shot-comparison.js';
import { compileFixedIntervalGuardedLogicalSweep } from './fixed-interval-guarded-logical-compile.js';
import { verifyFixedIntervalGuardedLogicalSweep } from './fixed-interval-guarded-logical-replay.js';
export interface FixedIntervalGuardedLogicalShotCostRequest extends FixedIntervalGuardedShotComparisonRequest {
  readonly maxLogicalGates: number;
  readonly maxGateReplayWork: number;
}
/** Matched exact ideal preparation minima multiplied by verified logical
 * H/CX/Rz counts. Different gate-family components remain separate; unit
 * total is only gate count, not calibrated time, fidelity or synthesis cost. */
export function compareFixedIntervalGuardedLogicalShotCost(
  input: FixedIntervalGuardedLogicalShotCostRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-matched-independent-preparation-count-times-replayed-logical-gate-family-count' as const;
  const shots = compareFixedIntervalGuardedShots(r);
  if (shots.certificate === null)
    return { status: 'shot-reference-withheld' as const, scope, certificate: null };
  const [plain, baseline, selected] = shots.certificate.arms;
  if (!plain || !baseline || !selected || baseline.order === null || selected.order === null)
    throw new Error('Missing matched guarded shot arms');
  const original = { ...r.schedule, maxLogicalGates: r.maxLogicalGates };
  const a = compileFixedIntervalGuardedLogicalSweep({ ...original, order: baseline.order }),
    b = compileFixedIntervalGuardedLogicalSweep({ ...original, order: selected.order });
  if (a.certificate === null || b.certificate === null)
    return { status: 'logical-compilation-withheld' as const, scope, certificate: null };
  if (
    a.certificate.modelDigest !== shots.certificate.modelDigest ||
    b.certificate.modelDigest !== shots.certificate.modelDigest ||
    JSON.stringify(a.certificate.resources) !== JSON.stringify(b.certificate.resources)
  )
    throw new Error('Matched guarded logical resource identity mismatch');
  if (
    verifyFixedIntervalGuardedLogicalSweep(
      { ...original, order: baseline.order },
      a,
      r.maxGateReplayWork,
    ).status !== 'verified-exact-logical' ||
    verifyFixedIntervalGuardedLogicalSweep(
      { ...original, order: selected.order },
      b,
      r.maxGateReplayWork,
    ).status !== 'verified-exact-logical'
  )
    return { status: 'logical-replay-withheld' as const, scope, certificate: null };
  const n = BigInt(a.certificate.variables);
  const g = a.certificate.resources;
  const arms = [
    { arm: plain, h: 2n * n, cx: 0n, rz: n },
    { arm: baseline, h: BigInt(g.h), cx: BigInt(g.cx), rz: BigInt(g.rz) },
    { arm: selected, h: BigInt(g.h), cx: BigInt(g.cx), rz: BigInt(g.rz) },
  ].map((x) => {
    const count = x.arm.shotCertificate?.minimumShots ?? null;
    const per = {
      h: x.h.toString(),
      cx: x.cx.toString(),
      rz: x.rz.toString(),
      total: (x.h + x.cx + x.rz).toString(),
    };
    const cost =
      count === null
        ? null
        : {
            h: (BigInt(count) * x.h).toString(),
            cx: (BigInt(count) * x.cx).toString(),
            rz: (BigInt(count) * x.rz).toString(),
            total: (BigInt(count) * (x.h + x.cx + x.rz)).toString(),
          };
    return {
      name: x.arm.name,
      minimumPreparations: count,
      perPreparation: per,
      logicalGateTotals: cost,
    };
  });
  return {
    status: 'compared' as const,
    scope,
    certificate: {
      modelDigest: shots.certificate.modelDigest,
      arms,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
