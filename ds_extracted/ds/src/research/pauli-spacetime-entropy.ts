export interface PauliSpacetimeEntropyRequest {
  readonly orderedQubits: readonly string[];
  readonly stages: ReadonlyArray<{
    readonly id: string;
    readonly outcomes: ReadonlyArray<{ readonly pauli: string; readonly weight: number | string }>;
  }>;
  /** Required for multiple stages; a single stage may already be a declared
   * joint multi-qubit error channel. No independence is inferred. */
  readonly independentStages?: boolean;
  readonly maxCompositionPairs: number;
  readonly maxIntegerBits: number;
}
const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
const letters = ['I', 'X', 'Z', 'Y'] as const;
function encode(pauli: string): number {
  let key = 0;
  for (let i = 0; i < pauli.length; i++)
    key |= letters.indexOf(pauli[i] as (typeof letters)[number]) << (2 * i);
  return key;
}
function decode(key: number, n: number): string {
  return Array.from({ length: n }, (_, i) => letters[(key >>> (2 * i)) & 3]!).join('');
}
function log2Big(x: bigint): number {
  if (x <= 0n) throw new RangeError('Positive entropy mass required');
  const bits = x.toString(2).length;
  const shift = Math.max(0, bits - 53);
  return Math.log2(Number(x >> BigInt(shift))) + shift;
}
/** Exact declared Pauli Choi spectrum and numerical entropies. In the
 * maximally mixed independent-environment channel example of
 * arXiv:2612.45413v1 Appendix E.1 the asymptotic spacetime entropy of the
 * input given the output equals the Choi conditional von Neumann entropy.
 * This special case is not a solver for general spacetime entropies.
 */
export function evaluatePauliSpacetimeEntropy(request: PauliSpacetimeEntropyRequest) {
  const n = request.orderedQubits.length,
    bits = request.maxIntegerBits;
  if (
    !int(n, 1, 8) ||
    new Set(request.orderedQubits).size !== n ||
    request.orderedQubits.some((q) => typeof q !== 'string' || !q.trim()) ||
    !int(request.stages.length, 1, 32) ||
    !int(request.maxCompositionPairs, 1, 2_000_000) ||
    !int(bits, 1, 4096)
  )
    throw new RangeError('Invalid bounded Pauli entropy model');
  if (request.stages.length > 1 && request.independentStages !== true)
    throw new RangeError(
      'Sequential Pauli composition requires a declared independent-stage channel law',
    );
  const checked = (x: bigint) => {
    if (x < 0n || x.toString(2).length > bits)
      throw new RangeError('Pauli entropy integer budget exceeded');
    return x;
  };
  const parse = (v: number | string) => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('Invalid Pauli weight');
      return checked(BigInt(v));
    }
    if (typeof v !== 'string' || v.length > Math.ceil(bits / 3) + 1 || !/^(0|[1-9][0-9]*)$/.test(v))
      throw new RangeError('Invalid Pauli weight');
    return checked(BigInt(v));
  };
  const ids = new Set<string>();
  const stages = request.stages.map((stage) => {
    if (!stage.id || ids.has(stage.id) || !int(stage.outcomes.length, 1, 4096))
      throw new RangeError('Invalid Pauli stage');
    ids.add(stage.id);
    const distribution = new Map<number, bigint>();
    for (const outcome of stage.outcomes) {
      if (outcome.pauli.length !== n || /[^IXYZ]/.test(outcome.pauli))
        throw new RangeError('Invalid Pauli string');
      const weight = parse(outcome.weight),
        key = encode(outcome.pauli);
      if (weight > 0n) distribution.set(key, checked((distribution.get(key) ?? 0n) + weight));
    }
    const total = checked([...distribution.values()].reduce((a, b) => a + b, 0n));
    if (total === 0n) throw new RangeError('Empty Pauli stage');
    return { id: stage.id, distribution, total };
  });
  let current = new Map<number, bigint>([[0, 1n]]),
    total = 1n,
    pairs = 0,
    completed = 0;
  for (const stage of stages) {
    if (current.size * stage.distribution.size > request.maxCompositionPairs - pairs) {
      return {
        status: 'composition-budget-exhausted' as const,
        completedStages: completed,
        compositionPairs: pairs,
        spectrum: null,
        implicitZeroEigenvalues: null,
        entropies: null,
        maximallyMixedEntanglementFidelity: null,
        averageGateFidelity: null,
        scope: 'declared-pauli-channel-maximally-mixed-input-choi-special-case' as const,
      };
    }
    const next = new Map<number, bigint>();
    total = checked(total * stage.total);
    for (const [a, p] of current)
      for (const [b, q] of stage.distribution) {
        const key = a ^ b;
        next.set(key, checked((next.get(key) ?? 0n) + p * q));
        pairs++;
      }
    if ([...next.values()].reduce((a, b) => a + b, 0n) !== total)
      throw new Error('Pauli convolution mass invariant');
    current = next;
    completed++;
  }
  const pmax = [...current.values()].reduce((a, b) => (a > b ? a : b), 0n);
  const identity = current.get(0) ?? 0n,
    d = 1n << BigInt(n),
    logTotal = log2Big(total);
  let shannon = 0,
    sqrtSum = 0;
  for (const weight of current.values()) {
    const logp = log2Big(weight) - logTotal;
    const p = 2 ** logp;
    if (p > 0) shannon -= p * logp;
    sqrtSum += 2 ** (logp / 2);
  }
  const conditional = shannon - n;
  const conditionalMin = logTotal - log2Big(pmax) - n;
  const conditionalMax = 2 * Math.log2(sqrtSum) - n;
  const oracle = (num: bigint, den: bigint) => ({
    numerator: num.toString(),
    denominator: den.toString(),
  });
  return {
    status: 'evaluated' as const,
    completedStages: completed,
    compositionPairs: pairs,
    spectrum: [...current.entries()]
      .sort(([a], [b]) => a - b)
      .map(([key, weight]) => ({ pauli: decode(key, n), probability: oracle(weight, total) })),
    implicitZeroEigenvalues: ((1n << BigInt(2 * n)) - BigInt(current.size)).toString(),
    entropies: {
      choiEntropyBits: shannon,
      asymptoticSpacetimeConditionalBits: conditional,
      coherentInformationForMaximallyMixedInputBits: -conditional,
      unsmoothedChoiMinConditionalBits: conditionalMin,
      unsmoothedChoiMaxConditionalBits: conditionalMax,
      minEntropyExactSign:
        d * pmax > total
          ? ('negative' as const)
          : d * pmax < total
            ? ('positive' as const)
            : ('zero' as const),
    },
    maximallyMixedEntanglementFidelity: oracle(identity, total),
    averageGateFidelity: oracle(d * identity + total, (d + 1n) * total),
    scope: 'declared-pauli-channel-maximally-mixed-input-choi-special-case' as const,
  };
}
