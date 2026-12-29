import {
  evaluateNeutralAtomWorldline,
  type NeutralAtomWorldlineRequest,
} from './neutral-atom-worldline-ledger.js';
export interface NeutralAtomWorldlineComparisonRequest {
  readonly baseline: NeutralAtomWorldlineRequest;
  readonly candidate: NeutralAtomWorldlineRequest;
  /** A shared box of declared log-loss coefficients using the model's scale. */
  readonly transferLossRange: readonly [number, number];
  readonly atomTickLossRange: readonly [number, number];
}
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
function bounds(range: readonly [number, number], nominal: number) {
  const raw: unknown = range;
  if (
    !Array.isArray(raw) ||
    raw.length !== 2 ||
    !range.every(nonneg) ||
    range[0] > nominal ||
    range[1] < nominal
  )
    throw new RangeError('Invalid shared worldline calibration range');
  return range.map(BigInt) as [bigint, bigint];
}
function multiply(d: bigint, r: readonly [bigint, bigint]): readonly [bigint, bigint] {
  return d >= 0n ? [d * r[0], d * r[1]] : [d * r[1], d * r[0]];
}
/** Same native program, complete source-replayed schedules and same declared
 * cost model only. Eq.1-like negative-log difference is exact; gates cancel.
 * Robustness holds for the declared coefficient box, not unseen hardware. */
export function compareNeutralAtomWorldlines(input: NeutralAtomWorldlineComparisonRequest) {
  const r = structuredClone(input);
  const a = evaluateNeutralAtomWorldline(r.baseline),
    b = evaluateNeutralAtomWorldline(r.candidate);
  if (
    a.programDigest !== b.programDigest ||
    a.comparisonModelDigest !== b.comparisonModelDigest ||
    a.atoms !== b.atoms ||
    a.cz !== b.cz ||
    a.ccz !== b.ccz ||
    a.gateLogLossUnits !== b.gateLogLossUnits
  )
    throw new RangeError('Worldline comparison requires matched native program and cost model');
  const transfers = BigInt(a.transfers) - BigInt(b.transfers),
    atomTicks = BigInt(a.atoms) * (BigInt(a.executionTicks) - BigInt(b.executionTicks)),
    tr = multiply(transfers, bounds(r.transferLossRange, r.baseline.transferLogLossUnits)),
    dt = multiply(atomTicks, bounds(r.atomTickLossRange, r.baseline.atomTickLogLossUnits)),
    low = tr[0] + dt[0],
    high = tr[1] + dt[1],
    nominal = BigInt(a.totalLogLossUnits) - BigInt(b.totalLogLossUnits);
  if (nominal < low || nominal > high)
    throw new Error('Worldline nominal loss is outside calibration envelope');
  return {
    programDigest: a.programDigest,
    comparisonModelDigest: a.comparisonModelDigest,
    baseline: a,
    candidate: b,
    savedTransfers: transfers.toString(),
    savedAtomTicks: atomTicks.toString(),
    exactLogFidelityGainUnits: nominal.toString(),
    calibrationGainLowerUnits: low.toString(),
    calibrationGainUpperUnits: high.toString(),
    scale: a.costScale,
    decision:
      low > 0n
        ? ('candidate-robustly-better' as const)
        : high < 0n
          ? ('baseline-robustly-better' as const)
          : low === 0n && high === 0n
            ? ('equal-throughout-box' as const)
            : ('ordering-not-robustly-resolved' as const),
    hardwareAdvantageClaimAllowed: false as const,
  };
}
