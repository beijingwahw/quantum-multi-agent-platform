import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  certifyDyadicLexicographicQuboHostAdmission,
  type DyadicLexicographicQuboHostAdmissionRequest,
} from './dyadic-lexicographic-qubo-host-admission.js';
import { verifyDyadicLexicographicQuboHostAdmission } from './dyadic-lexicographic-qubo-host-admission-replay.js';
export interface DyadicLexicographicHostEvaluationSelectionRequest {
  readonly host: DyadicLexicographicQuboHostAdmissionRequest;
  readonly maximumEvaluationWork: number;
}
/** Compare explicit classical evaluation implementations on the same
 * rounded coefficient model. Exact single rounding may repair a summation
 * cancellation, but it cannot fix an already-invalid coefficient model. */
export function certifyDyadicLexicographicHostEvaluationSelection(
  input: DyadicLexicographicHostEvaluationSelectionRequest,
) {
  const r = structuredClone(input),
    scope = 'matched-rounded-QUBO-classical-energy-evaluator-selection' as const;
  if (
    !Number.isSafeInteger(r.maximumEvaluationWork) ||
    r.maximumEvaluationWork < 1 ||
    r.maximumEvaluationWork > 100000000
  )
    throw new RangeError('Invalid evaluator selection work cap');
  const proof = certifyDyadicLexicographicQuboHostAdmission(r.host),
    replay = verifyDyadicLexicographicQuboHostAdmission(r.host, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'dyadic-evaluator-host-proof-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    l = r.host.calibration,
    q = c.roundedQubo,
    base = c.baseProof.certificate,
    N = base.states,
    work =
      N *
      (4 * (q.linear.length + q.couplings.length + 1) +
        l.criteria.reduce((s, x) => s + x.linear.length + x.couplings.length + 1, 0) +
        l.criteria.length +
        8);
  if (work > r.maximumEvaluationWork)
    return { status: 'dyadic-evaluator-work-withheld' as const, scope, certificate: null };
  const eps = BigInt(base.declaredAdditiveToleranceUnits),
    target = base.lexicographicMinimumUnits.map(BigInt),
    methods = [
      'sequential',
      'balanced-pairwise',
      'neumaier-compensated',
      'exact-dyadic-single-round',
    ] as const;
  function pairwise(terms: number[]): number {
    if (terms.length === 0) return 0;
    if (terms.length === 1) return terms[0]!;
    const k = Math.floor(terms.length / 2);
    return pairwise(terms.slice(0, k)) + pairwise(terms.slice(k));
  }
  function neumaier(terms: number[]) {
    let sum = 0,
      compensation = 0;
    for (const x of terms) {
      const t = sum + x;
      compensation += Math.abs(sum) >= Math.abs(x) ? sum - t + x : x - t + sum;
      sum = t;
    }
    return sum + compensation;
  }
  const values = methods.map(() => [] as Array<bigint | null>),
    prefix: boolean[] = [],
    full: boolean[] = [];
  for (let x = 0; x < N; x++) {
    const terms = [
        q.constant,
        ...q.linear.filter((_, i) => (x & (1 << i)) !== 0),
        ...q.couplings
          .filter((e) => (x & (1 << e.i)) !== 0 && (x & (1 << e.j)) !== 0)
          .map((e) => e.coefficient),
      ],
      exact = terms.reduce((s, v) => s + exactBinary64Units(v), 0n),
      energies = [
        terms.reduce((s, v) => s + v, 0),
        pairwise(terms),
        neumaier(terms),
        roundExactBinary64Units(exact, 1n),
      ];
    for (const [i, e] of energies.entries())
      values[i]!.push(e === null || !Number.isFinite(e) ? null : exactBinary64Units(e));
    const tuple = l.criteria.map(
      (c) =>
        exactBinary64Units(c.constant) +
        c.linear.reduce((s, v, i) => s + ((x & (1 << i)) !== 0 ? exactBinary64Units(v) : 0n), 0n) +
        c.couplings.reduce(
          (s, v) =>
            s +
            ((x & (1 << v.i)) !== 0 && (x & (1 << v.j)) !== 0
              ? exactBinary64Units(v.coefficient)
              : 0n),
          0n,
        ),
    );
    prefix.push(tuple.slice(0, -1).every((v, i) => v === target[i]));
    full.push(tuple.every((v, i) => v === target[i]));
  }
  const rows = methods.map((method, i) => {
    const energies = values[i]!;
    if (energies.some((x) => x === null))
      return {
        method,
        status: 'overflow-withheld' as const,
        minimumEarlierPriorityViolationGapUnits: null,
        minimumNonlexOptimalGapUnits: null,
        earlierPrioritiesPreservedWithinTolerance: false,
        everyToleranceResponseLexOptimal: false,
      };
    const gap = (membership: boolean[]) => {
        let good: bigint | null = null,
          bad: bigint | null = null;
        for (const [j, x] of energies.entries()) {
          const v = x!;
          if (membership[j]) {
            if (good === null || v < good) good = v;
          } else if (bad === null || v < bad) bad = v;
        }
        if (good === null) throw new Error('Complete exact priority membership invariant');
        return bad === null ? null : bad - good;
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
        c.coefficientAudit.earlierPrioritiesPreservedWithinTolerance &&
        x.earlierPrioritiesPreservedWithinTolerance,
    ),
    selected = eligible.find((x) => x.everyToleranceResponseLexOptimal) ?? eligible[0];
  return {
    status: 'certified-matched-lexicographic-host-evaluator-selection' as const,
    scope,
    certificate: {
      hostAdmissionProof: proof,
      independentHostAdmissionReplay: replay,
      rows,
      selectedMethod: selected?.method ?? null,
      earlierPriorityAdmissionEstablished: selected !== undefined,
      allToleranceResponsesLexOptimalForSelectedMethod:
        selected?.everyToleranceResponseLexOptimal ?? false,
      actualSchedulerEvaluatorChanged: false as const,
      hardwareExecuted: false as const,
    },
  };
}
