import { exactBinary64Units } from '../utils/exact-binary64.js';
import { verifyDyadicLexicographicQubo } from './dyadic-lexicographic-qubo-calibration-replay.js';
import type {
  DyadicLexicographicQuboHostAdmissionRequest,
  certifyDyadicLexicographicQuboHostAdmission,
} from './dyadic-lexicographic-qubo-host-admission.js';
export type DyadicLexicographicQuboHostAdmissionReport = ReturnType<
  typeof certifyDyadicLexicographicQuboHostAdmission
>;
/** Verify reported rounded coefficients against adjacent representable
 * magnitudes and even-LSB midpoint rules, then independently audit all
 * exact-coefficient and fixed-order host response populations. */
export function verifyDyadicLexicographicQuboHostAdmission(
  input: DyadicLexicographicQuboHostAdmissionRequest,
  claimed: DyadicLexicographicQuboHostAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    l = r.calibration;
  if (
    !Number.isSafeInteger(r.maximumHostWork) ||
    r.maximumHostWork < 1 ||
    r.maximumHostWork > 100000000
  )
    throw new RangeError('Invalid host admission replay work cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDyadicLexicographicQubo(l, c.baseProof),
    base = c.baseProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(base, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentBaseReplay)
  )
    return mismatch('base exact dyadic calibration differs');
  const q = base.weightedQuboUnits,
    rounded = c.roundedQubo,
    N = base.states,
    work =
      N *
      (2 * (q.linear.length + q.couplings.length + 1) +
        l.criteria.reduce((sum, x) => sum + x.linear.length + x.couplings.length + 1, 0) +
        l.criteria.length +
        4);
  if (
    work > r.maximumHostWork ||
    rounded.linear.length !== q.linear.length ||
    rounded.couplings.length !== q.couplings.length
  )
    return mismatch('rounded model or replay work population differs');
  const abs = (x: bigint) => (x < 0n ? -x : x),
    view = new DataView(new ArrayBuffer(8));
  function nearest(exact: bigint, value: number) {
    if (!Number.isFinite(value)) return false;
    if (exact === 0n) return value === 0;
    if (value === 0 || exact < 0n !== value < 0) return false;
    const magnitude = Math.abs(value),
      target = abs(exact),
      candidate = exactBinary64Units(magnitude),
      distance = abs(candidate - target);
    view.setFloat64(0, magnitude);
    const bits = view.getBigUint64(0),
      even = (bits & 1n) === 0n;
    for (const neighborBits of [bits - 1n, bits + 1n]) {
      view.setBigUint64(0, neighborBits);
      const neighbor = view.getFloat64(0);
      if (!Number.isFinite(neighbor)) {
        // Overflow midpoint is halfway to the next power of two; odd maximum
        // significand ties round out of finite range.
        const previousBits = bits - 1n;
        view.setBigUint64(0, previousBits);
        const spacing = candidate - exactBinary64Units(view.getFloat64(0)),
          virtualNext = candidate + spacing;
        const other = abs(virtualNext - target);
        if (other < distance || (other === distance && !even)) return false;
        continue;
      }
      const other = abs(exactBinary64Units(neighbor) - target);
      if (other < distance || (other === distance && !even)) return false;
    }
    return true;
  }
  if (
    !nearest(BigInt(q.constant), rounded.constant) ||
    q.linear.some((x, i) => !nearest(BigInt(x), rounded.linear[i]!)) ||
    q.couplings.some(
      (x, i) =>
        x.i !== rounded.couplings[i]!.i ||
        x.j !== rounded.couplings[i]!.j ||
        !nearest(BigInt(x.coefficient), rounded.couplings[i]!.coefficient),
    )
  )
    return mismatch('rounded coefficients are not exact nearest-even images');
  const targets = base.lexicographicMinimumUnits.map(BigInt),
    eps = BigInt(base.declaredAdditiveToleranceUnits),
    exactValues: bigint[] = [],
    hostValues: bigint[] = [],
    prefix: boolean[] = [],
    full: boolean[] = [];
  for (let x = 0; x < N; x++) {
    const bits = Array.from({ length: l.variables }, (_, i) => (x >> i) & 1),
      terms = [
        rounded.constant,
        ...rounded.linear.filter((_, i) => bits[i] === 1),
        ...rounded.couplings
          .filter((e) => bits[e.i] === 1 && bits[e.j] === 1)
          .map((e) => e.coefficient),
      ],
      host = terms.reduce((sum, t) => sum + t, 0);
    if (!Number.isFinite(host)) return mismatch('host sequential energy overflow');
    exactValues.push(terms.reduce((sum, t) => sum + exactBinary64Units(t), 0n));
    hostValues.push(exactBinary64Units(host));
    const tuple = l.criteria.map(
      (v) =>
        exactBinary64Units(v.constant) +
        v.linear.reduce((sum, t, i) => sum + exactBinary64Units(t) * BigInt(bits[i]!), 0n) +
        v.couplings.reduce(
          (sum, t) => sum + exactBinary64Units(t.coefficient) * BigInt(bits[t.i]! * bits[t.j]!),
          0n,
        ),
    );
    prefix.push(tuple.slice(0, -1).every((e, i) => e === targets[i]));
    full.push(tuple.every((e, i) => e === targets[i]));
  }
  const minima = (values: bigint[], membership: boolean[]) => {
      const good = values.filter((_, i) => membership[i]),
        bad = values.filter((_, i) => !membership[i]);
      if (!good.length) throw new Error('independent exact lex population missing');
      const a = good.reduce((x, y) => (x < y ? x : y));
      return bad.length ? bad.reduce((x, y) => (x < y ? x : y)) - a : null;
    },
    audit = (values: bigint[]) => {
      const g = minima(values, prefix),
        h = minima(values, full);
      return {
        minimumEarlierPriorityViolationGapUnits: g === null ? null : String(g),
        minimumNonlexOptimalGapUnits: h === null ? null : String(h),
        earlierPrioritiesPreservedWithinTolerance: g === null || g > eps,
        everyToleranceResponseLexOptimal: h === null || h > eps,
      };
    },
    coefficientAudit = audit(exactValues),
    hostAudit = audit(hostValues),
    admission =
      coefficientAudit.earlierPrioritiesPreservedWithinTolerance &&
      hostAudit.earlierPrioritiesPreservedWithinTolerance
        ? 'earlier-priorities-preserved'
        : 'withhold-rounded-host-priority-guarantee';
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.coefficientAudit,
      c.hostAudit,
      c.admission,
      c.hostEvaluationOrder,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-dyadic-lexicographic-host-admission-audit',
      'exact-dyadic-lexicographic-rounded-coefficient-and-host-evaluation-admission',
      coefficientAudit,
      hostAudit,
      admission,
      'constant-then-linear-index-then-coupling-insertion-order',
      false,
    ])
  )
    return mismatch('rounded host priority admission or gap differs');
  return {
    status: 'verified-dyadic-lexicographic-host-admission-audit' as const,
    certificate: { coefficientAudit, hostAudit, admission, hardwareExecuted: false as const },
  };
}
