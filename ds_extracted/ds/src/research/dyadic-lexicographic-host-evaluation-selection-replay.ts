import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import { verifyDyadicLexicographicQuboHostAdmission } from './dyadic-lexicographic-qubo-host-admission-replay.js';
import type {
  DyadicLexicographicHostEvaluationSelectionRequest,
  certifyDyadicLexicographicHostEvaluationSelection,
} from './dyadic-lexicographic-host-evaluation-selection.js';
export type DyadicLexicographicHostEvaluationSelectionReport = ReturnType<
  typeof certifyDyadicLexicographicHostEvaluationSelection
>;
/** Reconstruct every matched host energy using range-based pairwise
 * accumulation, compensated correction and exact single rounding, then
 * independently classify the lex-tuple response populations. */
export function verifyDyadicLexicographicHostEvaluationSelection(
  input: DyadicLexicographicHostEvaluationSelectionRequest,
  claimed: DyadicLexicographicHostEvaluationSelectionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumEvaluationWork) ||
    r.maximumEvaluationWork < 1 ||
    r.maximumEvaluationWork > 100000000
  )
    throw new RangeError('Invalid host evaluator replay work cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDyadicLexicographicQuboHostAdmission(r.host, c.hostAdmissionProof),
    host = c.hostAdmissionProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(host, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentHostAdmissionReplay)
  )
    return mismatch('actual rounded host admission proof differs');
  const q = host.roundedQubo,
    l = r.host.calibration,
    base = host.baseProof.certificate,
    N = base.states,
    work =
      N *
      (4 * (q.linear.length + q.couplings.length + 1) +
        l.criteria.reduce((s, x) => s + x.linear.length + x.couplings.length + 1, 0) +
        l.criteria.length +
        8),
    eps = BigInt(base.declaredAdditiveToleranceUnits),
    target = base.lexicographicMinimumUnits.map(BigInt),
    methods = [
      'sequential',
      'balanced-pairwise',
      'neumaier-compensated',
      'exact-dyadic-single-round',
    ] as const;
  if (work > r.maximumEvaluationWork) return mismatch('complete evaluator work cap exceeded');
  const energies = methods.map(() => [] as Array<bigint | null>),
    prefix: boolean[] = [],
    full: boolean[] = [];
  for (let mask = 0; mask < N; mask++) {
    const bits = Array.from({ length: l.variables }, (_, i) => (mask >> i) & 1);
    const terms = [q.constant];
    q.linear.forEach((x, i) => {
      if (bits[i] === 1) terms.push(x);
    });
    q.couplings.forEach((x) => {
      if (bits[x.i] === 1 && bits[x.j] === 1) terms.push(x.coefficient);
    });
    function balanced(start: number, end: number): number {
      const count = end - start;
      if (count === 0) return 0;
      if (count === 1) return terms[start]!;
      const pivot = start + Math.floor(count / 2);
      return balanced(start, pivot) + balanced(pivot, end);
    }
    let sequential = 0,
      correction = 0;
    for (const t of terms) {
      const prior = sequential;
      sequential += t;
      correction += Math.abs(prior) < Math.abs(t) ? t - sequential + prior : prior - sequential + t;
    }
    const calculated = [
      sequential,
      balanced(0, terms.length),
      sequential + correction,
      roundExactBinary64Units(
        terms.map(exactBinary64Units).reduce((a, b) => a + b, 0n),
        1n,
      ),
    ];
    for (const [i, x] of calculated.entries())
      energies[i]!.push(x === null || !Number.isFinite(x) ? null : exactBinary64Units(x));
    const tuple = l.criteria.map(
      (x) =>
        exactBinary64Units(x.constant) +
        x.linear.reduce((sum, t, i) => sum + exactBinary64Units(t) * BigInt(bits[i]!), 0n) +
        x.couplings.reduce(
          (sum, t) => sum + exactBinary64Units(t.coefficient) * BigInt(bits[t.i]! * bits[t.j]!),
          0n,
        ),
    );
    prefix.push(tuple.slice(0, -1).every((x, i) => x === target[i]));
    full.push(tuple.every((x, i) => x === target[i]));
  }
  const rows = methods.map((method, i) => {
    const values = energies[i]!;
    if (values.some((x) => x === null))
      return {
        method,
        status: 'overflow-withheld' as const,
        minimumEarlierPriorityViolationGapUnits: null,
        minimumNonlexOptimalGapUnits: null,
        earlierPrioritiesPreservedWithinTolerance: false,
        everyToleranceResponseLexOptimal: false,
      };
    const gap = (membership: boolean[]) => {
        const good = values.filter((_, i) => membership[i]).map((x) => x!),
          bad = values.filter((_, i) => !membership[i]).map((x) => x!);
        if (!good.length) throw new Error('Complete evaluator membership missing');
        const a = good.reduce((x, y) => (x <= y ? x : y));
        return bad.length ? bad.reduce((x, y) => (x <= y ? x : y)) - a : null;
      },
      a = gap(prefix),
      b = gap(full);
    return {
      method,
      status: 'evaluated' as const,
      minimumEarlierPriorityViolationGapUnits: a === null ? null : String(a),
      minimumNonlexOptimalGapUnits: b === null ? null : String(b),
      earlierPrioritiesPreservedWithinTolerance: a === null || a > eps,
      everyToleranceResponseLexOptimal: b === null || b > eps,
    };
  });
  const eligible = rows.filter(
      (x) =>
        v.certificate.coefficientAudit.earlierPrioritiesPreservedWithinTolerance &&
        x.earlierPrioritiesPreservedWithinTolerance,
    ),
    selected = eligible.find((x) => x.everyToleranceResponseLexOptimal) ?? eligible[0];
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.rows,
      c.selectedMethod,
      c.earlierPriorityAdmissionEstablished,
      c.allToleranceResponsesLexOptimalForSelectedMethod,
      c.actualSchedulerEvaluatorChanged,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-matched-lexicographic-host-evaluator-selection',
      'matched-rounded-QUBO-classical-energy-evaluator-selection',
      rows,
      selected?.method ?? null,
      selected !== undefined,
      selected?.everyToleranceResponseLexOptimal ?? false,
      false,
      false,
    ])
  )
    return mismatch('matched evaluator selection or tolerance gaps differ');
  return {
    status: 'verified-matched-lexicographic-host-evaluator-selection' as const,
    certificate: {
      selectedMethod: selected?.method ?? null,
      earlierPriorityAdmissionEstablished: selected !== undefined,
      hardwareExecuted: false as const,
    },
  };
}
