import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { DynamicLoopMappingPolicyRequest } from './dynamic-loop-mapping-policy.js';
export interface DynamicLoopDeadlineAdaptivePolicyRequest {
  readonly model: Omit<
    DynamicLoopMappingPolicyRequest,
    'maxPolicies' | 'maxWork' | 'maximumExpectedIterations'
  >;
  readonly maximumIterations: number;
  readonly maximumSwaps: number;
  readonly maxBellmanStates: number;
  readonly maxAlternativeChecks: number;
}
/** Exact finite-horizon adaptive routing policy. For each remaining
 * iteration/SWAP allowance and representative, choose a precompiled
 * repair after its observed outcome. Bellman recurrence maximizes success
 * by deadline; no runtime recompilation, actual device behavior or
 * stationary-policy optimum is assumed. */
export function certifyDynamicLoopDeadlineAdaptivePolicy(
  input: DynamicLoopDeadlineAdaptivePolicyRequest,
) {
  const r = structuredClone(input),
    m = r.model,
    n = m.representatives.length,
    q = m.qubits,
    b = m.maxRationalBits,
    A = boundedComplexRational(b),
    scope = 'finite-horizon-adaptive-layout-deadline-Bellman-policy' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    id = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 256;
  if (
    !safe(n, 1, 24) ||
    !safe(q, 1, 32) ||
    !safe(r.maximumIterations, 1, 64) ||
    !safe(r.maximumSwaps, 0, 1000) ||
    !safe(r.maxBellmanStates, 1, 100000) ||
    !safe(r.maxAlternativeChecks, 1, 2_000_000) ||
    m.edges.length > (q * (q - 1)) / 2 ||
    m.initial.length < 1 ||
    m.initial.length > n
  )
    throw new RangeError('Invalid finite adaptive loop request');
  const H = r.maximumIterations,
    B = r.maximumSwaps,
    stateCount = (H + 1) * (B + 1) * n,
    alternativeCount = m.representatives.reduce(
      (s, rep) => s + rep.outcomes.reduce((a, o) => a + o.alternatives.length, 0),
      0,
    ),
    checks = H * (B + 1) * alternativeCount;
  if (stateCount > r.maxBellmanStates || checks > r.maxAlternativeChecks)
    return {
      status: 'dynamic-loop-adaptive-Bellman-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const validLayout = (x: readonly number[]) =>
      x.length === q && new Set(x).size === q && x.every((v) => safe(v, 0, q - 1)),
    edgeKey = (x: number, y: number) => Math.min(x, y) + ':' + Math.max(x, y),
    edges = new Set<string>();
  for (const [x, y] of m.edges) {
    if (!safe(x, 0, q - 1) || !safe(y, 0, q - 1) || x === y || edges.has(edgeKey(x, y)))
      throw new RangeError('Invalid graph edge');
    edges.add(edgeKey(x, y));
  }
  if (!validLayout(m.exitLayout)) throw new RangeError('Invalid common exit layout');
  const ids = new Map<string, number>();
  for (const [i, rep] of m.representatives.entries()) {
    if (
      !id(rep.id) ||
      ids.has(rep.id) ||
      !validLayout(rep.layout) ||
      !safe(rep.bodySwaps, 0, 1_000_000) ||
      rep.outcomes.length < 1 ||
      rep.outcomes.length > 16
    )
      throw new RangeError('Invalid adaptive representative');
    ids.set(rep.id, i);
  }
  const f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    zero = A.f(0n),
    one = A.f(1n),
    ser = serializeSignedRational,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  try {
    const initial = Array.from({ length: n }, () => zero),
      seen = new Set<string>();
    function prob(x: { numerator: string; denominator: string }) {
      const p = f(x);
      if (p.n < 0n || p.n > p.d) throw new RangeError('Invalid outcome probability');
      return p;
    }
    for (const x of m.initial) {
      const i = ids.get(x.representativeId);
      if (i === undefined || seen.has(x.representativeId))
        throw new RangeError('Invalid initial population');
      seen.add(x.representativeId);
      initial[i] = prob(x.probability);
    }
    if (cmp(initial.reduce(A.add, zero), one) !== 0n)
      throw new RangeError('Initial mass not normalized');
    let witnessedAlternatives = 0;
    const model = m.representatives.map((rep) => {
      let mass = zero;
      const outcomes = new Set<string>();
      const rows = rep.outcomes.map((o) => {
        if (
          !id(o.id) ||
          outcomes.has(o.id) ||
          !validLayout(o.bodyOutputLayout) ||
          !['continue', 'exit'].includes(o.disposition) ||
          o.alternatives.length < 1 ||
          o.alternatives.length > 16
        )
          throw new RangeError('Invalid adaptive outcome');
        outcomes.add(o.id);
        const probability = prob(o.probability);
        mass = A.add(mass, probability);
        const seen = new Set<string>();
        const alternatives = o.alternatives.map((a) => {
          if (
            !id(a.id) ||
            seen.has(a.id) ||
            a.repair.length > 2048 ||
            (a.nextRepresentativeId === null) !== (o.disposition === 'exit')
          )
            throw new RangeError('Invalid adaptive alternative disposition');
          seen.add(a.id);
          const next = a.nextRepresentativeId === null ? null : ids.get(a.nextRepresentativeId);
          if (next === undefined) throw new RangeError('Unknown next representative');
          let layout = [...o.bodyOutputLayout];
          for (const [x, y] of a.repair) {
            if (!edges.has(edgeKey(x, y))) throw new RangeError('Invalid adaptive repair edge');
            layout = layout.map((v) => (v === x ? y : v === y ? x : v));
          }
          const target = next === null ? m.exitLayout : m.representatives[next]!.layout;
          if (layout.some((v, i) => v !== target[i]))
            throw new RangeError('Adaptive repair does not reach declared layout');
          witnessedAlternatives++;
          return { next, cost: rep.bodySwaps + a.repair.length };
        });
        return { probability, alternatives };
      });
      if (cmp(mass, one) !== 0n) throw new RangeError('Outcome mass not normalized');
      return rows;
    });
    const values: SignedRational[][][] = [
        Array.from({ length: n }, () => Array.from({ length: B + 1 }, () => zero)),
      ],
      decisions: number[][][][] = [];
    for (let h = 1; h <= H; h++) {
      const table: SignedRational[][] = [],
        policy: number[][][] = [];
      for (let i = 0; i < n; i++) {
        const row: SignedRational[] = [],
          decision: number[][] = [];
        for (let budget = 0; budget <= B; budget++) {
          let total = zero;
          const selected = [];
          for (const o of model[i]!) {
            let best = zero,
              which = 0;
            for (const [k, a] of o.alternatives.entries()) {
              const value =
                a.cost > budget
                  ? zero
                  : a.next === null
                    ? one
                    : values[h - 1]![a.next]![budget - a.cost]!;
              if (cmp(value, best) > 0n) {
                best = value;
                which = k;
              }
            }
            total = A.add(total, A.mul(o.probability, best));
            selected.push(which);
          }
          row.push(total);
          decision.push(selected);
        }
        table.push(row);
        policy.push(decision);
      }
      values.push(table);
      decisions.push(policy);
    }
    const success = initial.reduce((z, p, i) => A.add(z, A.mul(p, values[H]![i]![B]!)), zero);
    return {
      status: 'certified-dynamic-loop-finite-horizon-adaptive-policy' as const,
      scope,
      certificate: {
        stateCount,
        alternativeChecks: checks,
        witnessedAlternatives,
        values: values.map((layer) => layer.map((row) => row.map(ser))),
        decisions,
        maximumJointSuccess: ser(success),
        nonstationaryAdaptiveOptimalityEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-adaptive-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
