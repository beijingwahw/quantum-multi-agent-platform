import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { certifyFiniteDependenceRobustCollapseBound } from './finite-dependence-robust-collapse-bound.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteRiskAwareBlockAllocationRequest {
  readonly logicalQubits: number;
  readonly processors: ReadonlyArray<{ readonly id: string; readonly capacity: number }>;
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly qubits: readonly number[];
    readonly collapseThreshold: number;
    readonly options: ReadonlyArray<{
      readonly id: string;
      readonly processorId: string;
      readonly distance: number;
      readonly qubitFailureUpperBounds: readonly Fraction[];
      readonly aggregateErrorUpperBound: Fraction;
    }>;
  }>;
  readonly circuitCollapseThreshold: number;
  readonly circuitRiskBudget: Fraction;
  readonly aggregateErrorBudget: Fraction;
  readonly maxIntegerBits: number;
  readonly maxCombinations: number;
}
/** Bounded exact static fixed-block ERA-DQC allocation (arXiv:2612.42282
 * §VII). Every declared block option has resource footprint (k+1)d² and
 * separately declared aggregate circuit-error contribution and logical
 * failure marginal bounds. Exhaust all options subject to per-processor
 * capacity, aggregate error, and dependence-robust collapse union. */
export function optimizeFiniteRiskAwareBlockAllocation(
  input: FiniteRiskAwareBlockAllocationRequest,
) {
  const r = structuredClone(input),
    n = r.logicalQubits,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.maxCombinations, 1, 65536) ||
    !safe(r.processors.length, 1, 16) ||
    !safe(r.blocks.length, 1, n)
  )
    throw new RangeError('Invalid finite allocation bounds');
  const caps = new Map<string, number>();
  for (const x of r.processors) {
    if (!label(x.id) || caps.has(x.id) || !safe(x.capacity, 1, 1_000_000_000))
      throw new RangeError('Invalid processor');
    caps.set(x.id, x.capacity);
  }
  const partition = new Set<number>(),
    blockIds = new Set<string>();
  let combinations = 1n;
  for (const block of r.blocks) {
    if (
      !label(block.id) ||
      blockIds.has(block.id) ||
      !safe(block.qubits.length, 1, n) ||
      !safe(block.collapseThreshold, 1, block.qubits.length) ||
      !safe(block.options.length, 1, 32)
    )
      throw new RangeError('Invalid allocation block');
    blockIds.add(block.id);
    for (const q of block.qubits) {
      if (!safe(q, 0, n - 1) || partition.has(q))
        throw new RangeError('Overlapping or invalid qubit');
      partition.add(q);
    }
    const ids = new Set<string>();
    for (const option of block.options) {
      if (
        !label(option.id) ||
        ids.has(option.id) ||
        !caps.has(option.processorId) ||
        !safe(option.distance, 1, 128) ||
        option.qubitFailureUpperBounds.length !== block.qubits.length
      )
        throw new RangeError('Invalid allocation option');
      ids.add(option.id);
    }
    combinations *= BigInt(block.options.length);
  }
  if (partition.size !== n) throw new RangeError('Incomplete allocation partition');
  const scope = 'bounded-exact-fixed-block-placement-encoding-menu-risk-aware-allocation' as const;
  if (combinations > BigInt(r.maxCombinations))
    return { status: 'allocation-combination-budget-exhausted' as const, scope, certificate: null };
  const containment =
    r.blocks.reduce((s, x) => s + x.collapseThreshold - 1, 0) < r.circuitCollapseThreshold;
  if (!containment)
    return {
      status: 'allocation-collapse-containment-withheld' as const,
      scope,
      certificate: null,
    };
  const p = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, b),
    riskTarget = p(r.circuitRiskBudget),
    errorTarget = p(r.aggregateErrorBudget),
    zero = exactProbability(0n, 1n, b);
  const gcd = (a: bigint, d: bigint) => {
    while (d !== 0n) {
      const t = a % d;
      a = d;
      d = t;
    }
    return a;
  };
  type Sum = { p: bigint; q: bigint };
  function plus(a: Sum, c: ExactProbability): Sum {
    let num = a.p * c.q + c.p * a.q,
      den = a.q * c.q;
    const g = gcd(num, den);
    num /= g;
    den /= g;
    if (den.toString(2).length > b) throw new RangeError('Allocation sum integer budget exceeded');
    return { p: num, q: den };
  }
  try {
    type MenuOption = {
      id: string;
      processorId: string;
      distance: number;
      footprint: number;
      risk: ExactProbability;
      error: ExactProbability;
      proof: ReturnType<typeof certifyFiniteDependenceRobustCollapseBound>;
    };
    const menus: MenuOption[][] = [];
    for (const block of r.blocks) {
      const row: MenuOption[] = [];
      for (const option of [...block.options].sort((a, c) =>
        a.id < c.id ? -1 : a.id > c.id ? 1 : 0,
      )) {
        const proof = certifyFiniteDependenceRobustCollapseBound({
          qubitFailureUpperBounds: option.qubitFailureUpperBounds,
          collapseThreshold: block.collapseThreshold,
          maxIntegerBits: b,
        });
        if (!proof.certificate)
          return { status: 'allocation-local-risk-withheld' as const, scope, certificate: null };
        row.push({
          id: option.id,
          processorId: option.processorId,
          distance: option.distance,
          footprint: (block.qubits.length + 1) * option.distance ** 2,
          risk: p(proof.certificate.robustBound),
          error: p(option.aggregateErrorUpperBound),
          proof,
        });
      }
      menus.push(row);
    }
    const loads = new Map(r.processors.map((x) => [x.id, 0])),
      chosen: number[] = [],
      state: {
        best: null | {
          optionIds: string[];
          physicalQubits: number;
          loads: Array<{ processorId: string; physicalQubits: number }>;
          aggregateError: Fraction;
          collapseUnionBound: Fraction;
        };
        evaluated: number;
        feasible: number;
      } = { best: null, evaluated: 0, feasible: 0 };
    function search(i: number, total: number, risk: Sum, error: Sum) {
      if (i === menus.length) {
        state.evaluated++;
        if (
          risk.p * riskTarget.q > riskTarget.p * risk.q ||
          error.p * errorTarget.q > errorTarget.p * error.q ||
          [...loads].some(([id, x]) => x > caps.get(id)!)
        )
          return;
        state.feasible++;
        if (state.best !== null && total >= state.best.physicalQubits) return;
        state.best = {
          optionIds: chosen.map((x, j) => menus[j]![x]!.id),
          physicalQubits: total,
          loads: r.processors.map((x) => ({ processorId: x.id, physicalQubits: loads.get(x.id)! })),
          aggregateError: serializeExactProbability(exactProbability(error.p, error.q, b)),
          collapseUnionBound: serializeExactProbability(exactProbability(risk.p, risk.q, b)),
        };
        return;
      }
      for (const [j, x] of menus[i]!.entries()) {
        chosen.push(j);
        loads.set(x.processorId, loads.get(x.processorId)! + x.footprint);
        search(i + 1, total + x.footprint, plus(risk, x.risk), plus(error, x.error));
        loads.set(x.processorId, loads.get(x.processorId)! - x.footprint);
        chosen.pop();
      }
    }
    search(0, 0, zero, zero);
    if (state.evaluated !== Number(combinations)) throw new Error('Incomplete allocation census');
    const localProofs = menus.map((row) =>
      row.map((x) => ({ optionId: x.id, footprint: x.footprint, proof: x.proof })),
    );
    return {
      status:
        state.best === null
          ? ('certified-no-feasible-allocation-in-menu' as const)
          : ('certified-optimal-risk-aware-allocation-in-menu' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, localProofs, state.best, state.evaluated, state.feasible]))
          .digest('hex'),
        localProofs,
        combinationsEvaluated: state.evaluated,
        feasibleCombinations: state.feasible,
        selected: state.best,
        fixedPartitionAndDeclaredOptionMenuOnly: true as const,
        arbitraryFailureDependenceCovered: true as const,
        realHardwareErrorModelEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return { status: 'allocation-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
