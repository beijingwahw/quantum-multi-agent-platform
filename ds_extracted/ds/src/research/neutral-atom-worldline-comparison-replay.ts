import type {
  NeutralAtomWorldlineComparisonRequest,
  compareNeutralAtomWorldlines,
} from './neutral-atom-worldline-comparison.js';
import { verifyNeutralAtomWorldlineLedger } from './neutral-atom-worldline-ledger-replay.js';
export interface NeutralAtomWorldlineComparisonReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independently replay both complete matched worldlines and enumerate
 * the four support-box corners for the exact signed loss difference. */
export function verifyNeutralAtomWorldlineComparison(
  r: NeutralAtomWorldlineComparisonRequest,
  e: ReturnType<typeof compareNeutralAtomWorldlines>,
): NeutralAtomWorldlineComparisonReplayReport {
  try {
    const a = e.baseline,
      b = e.candidate;
    for (const replay of [
      verifyNeutralAtomWorldlineLedger(r.baseline, a),
      verifyNeutralAtomWorldlineLedger(r.candidate, b),
    ])
      if (!replay.valid) throw new Error(replay.error ?? 'Worldline ledger replay failed');
    if (
      a.programDigest !== b.programDigest ||
      a.comparisonModelDigest !== b.comparisonModelDigest ||
      a.atoms !== b.atoms ||
      a.cz !== b.cz ||
      a.ccz !== b.ccz ||
      a.gateLogLossUnits !== b.gateLogLossUnits
    )
      throw new Error('Unmatched native program or cost model');
    const range = (x: readonly [number, number], nominal: number) => {
      if (
        !Array.isArray(x) ||
        !Object.is(x.length, 2) ||
        x.some((n) => !Number.isSafeInteger(n) || n < 0) ||
        x[0] > nominal ||
        x[1] < nominal
      )
        throw new Error('Invalid matched calibration box');
      return x.map(BigInt);
    };
    const transfers = BigInt(a.transfers) - BigInt(b.transfers),
      atomTicks = BigInt(a.atoms) * (BigInt(a.executionTicks) - BigInt(b.executionTicks));
    const corners = range(r.transferLossRange, r.baseline.transferLogLossUnits).flatMap((t) =>
      range(r.atomTickLossRange, r.baseline.atomTickLogLossUnits).map(
        (d) => transfers * t + atomTicks * d,
      ),
    );
    const lower = corners.reduce((x, y) => (x < y ? x : y)),
      upper = corners.reduce((x, y) => (x > y ? x : y)),
      nominal = BigInt(a.totalLogLossUnits) - BigInt(b.totalLogLossUnits);
    const decision =
      lower > 0n
        ? 'candidate-robustly-better'
        : upper < 0n
          ? 'baseline-robustly-better'
          : lower === 0n && upper === 0n
            ? 'equal-throughout-box'
            : 'ordering-not-robustly-resolved';
    if (
      nominal < lower ||
      nominal > upper ||
      e.programDigest !== a.programDigest ||
      e.comparisonModelDigest !== a.comparisonModelDigest ||
      e.savedTransfers !== String(transfers) ||
      e.savedAtomTicks !== String(atomTicks) ||
      e.exactLogFidelityGainUnits !== String(nominal) ||
      e.calibrationGainLowerUnits !== String(lower) ||
      e.calibrationGainUpperUnits !== String(upper) ||
      e.scale !== a.costScale ||
      e.decision !== decision ||
      !Object.is(e.hardwareAdvantageClaimAllowed, false)
    )
      throw new Error('Worldline comparison arithmetic, bounds, decision or scope mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
