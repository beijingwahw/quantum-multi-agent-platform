import { createHash } from 'node:crypto';
import {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from './fixed-interval-conflict-qubo.js';
export interface FixedIntervalGlobalCapacityQuboRequest extends FixedIntervalConflictQuboRequest {
  readonly maxConcurrent: number;
  readonly maxExpandedVariables: number;
  readonly maxExpandedTerms: number;
  readonly maxBuildWork: number;
}
/** Exact optional interval QUBO with a distinct global capacity constraint.
 * Each distinct active-variable set at a task start gets bounded integer
 * slack 0..K and penalty P(sum x + slack - K)^2. Minimizing over slack
 * gives squared positive excess. Deleting a variable in any overflowing
 * set lowers that penalty by at least P>max positive weight; other violation
 * costs cannot increase after slack reoptimization. Pair conflicts retain
 * their own strict deletion proof. Thus every ground state is hard feasible. */
export function compileFixedIntervalGlobalCapacityQubo(
  input: FixedIntervalGlobalCapacityQuboRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-integer-interval-global-capacity-bounded-slack-qubo-ground-feasibility-not-analog' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxConcurrent, 0, r.resources.length) ||
    !safe(r.maxExpandedVariables, 1, 4096) ||
    !safe(r.maxExpandedTerms, 1, 200000) ||
    !safe(r.maxBuildWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded global capacity QUBO request');
  const base = compileFixedIntervalConflictQubo({ ...r, maxConcurrent: r.resources.length });
  if (base.certificate === null)
    return { ...common, status: 'base-compilation-withheld' as const, certificate: null };
  const b = base.certificate,
    n = b.variables.length;
  if (n > r.maxExpandedVariables)
    return { ...common, status: 'expanded-variable-budget-exhausted' as const, certificate: null };
  const digest = createHash('sha256')
    .update(
      JSON.stringify(
        r.maxConcurrent === r.resources.length
          ? [r.resources, r.tasks]
          : [r.resources, r.tasks, r.maxConcurrent],
      ),
    )
    .digest('hex');
  const linear = b.variables.map((v) => BigInt(v.linearCoefficient)),
    pairs = new Map<string, { i: number; j: number; coefficient: bigint }>();
  const maximumWeight = b.variables.reduce((m, v) => {
      const w = -BigInt(v.linearCoefficient);
      return w > m ? w : m;
    }, 0n),
    penalty = maximumWeight + 1n;
  let constant = 0n,
    work = 0;
  type ExhaustionReason =
    | 'expanded-variable-budget-exhausted'
    | 'expanded-term-budget-exhausted'
    | 'build-work-budget-exhausted';
  class Exhausted extends Error {
    readonly reason: ExhaustionReason;
    constructor(reason: ExhaustionReason) {
      super(reason);
      this.reason = reason;
    }
  }
  const charge = () => {
    if (work === r.maxBuildWork) throw new Exhausted('build-work-budget-exhausted');
    work++;
  };
  const addPair = (i: number, j: number, c: bigint) => {
    charge();
    if (c === 0n) return;
    const a = Math.min(i, j),
      b = Math.max(i, j),
      key = `${a},${b}`,
      old = pairs.get(key);
    if (!old) {
      if (pairs.size === r.maxExpandedTerms) throw new Exhausted('expanded-term-budget-exhausted');
      pairs.set(key, { i: a, j: b, coefficient: c });
    } else old.coefficient += c;
  };
  const constraints: Array<{
    tick: number;
    activeVariables: number[];
    slack: Array<{ i: number; weight: number }>;
  }> = [];
  try {
    for (const e of b.conflicts) addPair(e.i, e.j, BigInt(e.coefficient));
    if (r.maxConcurrent < r.resources.length) {
      const times = [...new Set(r.tasks.map((t) => t.start))].sort((a, b) => a - b),
        seen = new Set<string>();
      for (const tick of times) {
        const active: number[] = [];
        for (const v of b.variables) {
          charge();
          if (v.start <= tick && tick < v.end) active.push(v.i);
        }
        if (active.length <= r.maxConcurrent) continue;
        const key = active.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const slack: Array<{ i: number; weight: number }> = [];
        for (let remaining = r.maxConcurrent, power = 1; remaining > 0; power *= 2) {
          if (linear.length === r.maxExpandedVariables)
            throw new Exhausted('expanded-variable-budget-exhausted');
          const weight = Math.min(remaining, power);
          slack.push({ i: linear.length, weight });
          linear.push(0n);
          remaining -= weight;
        }
        const terms = [...active.map((i) => ({ i, weight: 1 })), ...slack],
          K = BigInt(r.maxConcurrent);
        constant += penalty * K * K;
        for (const [index, v] of terms.entries()) {
          charge();
          const w = BigInt(v.weight);
          linear[v.i] = linear[v.i]! + penalty * (w * w - 2n * K * w);
          for (const u of terms.slice(index + 1))
            addPair(v.i, u.i, 2n * penalty * w * BigInt(u.weight));
        }
        constraints.push({ tick, activeVariables: active, slack });
      }
    }
  } catch (e) {
    if (e instanceof Exhausted) return { ...common, status: e.reason, certificate: null };
    throw e;
  }
  const quadratic = [...pairs.values()]
    .filter((x) => x.coefficient !== 0n)
    .sort((a, b) => a.i - b.i || a.j - b.j)
    .map((x) => ({ i: x.i, j: x.j, coefficient: x.coefficient.toString() }));
  return {
    ...common,
    status: 'certified-exact' as const,
    certificate: {
      modelDigest: digest,
      baseModelDigest: base.modelDigest,
      baseVariables: b.variables,
      baseConflicts: b.conflicts,
      maxConcurrent: r.maxConcurrent,
      constraints,
      globalPenalty: penalty.toString(),
      expandedVariables: linear.length,
      linear: linear.map(String),
      quadratic,
      constant: constant.toString(),
      buildWork: work,
      allGroundStatesFeasible: true as const,
    },
  };
}
