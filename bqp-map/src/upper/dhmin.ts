/**
 * Durr-Hoyer minimum finding (quant-ph/9607014) with the BBHT variable-
 * iteration inner search, executed honestly:
 *
 *  - every Grover iteration spends exactly one oracle query (counted),
 *  - the post-measurement comparison spends one more query (counted),
 *  - the measurement itself samples the exact Born distribution of the
 *    evolved state (no closed-form shortcut), and
 *  - the inner search retries with geometrically growing iteration budgets
 *    until either a smaller element is found or the budget passes c*sqrt(N),
 *    at which point the current threshold is returned as a candidate. A
 *    finite sequence of misses is NOT an optimality certificate.
 *
 * The referee checks (a) the returned index attains the true minimum against
 * exhaustive classical evaluation, and (b) the query count scales as
 * sqrt(N) on the declared fixtures. This heuristic is not the theorem-level
 * bounded DH algorithm. The exhaustive referee is separate from the query
 * algorithm and no runtime/hardware advantage follows.
 */
import type { Rng } from "../core/rng.js";

/** One dhMin run: the winning index/value, the exact query count, and optimality vs the exhaustive referee. */
export interface DhResult {
  index: number;
  value: number;
  queries: number;
  optimal: boolean;
  /** Actual reads in classical state-vector simulation, not coherent queries. */
  simulatorValueReads: number;
  /** Full-array referee work, excluded from both algorithm query counters. */
  refereeValueReads: number;
  termination: "heuristic-no-improvement";
}

/** An implicit or explicit valuation over indices [0, N) — the comparison oracle dhMin consumes. */
export interface Valuation {
  readonly N: number;
  /** The comparison oracle: value of index x. One call = one query. */
  valueAt(x: number): number;
  /** Direct array access when the valuation is explicit (for referees). */
  toArray(): readonly number[];
}

/** Wrap a plain array as an explicit Valuation. */
export function arrayValuation(vals: readonly number[]): Valuation {
  if (vals.some(v=>!Number.isFinite(v))) throw new RangeError("valuation must be finite");
  const frozen=Object.freeze([...vals]);
  return {
    N: frozen.length,
    valueAt: (x: number) => {
      if(!Number.isSafeInteger(x)||x<0||x>=frozen.length)throw new RangeError("valuation index outside range");
      return frozen[x]!;
    },
    toArray: () => frozen,
  };
}

/** Sample an index from |psi|^2 given the raw amplitudes. */
function bornSample(amps: Float64Array, rng: Rng): number {
  let total = 0;
  // 2026-11-01 修复：索引仅用于读取 amps[i]，改写为 for-of 以清掉仓库仅存的
  // prefer-for-of lint 红（R21 交接中披露的遗留）；求和顺序与逐位结果不变。
  for (const a of amps) total += a * a;
  let r = rng.next() * total;
  for (let i = 0; i < amps.length; i++) {
    r -= amps[i]! ** 2;
    if (r <= 0) return i;
  }
  return amps.length - 1;
}

/** Run j Grover iterations (oracle: value < threshold) from the uniform state
 * into the caller's buffer — one allocation per dhMin run, not one per inner
 * attempt; the values written are identical. */
function groverAmps(val: Valuation, thresholdValue: number, j: number, amps: Float64Array): void {
  const N = val.N;
  amps.fill(1 / Math.sqrt(N));
  for (let iter = 0; iter < j; iter++) {
    for (let x = 0; x < N; x++) {
      if (val.valueAt(x) < thresholdValue) amps[x] = -amps[x]!;
    }
    let mean = 0;
    for (let i = 0; i < N; i++) mean += amps[i]!;
    mean /= N;
    for (let i = 0; i < N; i++) amps[i] = 2 * mean - amps[i]!;
  }
}

/** One DH run with per-query accounting; `optimal` compares against the exhaustive minimum of toArray(). */
export function dhMin(val: Valuation, rng: Rng): DhResult {
  const N = val.N;
  if (!Number.isSafeInteger(N) || N <= 0) throw new Error(`dhMin: valuation must be non-empty (got N=${N})`);
  const cap = Math.ceil(Math.sqrt(N)); // BBHT ladder ceiling
  let queries = 0;
  let phaseQueries = 0;
  const amps = new Float64Array(N); // reused by every inner attempt

  let thresholdIndex = rng.int(N);
  let thresholdValue = val.valueAt(thresholdIndex);
  queries += 1; // reading the seed threshold

  for (;;) {
    // BBHT inner search for some x with value < thresholdValue:
    // geometric ladder m -> ceil(8m/7) capped at ceil(sqrt(N)), then a few
    // retries in the [cap/2, cap) iteration band where marked items are found
    // with constant probability per attempt.
    let m = 1;
    let found = false;
    while (m <= cap) {
      const j = rng.int(m) + (m >= 2 ? rng.int(m) : 0); // j in [0, 2m) once m >= 2
      groverAmps(val, thresholdValue, j, amps);
      queries += j; phaseQueries += j; // j oracle queries for the j iterations
      const sampled = bornSample(amps, rng);
      queries += 1; // compare sampled value against threshold
      const v = val.valueAt(sampled);
      if (v < thresholdValue) {
        thresholdIndex = sampled;
        thresholdValue = v;
        found = true;
        break;
      }
      m = Math.min(Math.ceil((8 * m) / 7), cap);
      if (m === cap) m = cap + 1; // hand the cap band to the retry phase
    }
    if (found) continue;
    let late = false;
    for (let r = 0; r < 8; r++) {
      const j = Math.floor(cap / 2) + rng.int(Math.max(1, cap - Math.floor(cap / 2)));
      groverAmps(val, thresholdValue, j, amps);
      queries += j; phaseQueries += j;
      const sampled = bornSample(amps, rng);
      queries += 1;
      const v = val.valueAt(sampled);
      if (v < thresholdValue) {
        thresholdIndex = sampled;
        thresholdValue = v;
        late = true;
        break;
      }
    }
    if (!late) break; // no element below threshold found: declare minimum
  }

  const values = val.toArray();
  if(values.length!==N || values.some(v=>!Number.isFinite(v)))throw new RangeError("invalid valuation referee");
  let trueMin = Infinity;
  for (const v of values) trueMin = Math.min(trueMin, v);
  return {
    index: thresholdIndex,
    value: thresholdValue,
    queries,
    optimal: thresholdValue === trueMin,
    simulatorValueReads: queries+(N-1)*phaseQueries,
    refereeValueReads: values.length,
    termination: "heuristic-no-improvement",
  };
}
