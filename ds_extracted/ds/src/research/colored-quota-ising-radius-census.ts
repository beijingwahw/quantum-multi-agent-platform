import { exactBinary64Units } from '../utils/exact-binary64.js';
import { isValidAssignment } from '../core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { certifyRoundedColoredQuotaIsing } from './rounded-colored-quota-ising.js';
import type { ColoredQuotaIsingRobustnessRequest } from './colored-quota-ising-robustness.js';

export interface ColoredQuotaIsingRadiusCensusRequest extends ColoredQuotaIsingRobustnessRequest {
  readonly maxCensusStates: number;
  readonly maxCensusWork: number;
}

/** Exact finite perturbation radius against one fixed certified optimal
 * reference bitstring. All nominal-zero couplers are perturbable too.
 * Unlike the uniform envelope, use exact rounded bad/reference energy gaps
 * and their actual spin-feature cut sizes. Not a global multi-reference radius. */
export function certifyColoredQuotaIsingRadiusCensus(input: ColoredQuotaIsingRadiusCensusRequest) {
  const r = structuredClone(input);
  if (!Number.isFinite(r.declaredUniformRadius) || r.declaredUniformRadius < 0)
    throw new RangeError('Invalid declared quota radius census');
  if (
    !Number.isSafeInteger(r.maxCensusStates) ||
    r.maxCensusStates < 1 ||
    r.maxCensusStates > 1048576 ||
    !Number.isSafeInteger(r.maxCensusWork) ||
    r.maxCensusWork < 1 ||
    r.maxCensusWork > 20000000
  )
    throw new RangeError('Invalid bounded quota radius census work');
  const scaled = certifyRoundedColoredQuotaIsing(r);
  const scope =
    'exact-rounded-ising-uniform-box-single-fixed-reference-census-not-global-radius-or-hardware' as const;
  if (scaled.model === null) return { status: scaled.status, scope, model: null, proof: null };
  const model = scaled.model,
    proof = scaled.proof,
    n = model.variables,
    p = r.problem;
  const agents = p.agentIds.length,
    tasks = p.taskIds.length,
    states = 2 ** n;
  const workPerState =
    n +
    model.j.length +
    model.baseVariables +
    r.quotas.length +
    model.slack.reduce((s, q) => s + q.terms.length, 0) +
    p.couplings.size +
    tasks +
    1;
  if (n > 20 || states > r.maxCensusStates || states * workPerState > r.maxCensusWork)
    return { status: 'census-budget-exhausted' as const, scope, model: null, proof: null };
  const h = model.h.map(exactBinary64Units),
    j = model.j.map((e) => ({ ...e, value: exactBinary64Units(e.value) })),
    offset = exactBinary64Units(model.offset);
  const score = exactQpuWelfareModel(p),
    target = BigInt(proof.exactOptimumWelfareNumerator);
  const color = new Map(r.quotas.map((q, i) => [q.color, i]));
  const referenceMask = proof.exactOptimumWitnessBits.reduce((s, v, i) => s | (v << i), 0);
  const bit = (mask: number, i: number) => (mask >> i) & 1;
  const energy = (mask: number) => {
    let value = offset;
    for (const [i, v] of h.entries()) value += v * BigInt(1 - 2 * bit(mask, i));
    for (const e of j) value += e.value * BigInt(1 - 2 * (bit(mask, e.left) ^ bit(mask, e.right)));
    return value;
  };
  const good = (mask: number) => {
    const assignment = Array.from({ length: tasks }, (_, t) => {
      let selected = -1;
      for (let a = 0; a < agents; a++)
        if (bit(mask, t * agents + a) === 1) {
          if (selected !== -1) return -1;
          selected = a;
        }
      return selected;
    });
    if (!isValidAssignment(p, assignment) || score.score(assignment) !== target) return false;
    const counts = Array<number>(r.quotas.length).fill(0);
    for (const [t, a] of assignment.entries()) {
      const e = r.labels[t]![a];
      if (e) counts[color.get(e.color)!]! += e.units;
    }
    return model.slack.every(
      (q, i) =>
        counts[i]! >= q.minimumUnits &&
        counts[i]! - q.minimumUnits ===
          q.terms.reduce((s, e) => s + e.weight * bit(mask, e.index), 0),
    );
  };
  if (!good(referenceMask))
    throw new Error(
      'Quota radius fixed reference must be strict feasible optimum with consistent slack',
    );
  const referenceEnergy = energy(referenceMask);
  let limit: { gap: bigint; divisor: bigint; mask: number } | null = null,
    goodStates = 0,
    badStates = 0;
  for (let mask = 0; mask < states; mask++) {
    if (good(mask)) {
      goodStates++;
      continue;
    }
    badStates++;
    let distance = 0,
      x = mask ^ referenceMask;
    while (x !== 0) {
      distance++;
      x &= x - 1;
    }
    const divisor = 2n * BigInt(distance * (1 + n - distance)),
      gap = energy(mask) - referenceEnergy;
    if (gap <= 0n || divisor <= 0n)
      throw new Error('Rounded quota radius census contradicts nominal strict ordering proof');
    if (limit === null || gap * limit.divisor < limit.gap * divisor) limit = { gap, divisor, mask };
  }
  if (limit === null) throw new Error('Missing bad-state census witness');
  const limiting = limit;
  const requested = exactBinary64Units(r.declaredUniformRadius);
  const margin = limit.gap - requested * limit.divisor;
  return {
    status: margin > 0n ? ('certified' as const) : ('declared-radius-not-certified' as const),
    scope,
    model: margin > 0n ? model : null,
    proof: {
      sourceRoundedModelDigest: model.digest,
      statesVisited: states,
      work: states * workPerState,
      goodStates,
      badStates,
      fixedReferenceBits: [...proof.exactOptimumWitnessBits],
      limitingBadBits: Array.from({ length: n }, (_, i) => bit(limiting.mask, i)),
      openRadiusCeiling: {
        numerator: limit.gap.toString(),
        denominator: limit.divisor.toString(),
        exponent2: -1074 as const,
      },
      requestedRadiusNumerator: requested.toString(),
      strictComparisonMarginNumerator: margin.toString(),
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
