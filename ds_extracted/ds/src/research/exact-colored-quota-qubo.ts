import { createHash } from 'node:crypto';
import { couplingKey, decodeCouplingKey } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { hardQuadraticAssignmentDigest } from './hard-quadratic-assignment-bound.js';
import {
  optimizeCoupledColoredAssignmentQuotas,
  type CoupledColoredAssignmentQuotaRequest,
} from './coupled-colored-assignment-quota.js';

export interface ExactColoredQuotaQuboRequest extends CoupledColoredAssignmentQuotaRequest {
  readonly maxVariables: number;
  readonly maxCompileWork: number;
}

/** Strict quotas encoded using nonnegative binary slack and exact dyadic
 * integer coefficients. The primitive model is not a rounded hardware QUBO. */
export function compileExactColoredQuotaQubo(input: ExactColoredQuotaQuboRequest) {
  const r = structuredClone(input);
  if (
    r.objective !== 'strict-quotas' ||
    !Number.isSafeInteger(r.maxVariables) ||
    r.maxVariables < 1 ||
    r.maxVariables > 128 ||
    !Number.isSafeInteger(r.maxCompileWork) ||
    r.maxCompileWork < 1 ||
    r.maxCompileWork > 2000000
  )
    throw new RangeError('Invalid bounded strict-quota QUBO compiler request');
  const ref = optimizeCoupledColoredAssignmentQuotas(r);
  const scope =
    'exact-dyadic-symbolic-strict-quota-qubo-not-rounded-hardware-or-execution' as const;
  if (ref.assignment === null) return { status: ref.status, scope, model: null, proof: null };
  const p = r.problem,
    m = p.taskIds.length,
    n = p.agentIds.length,
    base = m * n;
  let variables = base;
  const slack = r.quotas.map((q) => {
    // Sum of per-task maxima is a valid upper bound on all hard assignments.
    const upper = r.labels.reduce(
      (sum, row) => sum + Math.max(0, ...row.map((e) => (e?.color === q.color ? e.units : 0))),
      0,
    );
    if (upper < q.minimumUnits)
      throw new Error('Exact strict quota witness exceeds certain upper bound');
    let remaining = upper - q.minimumUnits,
      next = 1;
    const terms: Array<{ index: number; weight: number }> = [];
    while (remaining > 0) {
      const w = Math.min(next, remaining);
      terms.push({ index: variables++, weight: w });
      remaining -= w;
      next *= 2;
    }
    return { color: q.color, minimumUnits: q.minimumUnits, upperUnits: upper, terms };
  });
  const estimatedWork =
    variables * variables +
    slack.length * (variables * variables + base) +
    m * n * n +
    n * m * m +
    p.couplings.size;
  if (variables > r.maxVariables || estimatedWork > r.maxCompileWork)
    return { status: 'compile-budget-exhausted' as const, scope, model: null, proof: null };
  const weights = p.weights.flat().map(exactBinary64Units);
  const pair = [...p.couplings].map(([key, v]) => ({
    ...decodeCouplingKey(key, base),
    value: exactBinary64Units(v),
  }));
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const absoluteWelfareBound = [...weights, ...pair.map((e) => e.value)].reduce(
    (s, v) => s + abs(v),
    0n,
  );
  const gap = 1n << 1074n,
    penalty = 2n * absoluteWelfareBound + gap;
  let offset = 0n;
  const linear = Array<bigint>(variables).fill(0n),
    quadratic = new Map<number, bigint>();
  const addPair = (a: number, b: number, v: bigint) => {
    const key = couplingKey(a, b, variables);
    quadratic.set(key, (quadratic.get(key) ?? 0n) + v);
  };
  const square = (
    constant: number,
    terms: ReadonlyArray<{ index: number; coefficient: number }>,
  ) => {
    const c = BigInt(constant);
    offset += penalty * c * c;
    for (const [i, ti] of terms.entries()) {
      const x = BigInt(ti.coefficient);
      linear[ti.index]! += penalty * (x * x + 2n * c * x);
      for (const tj of terms.slice(i + 1))
        addPair(ti.index, tj.index, 2n * penalty * x * BigInt(tj.coefficient));
    }
  };
  for (const [i, w] of weights.entries()) linear[i]! -= w;
  for (const e of pair) addPair(e.q1, e.q2, -e.value);
  for (let t = 0; t < m; t++) {
    square(
      -1,
      Array.from({ length: n }, (_, a) => ({ index: t * n + a, coefficient: 1 })),
    );
    for (let a = 0; a < n; a++) if (p.ineligible[t]![a]) linear[t * n + a]! += penalty;
  }
  for (let a = 0; a < n; a++)
    for (let t = 0; t < m; t++)
      for (let u = t + 1; u < m; u++) addPair(t * n + a, u * n + a, penalty);
  for (const q of slack) {
    const terms: Array<{ index: number; coefficient: number }> = [];
    for (let t = 0; t < m; t++)
      for (let a = 0; a < n; a++) {
        const e = r.labels[t]![a];
        if (e?.color === q.color && e.units > 0)
          terms.push({ index: t * n + a, coefficient: e.units });
      }
    terms.push(...q.terms.map((s) => ({ index: s.index, coefficient: -s.weight })));
    square(-q.minimumUnits, terms);
  }
  const bits = Array<number>(variables).fill(0);
  for (const x of ref.assignment.pairs)
    bits[p.taskIds.indexOf(x.task) * n + p.agentIds.indexOf(x.agent)] = 1;
  for (const q of slack) {
    let remaining =
      ref.assignment.quotas.find((x) => x.color === q.color)!.achievedUnits - q.minimumUnits;
    for (const term of [...q.terms].reverse())
      if (term.weight <= remaining) {
        bits[term.index] = 1;
        remaining -= term.weight;
      }
    if (remaining !== 0) throw new Error('Witness slack representability invariant');
  }
  const rows = [...quadratic]
    .filter(([, v]) => v !== 0n)
    .map(([key, v]) => ({ ...decodeCouplingKey(key, variables), value: v }))
    .sort((a, b) => a.q1 - b.q1 || a.q2 - b.q2);
  const witnessEnergy =
    linear.reduce((s, v, i) => s + v * BigInt(bits[i]!), offset) +
    rows.reduce((s, e) => s + e.value * BigInt(bits[e.q1]! * bits[e.q2]!), 0n);
  if (witnessEnergy !== -BigInt(ref.assignment.welfareNumerator))
    throw new Error('Strict quota symbolic QUBO exact zero-penalty witness replay mismatch');
  const core = {
    baseVariables: base,
    variables,
    exponent2: -1074 as const,
    offsetNumerator: offset.toString(),
    linearNumerators: linear.map(String),
    quadratic: rows.map((e) => ({ left: e.q1, right: e.q2, numerator: e.value.toString() })),
    slack,
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        basis: 'exact-strict-colored-quota-qubo-v1',
        hard: hardQuadraticAssignmentDigest(p),
        quotas: r.quotas,
        labels: r.labels,
        core,
      }),
    )
    .digest('hex');
  return {
    status: 'certified' as const,
    scope,
    model: { digest, ...core },
    proof: {
      exactStrictOptimumWelfareNumerator: ref.assignment.welfareNumerator,
      exactOptimumEnergyNumerator: witnessEnergy.toString(),
      optimumWitnessBits: bits,
      welfareAbsoluteUpperNumerator: absoluteWelfareBound.toString(),
      penaltyNumerator: penalty.toString(),
      infeasibleMinusEveryFeasibleEnergyLowerNumerator: gap.toString(),
      everyExactGroundStateStrictFeasible: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
