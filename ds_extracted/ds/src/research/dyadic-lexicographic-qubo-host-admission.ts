import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  certifyDyadicLexicographicQubo,
  type DyadicLexicographicQuboRequest,
} from './dyadic-lexicographic-qubo-calibration.js';
import { verifyDyadicLexicographicQubo } from './dyadic-lexicographic-qubo-calibration-replay.js';
export interface DyadicLexicographicQuboHostAdmissionRequest {
  readonly calibration: DyadicLexicographicQuboRequest;
  readonly maximumHostWork: number;
}
/** Audit actual rounded binary64 coefficients and one explicitly declared
 * host sequential evaluation order, without treating either as hardware. */
export function certifyDyadicLexicographicQuboHostAdmission(
  input: DyadicLexicographicQuboHostAdmissionRequest,
) {
  const r = structuredClone(input),
    l = r.calibration,
    scope = 'exact-dyadic-lexicographic-rounded-coefficient-and-host-evaluation-admission' as const;
  if (
    !Number.isSafeInteger(r.maximumHostWork) ||
    r.maximumHostWork < 1 ||
    r.maximumHostWork > 100000000
  )
    throw new RangeError('Invalid host replay work cap');
  const proof = certifyDyadicLexicographicQubo(l),
    replay = verifyDyadicLexicographicQubo(l, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'dyadic-host-base-proof-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    q = c.weightedQuboUnits,
    N = c.states,
    work =
      N *
      (2 * (q.linear.length + q.couplings.length + 1) +
        l.criteria.reduce((sum, x) => sum + x.linear.length + x.couplings.length + 1, 0) +
        l.criteria.length +
        4);
  if (work > r.maximumHostWork)
    return { status: 'dyadic-host-work-withheld' as const, scope, certificate: null };
  const round = (x: string) => roundExactBinary64Units(BigInt(x), 1n),
    constant = round(q.constant),
    linear = q.linear.map(round),
    couplings = q.couplings.map((x) => ({ ...x, coefficient: round(x.coefficient) }));
  if (
    constant === null ||
    linear.some((x) => x === null) ||
    couplings.some((x) => x.coefficient === null)
  )
    return {
      status: 'dyadic-host-coefficient-overflow-withheld' as const,
      scope,
      certificate: null,
    };
  const roundedQubo = {
      constant,
      linear: linear.map((x) => x!),
      couplings: couplings
        .filter((x) => x.coefficient !== 0)
        .map((x) => ({ ...x, coefficient: x.coefficient! })),
    },
    exactEnergies: bigint[] = [],
    hostEnergies: bigint[] = [],
    prefixOptimal: boolean[] = [],
    fullOptimal: boolean[] = [],
    target = c.lexicographicMinimumUnits.map(BigInt),
    eps = BigInt(c.declaredAdditiveToleranceUnits);
  for (let mask = 0; mask < N; mask++) {
    let exact = exactBinary64Units(roundedQubo.constant),
      host = roundedQubo.constant;
    for (const [i, v] of roundedQubo.linear.entries())
      if ((mask & (1 << i)) !== 0) {
        exact += exactBinary64Units(v);
        host += v;
      }
    for (const e of roundedQubo.couplings)
      if ((mask & (1 << e.i)) !== 0 && (mask & (1 << e.j)) !== 0) {
        exact += exactBinary64Units(e.coefficient);
        host += e.coefficient;
      }
    if (!Number.isFinite(host))
      return { status: 'dyadic-host-energy-overflow-withheld' as const, scope, certificate: null };
    const values = l.criteria.map(
      (x) =>
        exactBinary64Units(x.constant) +
        x.linear.reduce(
          (s, v, i) => s + ((mask & (1 << i)) !== 0 ? exactBinary64Units(v) : 0n),
          0n,
        ) +
        x.couplings.reduce(
          (s, e) =>
            s +
            ((mask & (1 << e.i)) !== 0 && (mask & (1 << e.j)) !== 0
              ? exactBinary64Units(e.coefficient)
              : 0n),
          0n,
        ),
    );
    exactEnergies.push(exact);
    hostEnergies.push(exactBinary64Units(host));
    prefixOptimal.push(values.slice(0, -1).every((x, i) => x === target[i]));
    fullOptimal.push(values.every((x, i) => x === target[i]));
  }
  const audit = (energies: bigint[]) => {
    let good: bigint | null = null,
      bad: bigint | null = null,
      bestFull: bigint | null = null,
      wrongFull: bigint | null = null;
    for (const [i, e] of energies.entries()) {
      if (prefixOptimal[i]) {
        if (good === null || e < good) good = e;
      } else if (bad === null || e < bad) bad = e;
      if (fullOptimal[i]) {
        if (bestFull === null || e < bestFull) bestFull = e;
      } else if (wrongFull === null || e < wrongFull) wrongFull = e;
    }
    if (good === null || bestFull === null) throw new Error('Exact prefix population invariant');
    const gap = bad === null ? null : bad - good,
      fullGap = wrongFull === null ? null : wrongFull - bestFull;
    return {
      minimumEarlierPriorityViolationGapUnits: gap === null ? null : String(gap),
      minimumNonlexOptimalGapUnits: fullGap === null ? null : String(fullGap),
      earlierPrioritiesPreservedWithinTolerance: gap === null || gap > eps,
      everyToleranceResponseLexOptimal: fullGap === null || fullGap > eps,
    };
  };
  const coefficientAudit = audit(exactEnergies),
    hostAudit = audit(hostEnergies),
    admitted =
      coefficientAudit.earlierPrioritiesPreservedWithinTolerance &&
      hostAudit.earlierPrioritiesPreservedWithinTolerance;
  return {
    status: 'certified-dyadic-lexicographic-host-admission-audit' as const,
    scope,
    certificate: {
      baseProof: proof,
      independentBaseReplay: replay,
      roundedQubo,
      coefficientAudit,
      hostAudit,
      admission: admitted
        ? ('earlier-priorities-preserved' as const)
        : ('withhold-rounded-host-priority-guarantee' as const),
      hostEvaluationOrder: 'constant-then-linear-index-then-coupling-insertion-order' as const,
      hardwareExecuted: false as const,
    },
  };
}
