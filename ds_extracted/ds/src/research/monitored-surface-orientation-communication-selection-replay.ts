import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyMonitoredSurfaceLayoutCommunicationCost } from './monitored-surface-layout-communication-cost-replay.js';
import type {
  MonitoredSurfaceOrientationCommunicationSelectionRequest,
  certifyMonitoredSurfaceOrientationCommunicationSelection,
} from './monitored-surface-orientation-communication-selection.js';
export type MonitoredSurfaceOrientationCommunicationSelectionReport = ReturnType<
  typeof certifyMonitoredSurfaceOrientationCommunicationSelection
>;
/** Independently replay every layout ensemble and compare the common-budget
 * fidelity maxima and common-target first threshold crossings. */
export function verifyMonitoredSurfaceOrientationCommunicationSelection(
  input: MonitoredSurfaceOrientationCommunicationSelectionRequest,
  claimed: MonitoredSurfaceOrientationCommunicationSelectionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.orientations.length, 2, 8) ||
    !safe(r.sharedBitBudget, 0, 6) ||
    !safe(r.maximumAggregatePopulation, 1, 100000000) ||
    new Set(r.orientations.map((x) => x.id)).size !== r.orientations.length ||
    r.orientations.some(
      (x) =>
        !x.id ||
        x.layoutModel.maximumBits < r.sharedBitBudget ||
        !safe(x.layoutModel.maximumAggregatePopulation, 1, 100000000),
    )
  )
    throw new RangeError('Invalid finite orientation replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    target = f(r.orientations[0]!.layoutModel.targetFidelity);
  if (r.orientations.some((x) => cmp(f(x.layoutModel.targetFidelity), target) !== 0n))
    throw new RangeError('Common fidelity replay target required');
  if (
    r.orientations.reduce((sum, x) => sum + BigInt(x.layoutModel.maximumAggregatePopulation), 0n) >
      BigInt(r.maximumAggregatePopulation) ||
    c.rows.length !== r.orientations.length
  )
    return mismatch('complete orientation population exceeds cap');
  try {
    const values = [];
    for (const [i, x] of r.orientations.entries()) {
      const row = c.rows[i]!,
        v = verifyMonitoredSurfaceLayoutCommunicationCost(x.layoutModel, row.proof);
      if (
        !v.certificate ||
        row.id !== x.id ||
        JSON.stringify([row.replay, row.minimumBits, row.fidelityAtSharedBudget]) !==
          JSON.stringify([
            v,
            v.certificate.minimumBits,
            v.certificate.curve[r.sharedBitBudget]!.layoutAveragedFidelity,
          ])
      )
        return mismatch('orientation cost or shared budget evidence differs');
      values.push({
        id: x.id,
        value: f(v.certificate.curve[r.sharedBitBudget]!.layoutAveragedFidelity),
        bits: v.certificate.minimumBits,
      });
    }
    const maximum = values.map((x) => x.value).reduce((x, y) => (cmp(x, y) >= 0n ? x : y)),
      best = values.filter((x) => cmp(x.value, maximum) === 0n).map((x) => x.id),
      finite = values.flatMap((x) => (x.bits === null ? [] : [x.bits])),
      cost = finite.length ? Math.min(...finite) : null,
      winners = cost === null ? [] : values.filter((x) => x.bits === cost).map((x) => x.id),
      reversal = best.length === 1 && winners.length === 1 && best[0] !== winners[0];
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.sharedBitBudget,
        c.maximumFidelityAtSharedBudget,
        c.bestFidelityOrientationIds,
        c.minimumBits,
        c.leastCostOrientationIds,
        c.strictBudgetTargetPreferenceReversal,
        c.completeDeclaredOrientationSelectionEstablished,
        c.arbitraryCommunicationOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-monitored-orientation-linear-communication-selection',
        'finite-declared-monitored-orientation-linear-communication-selection',
        r.sharedBitBudget,
        serializeSignedRational(maximum),
        best,
        cost,
        winners,
        reversal,
        true,
        false,
        false,
      ])
    )
      return mismatch('orientation preference ranking or scope differs');
    return {
      status: 'verified-monitored-orientation-linear-communication-selection' as const,
      certificate: {
        bestFidelityOrientationIds: best,
        leastCostOrientationIds: winners,
        strictBudgetTargetPreferenceReversal: reversal,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-orientation-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
