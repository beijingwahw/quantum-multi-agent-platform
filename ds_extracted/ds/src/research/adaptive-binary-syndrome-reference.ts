/** Finite, exact binary hidden-parity reference inspired by arXiv:2612.30517v1
 * Sec. II. Not a surface-code simulator: action-dependent symmetric data
 * flips and, only on extraction, a noisy parity observation. Optimizes a
 * single terminal MAP risk with a hard pathwise extraction budget.
 */
export interface AdaptiveBinarySyndromeRequest {
  readonly denominator: number;
  readonly initialErrorNumerator: number;
  readonly rounds: ReadonlyArray<{
    readonly idleFlipNumerator: number;
    readonly extractionFlipNumerator: number;
    readonly readoutFlipNumerator: number;
  }>;
  readonly maxExtractions: number;
  readonly maxWork: number;
}
type Mass = readonly [bigint, bigint];
type Decision = 'idle' | 'extract' | 'terminal';
interface Value {
  readonly error: bigint;
  readonly decision: Decision;
}
const int = (n: number, lo: number, hi: number) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const mass = (m: Mass) => m[0] + m[1];
class WorkLimit extends Error {}
export function optimizeAdaptiveBinarySyndrome(r: AdaptiveBinarySyndromeRequest) {
  const n = r.rounds.length,
    d = r.denominator;
  if (
    !int(d, 1, 10000) ||
    !int(n, 1, 12) ||
    !int(r.initialErrorNumerator, 0, d) ||
    !int(r.maxExtractions, 0, n) ||
    !int(r.maxWork, 1, 1_000_000) ||
    r.rounds.some(
      (x) =>
        ![x.idleFlipNumerator, x.extractionFlipNumerator, x.readoutFlipNumerator].every((p) =>
          int(p, 0, d),
        ),
    )
  )
    throw new RangeError('Invalid bounded binary syndrome model');
  const D = BigInt(d),
    initial: Mass = [D - BigInt(r.initialErrorNumerator), BigInt(r.initialErrorNumerator)],
    den = D ** BigInt(2 * n + 1);
  let work = 0;
  const spend = () => {
    if (work >= r.maxWork) throw new WorkLimit();
    work++;
  };
  function next(t: number, m: Mass, extract: boolean): readonly Mass[] {
    const round = r.rounds[t]!,
      p = BigInt(extract ? round.extractionFlipNumerator : round.idleFlipNumerator);
    const a = m[0] * (D - p) + m[1] * p,
      b = m[1] * (D - p) + m[0] * p;
    if (!extract) return [[a * D, b * D]];
    const e = BigInt(round.readoutFlipNumerator);
    return [
      [a * (D - e), b * e],
      [a * e, b * (D - e)],
    ];
  }
  const memo = new Map<string, Value>();
  const key = (t: number, b: number, m: Mass) => [t, b, ...m].join(':');
  function optimal(t: number, b: number, m: Mass): Value {
    spend();
    if (t === n || mass(m) === 0n) return { error: min(m[0], m[1]), decision: 'terminal' };
    const k = key(t, b, m),
      prior = memo.get(k);
    if (prior !== undefined) return prior;
    const idle = optimal(t + 1, b, next(t, m, false)[0]!).error;
    let value: Value = { error: idle, decision: 'idle' };
    if (b > 0) {
      const measured = next(t, m, true);
      const e = measured.reduce((s, child) => s + optimal(t + 1, b - 1, child).error, 0n);
      if (e < value.error) value = { error: e, decision: 'extract' };
    }
    memo.set(k, value);
    return value;
  }
  // Open-loop optimum, with the same terminal MAP decoder, probabilities,
  // time horizon, and pathwise measurement cap. No peek at observations.
  interface FixedValue {
    readonly error: bigint;
    readonly schedule: readonly boolean[];
  }
  function fixed(
    t: number,
    b: number,
    states: readonly Mass[],
    schedule: readonly boolean[],
  ): FixedValue {
    spend();
    if (t === n) return { error: states.reduce((s, m) => s + min(m[0], m[1]), 0n), schedule };
    let best: FixedValue | null = null;
    for (const extract of [false, true]) {
      if (extract && b === 0) continue;
      const following: Mass[] = [];
      for (const m of states) {
        spend();
        for (const child of next(t, m, extract)) if (mass(child) > 0n) following.push(child);
      }
      const value = fixed(t + 1, b - (extract ? 1 : 0), following, [...schedule, extract]);
      if (best === null || value.error < best.error) best = value;
    }
    if (best === null) throw new Error('Missing open-loop schedule');
    return best;
  }
  const nodes: Array<{
    id: string;
    round: number;
    remainingExtractions: number;
    mass0: string;
    mass1: string;
    decision: Decision;
    children: readonly string[];
    terminalMap: 0 | 1 | null;
  }> = [];
  const visited = new Set<string>();
  function witness(t: number, b: number, m: Mass) {
    const id = key(t, b, m);
    if (visited.has(id)) return id;
    spend();
    visited.add(id);
    const value =
      t === n || mass(m) === 0n
        ? { error: min(m[0], m[1]), decision: 'terminal' as const }
        : memo.get(id);
    if (value === undefined) throw new Error('Missing optimal belief state');
    const children =
      value.decision === 'terminal'
        ? []
        : next(t, m, value.decision === 'extract').map((child) =>
            witness(t + 1, b - (value.decision === 'extract' ? 1 : 0), child),
          );
    nodes.push({
      id,
      round: t,
      remainingExtractions: b,
      mass0: m[0].toString(),
      mass1: m[1].toString(),
      decision: value.decision,
      children,
      terminalMap: value.decision === 'terminal' ? (m[0] >= m[1] ? 0 : 1) : null,
    });
    return id;
  }
  try {
    const adaptive = optimal(0, r.maxExtractions, initial);
    const { error: fixedError, schedule: fixedSchedule } = fixed(
      0,
      r.maxExtractions,
      [initial],
      [],
    );
    const root = witness(0, r.maxExtractions, initial);
    if (adaptive.error > fixedError)
      throw new Error('Adaptive risk must not exceed open-loop optimum');
    const ratio = (x: bigint) => ({ numerator: x.toString(), denominator: den.toString() });
    return {
      status: 'optimal' as const,
      work,
      adaptiveError: ratio(adaptive.error),
      fixedError: ratio(fixedError),
      adaptiveImprovement: ratio(fixedError - adaptive.error),
      fixedSchedule,
      root,
      nodes,
      scope: 'declared-finite-binary-hidden-parity-model' as const,
    };
  } catch (e) {
    if (!(e instanceof WorkLimit)) throw e;
    return {
      status: 'work-budget-exhausted' as const,
      work,
      adaptiveError: null,
      fixedError: null,
      adaptiveImprovement: null,
      fixedSchedule: null,
      root: null,
      nodes: [],
    };
  }
}
