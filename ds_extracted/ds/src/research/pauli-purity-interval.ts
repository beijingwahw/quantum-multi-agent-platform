/** Fixed-observable simultaneous finite-shot bounds for the Pauli fourth moment. */
import type { PauliMeasurementCounts } from './magic-proxy.js';

export interface ContextPauliCounts extends PauliMeasurementCounts {
  readonly contextId: string;
}
export interface PauliPurityIntervalRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly confidence: number;
  readonly measurements: readonly ContextPauliCounts[];
}
export interface PauliPurityInterval {
  readonly status: 'bounded' | 'inconsistent-evidence';
  readonly contextId: string;
  readonly confidence: number;
  readonly measuredPaulis: number;
  readonly observedShots: string;
  readonly totalPaulis: string;
  /** Identity expectation is known exactly and need not be measured. */
  readonly completeCoverage: boolean;
  readonly purityInterval: readonly [number, number] | null;
  /** Equals a pure-state stabilizer Rényi entropy interval only given an independently pure state. */
  readonly momentEntropyInterval: readonly [number, number] | null;
  readonly reasons: ReadonlyArray<'identity-readout' | 'pauli-moment-incompatible'>;
}

function nextUp(x: number): number {
  if (x === Infinity) return x;
  if (x === 0) return Number.MIN_VALUE;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, x);
  bits.setBigUint64(0, bits.getBigUint64(0) + (x > 0 ? 1n : -1n));
  return bits.getFloat64(0);
}
function nextDown(x: number): number {
  return -nextUp(-x);
}
function lowerNonnegative(x: number): number {
  return x <= 0 ? 0 : Math.max(0, nextDown(x));
}
function upperNonnegative(x: number): number {
  return x === 0 ? 0 : nextUp(x);
}
function addDown(a: number, b: number): number {
  return b === 0 ? a : lowerNonnegative(a + b);
}
function addUp(a: number, b: number): number {
  return b === 0 ? a : upperNonnegative(a + b);
}
function integerUpper(x: bigint): number {
  const n = Number(x);
  return BigInt(n) < x ? nextUp(n) : n;
}

/** P2 = (sum_P |<P>|^4)/2^n. Assume a fixed predeclared observable set,
 * identically prepared copies, IID outcomes within each observable, and ideal
 * Pauli readout. A union bound does not require independence across observables.
 * Unmeasured Paulis are not treated as zero: positivity gives sum_P mu_P^2
 * <= 2^n for any density matrix, and |mu|^4 <= |mu|^2. The moment is not a
 * standalone mixed-state magic witness. Outward adjustments prevent ordinary
 * floating summation from squeezing the numeric interval inward; Math.log and
 * sqrt are the platform numeric evaluation of the analytical Hoeffding bound.
 */
export function boundPauliStabilizerPurity(
  request: PauliPurityIntervalRequest,
): PauliPurityInterval {
  const { qubits: n, confidence, contextId, measurements } = request;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1
  )
    throw new RangeError('Invalid Pauli purity context, width or confidence');
  const identity = 'I'.repeat(n),
    seen = new Set<string>();
  const d = 2 ** n,
    dBig = 1n << BigInt(n),
    total = dBig * dBig;
  let observedShots = 0n,
    identityReadout = false;
  const measured: Array<{ plus: number; minus: number; shots: number }> = [];
  for (const row of measurements) {
    if (
      typeof row.pauli !== 'string' ||
      row.pauli.length !== n ||
      !/^[IXYZ]+$/.test(row.pauli) ||
      seen.has(row.pauli)
    )
      throw new RangeError('Pauli observables must be distinct and match declared width');
    if (row.contextId !== contextId) throw new RangeError('Pauli measurement context mismatch');
    const shots = row.plus + row.minus;
    if (
      ![row.plus, row.minus, shots].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      shots === 0
    )
      throw new RangeError('Pauli counts must be safe nonnegative integers with positive shots');
    seen.add(row.pauli);
    observedShots += BigInt(shots);
    if (row.pauli === identity) {
      if (row.minus !== 0) identityReadout = true;
    } else measured.push({ plus: row.plus, minus: row.minus, shots });
  }
  const covered = BigInt(measured.length) + 1n;
  const common = {
    contextId,
    confidence,
    measuredPaulis: measurements.length,
    observedShots: observedShots.toString(),
    totalPaulis: total.toString(),
    completeCoverage: covered === total,
  };
  const inconsistent = (
    reason: 'identity-readout' | 'pauli-moment-incompatible',
  ): PauliPurityInterval => ({
    ...common,
    status: 'inconsistent-evidence',
    purityInterval: null,
    momentEntropyInterval: null,
    reasons: [reason],
  });
  if (identityReadout) return inconsistent('identity-readout');
  let lowerSquares = 1,
    lowerFourth = 1,
    upperFourth = 1;
  if (measured.length > 0) {
    const alpha = nextDown(1 - confidence);
    const log = nextUp(Math.log(nextUp((2 * measured.length) / alpha)));
    for (const { plus, minus, shots } of measured) {
      const mean = Math.abs((plus - minus) / shots);
      const radius = nextUp(Math.sqrt(nextUp((2 * log) / shots)));
      const lo = lowerNonnegative(lowerNonnegative(mean) - radius);
      const hi = Math.min(1, addUp(upperNonnegative(mean), radius));
      const lo2 = lowerNonnegative(lo * lo),
        hi2 = Math.min(1, upperNonnegative(hi * hi));
      lowerSquares = addDown(lowerSquares, lo2);
      lowerFourth = addDown(lowerFourth, lowerNonnegative(lo2 * lo2));
      upperFourth = addUp(upperFourth, Math.min(1, upperNonnegative(hi2 * hi2)));
    }
  }
  if (lowerSquares > d) return inconsistent('pauli-moment-incompatible');
  const unknown = total - covered;
  const remainingUpper = Math.min(
    unknown >= dBig ? d : integerUpper(unknown),
    upperNonnegative(d - lowerSquares),
  );
  const lo = Math.max(1 / d, lowerNonnegative(lowerFourth / d));
  const hi = Math.min(1, upperNonnegative(addUp(upperFourth, remainingUpper) / d));
  if (lo > hi || hi <= 0 || !Number.isFinite(lo) || !Number.isFinite(hi))
    return inconsistent('pauli-moment-incompatible');
  return {
    ...common,
    status: 'bounded',
    purityInterval: [lo, hi],
    momentEntropyInterval: [lowerNonnegative(-Math.log2(hi)), upperNonnegative(-Math.log2(lo))],
    reasons: [],
  };
}
