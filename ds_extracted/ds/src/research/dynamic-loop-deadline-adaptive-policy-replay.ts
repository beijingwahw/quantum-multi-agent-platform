import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  DynamicLoopDeadlineAdaptivePolicyRequest,
  certifyDynamicLoopDeadlineAdaptivePolicy,
} from './dynamic-loop-deadline-adaptive-policy.js';
export type DynamicLoopDeadlineAdaptivePolicyReport = ReturnType<
  typeof certifyDynamicLoopDeadlineAdaptivePolicy
>;
/** Independently replay every physical repair and the complete Bellman
 * value table. At each state/outcome, selected repair must attain the
 * claimed value and dominate every alternative (first index breaks ties).
 * This proves finite-horizon optimality without calling the optimizer. */
export function verifyDynamicLoopDeadlineAdaptivePolicy(
  input: DynamicLoopDeadlineAdaptivePolicyRequest,
  claimed: DynamicLoopDeadlineAdaptivePolicyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.model,
    n = m.representatives.length,
    q = m.qubits,
    b = m.maxRationalBits,
    A = boundedComplexRational(b),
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
    throw new RangeError('Invalid adaptive loop replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    H = r.maximumIterations,
    B = r.maximumSwaps,
    stateCount = (H + 1) * (B + 1) * n,
    alternativeCount = m.representatives.reduce(
      (s, x) => s + x.outcomes.reduce((a, o) => a + o.alternatives.length, 0),
      0,
    ),
    checks = H * (B + 1) * alternativeCount;
  if (
    stateCount > r.maxBellmanStates ||
    checks > r.maxAlternativeChecks ||
    c.stateCount !== stateCount ||
    c.alternativeChecks !== checks ||
    c.values.length !== H + 1 ||
    c.decisions.length !== H ||
    c.values.some((layer) => layer.length !== n || layer.some((row) => row.length !== B + 1)) ||
    c.decisions.some((layer) => layer.length !== n || layer.some((row) => row.length !== B + 1))
  )
    return mismatch('complete bounded Bellman population differs');
  const validLayout = (x: readonly number[]) =>
      x.length === q && new Set(x).size === q && x.every((v) => safe(v, 0, q - 1)),
    key = (x: number, y: number) => JSON.stringify(x < y ? [x, y] : [y, x]),
    edges = new Set<string>();
  for (const [x, y] of m.edges) {
    if (!safe(x, 0, q - 1) || !safe(y, 0, q - 1) || x === y || edges.has(key(x, y)))
      throw new RangeError('Invalid graph edge');
    edges.add(key(x, y));
  }
  if (!validLayout(m.exitLayout)) throw new RangeError('Invalid exit layout');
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
      throw new RangeError('Invalid representative');
    ids.set(rep.id, i);
  }
  const zero = A.f(0n),
    one = A.f(1n),
    ser = serializeSignedRational,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const prob = (x: { numerator: string; denominator: string }) => {
    const v = parseExactProbabilityFraction(x.numerator, x.denominator, b);
    return A.f(v.p, v.q);
  };
  try {
    const values = c.values.map((layer) => layer.map((row) => row.map(prob)));
    if (values[0]!.some((row) => row.some((x) => x.n !== 0n)))
      return mismatch('zero-horizon boundary differs');
    const initial = Array.from({ length: n }, () => zero),
      initSet = new Set<string>();
    for (const entry of m.initial) {
      const i = ids.get(entry.representativeId);
      if (i === undefined || initSet.has(entry.representativeId))
        throw new RangeError('Invalid initial representative');
      initSet.add(entry.representativeId);
      initial[i] = prob(entry.probability);
    }
    if (cmp(initial.reduce(A.add, zero), one) !== 0n)
      throw new RangeError('Initial mass not normalized');
    let witnessed = 0;
    const kernel = m.representatives.map((rep) => {
      let mass = zero;
      const outcomeIds = new Set<string>();
      const outcomes = rep.outcomes.map((o) => {
        if (
          !id(o.id) ||
          outcomeIds.has(o.id) ||
          !validLayout(o.bodyOutputLayout) ||
          !['continue', 'exit'].includes(o.disposition) ||
          o.alternatives.length < 1 ||
          o.alternatives.length > 16
        )
          throw new RangeError('Invalid adaptive outcome');
        outcomeIds.add(o.id);
        const weight = prob(o.probability);
        mass = A.add(mass, weight);
        const altIds = new Set<string>();
        const options = o.alternatives.map((a) => {
          if (
            !id(a.id) ||
            altIds.has(a.id) ||
            a.repair.length > 2048 ||
            (a.nextRepresentativeId === null) !== (o.disposition === 'exit')
          )
            throw new RangeError('Invalid adaptive repair disposition');
          altIds.add(a.id);
          const next = a.nextRepresentativeId === null ? null : ids.get(a.nextRepresentativeId);
          if (next === undefined) throw new RangeError('Unknown next layout');
          const layout = [...o.bodyOutputLayout];
          for (const [x, y] of a.repair) {
            if (!edges.has(key(x, y))) throw new RangeError('Invalid repair edge');
            const a = layout.indexOf(x),
              b = layout.indexOf(y);
            [layout[a], layout[b]] = [layout[b]!, layout[a]!];
          }
          const target = next === null ? m.exitLayout : m.representatives[next]!.layout;
          if (layout.some((v, i) => v !== target[i]))
            throw new RangeError('Repair does not reach declared layout');
          witnessed++;
          return { next, cost: rep.bodySwaps + a.repair.length };
        });
        return { weight, options };
      });
      if (cmp(mass, one) !== 0n) throw new RangeError('Outcome mass not normalized');
      return outcomes;
    });
    if (c.witnessedAlternatives !== witnessed)
      return mismatch('complete repair population differs');
    for (let h = 1; h <= H; h++)
      for (let i = 0; i < n; i++)
        for (let budget = 0; budget <= B; budget++) {
          const selections = c.decisions[h - 1]![i]![budget]!,
            outcomes = kernel[i]!;
          if (selections.length !== outcomes.length)
            return mismatch('Bellman outcome decision count differs');
          let total = zero;
          for (const [j, outcome] of outcomes.entries()) {
            const a = selections[j]!;
            if (!safe(a, 0, outcome.options.length - 1)) return mismatch('invalid chosen action');
            const val = (x: (typeof outcome.options)[number]) =>
                x.cost > budget
                  ? zero
                  : x.next === null
                    ? one
                    : values[h - 1]![x.next]![budget - x.cost]!,
              chosen = val(outcome.options[a]!);
            for (const [k, option] of outcome.options.entries()) {
              const other = val(option),
                order = cmp(other, chosen);
              if (order > 0n || (order === 0n && k < a))
                return mismatch('chosen repair fails Bellman optimality or tie');
            }
            total = A.add(total, A.mul(outcome.weight, chosen));
          }
          if (cmp(total, values[h]![i]![budget]!) !== 0n)
            return mismatch('Bellman weighted value differs');
        }
    const success = initial.reduce((s, x, i) => A.add(s, A.mul(x, values[H]![i]![B]!)), zero);
    if (
      JSON.stringify([
        c.maximumJointSuccess,
        c.nonstationaryAdaptiveOptimalityEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([ser(success), true, false])
    )
      return mismatch('initial adaptive optimum or scope differs');
    return {
      status: 'verified-dynamic-loop-finite-horizon-adaptive-policy' as const,
      certificate: {
        maximumJointSuccess: ser(success),
        nonstationaryAdaptiveOptimalityEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-adaptive-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
