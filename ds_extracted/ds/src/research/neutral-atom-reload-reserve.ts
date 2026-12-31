/** Finite reload-reserve audit motivated by arXiv:2609.10079v2 Sec.VIII-C.3.
 * An average atom-per-second demand is not a burst-availability proof.
 * Supply for each round arrives before its declared replacement demand.
 */
export interface NeutralAtomReloadRequest {
  readonly reserveCapacity: number;
  readonly rounds: ReadonlyArray<{
    readonly id: string;
    readonly supply: number;
    readonly demand: number;
  }>;
  readonly closedCycle?: boolean;
  readonly initialReserve?: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
export function certifyNeutralAtomReloadReserve(r: NeutralAtomReloadRequest) {
  const cap = r.reserveCapacity;
  if (
    !int(cap, 0, 1_000_000) ||
    !int(r.rounds.length, 1, 100000) ||
    (r.initialReserve !== undefined && !int(r.initialReserve, 0, cap))
  )
    throw new RangeError('Invalid bounded reload reserve');
  const ids = new Set<string>();
  for (const round of r.rounds) {
    if (
      !round.id ||
      ids.has(round.id) ||
      !int(round.supply, 0, 1_000_000) ||
      !int(round.demand, 0, 1_000_000)
    )
      throw new RangeError('Invalid reload round');
    ids.add(round.id);
  }
  const backward = Array<number>(r.rounds.length + 1).fill(0);
  let impossibleRound: string | null = null;
  for (let i = r.rounds.length - 1; i >= 0; i--) {
    const round = r.rounds[i]!,
      needed = round.demand + backward[i + 1]!;
    if (needed > cap) {
      impossibleRound = round.id;
      break;
    }
    backward[i] = Math.max(0, needed - round.supply);
  }
  function replay(initial: number) {
    let reserve = initial;
    const trace = [];
    for (const round of r.rounds) {
      const admitted = Math.min(round.supply, cap - reserve),
        available = reserve + admitted;
      if (available < round.demand)
        return { feasible: false as const, trace, finalReserve: reserve, failedRound: round.id };
      trace.push({
        id: round.id,
        before: reserve,
        admitted,
        discarded: round.supply - admitted,
        demand: round.demand,
        after: available - round.demand,
      });
      reserve = available - round.demand;
    }
    return {
      feasible: r.closedCycle !== true || reserve >= initial,
      trace,
      finalReserve: reserve,
      failedRound: null,
    };
  }
  if (impossibleRound !== null)
    return {
      status: 'capacity-infeasible' as const,
      minimumInitialReserve: null,
      impossibleRound,
      minimumWitness: null,
      declaredReplay: r.initialReserve === undefined ? null : replay(r.initialReserve),
    };
  const minimum = backward[0]!,
    witness = replay(minimum);
  // The final inventory map on feasible starting inventories is monotone and
  // 1-Lipschitz. If the smallest feasible start cannot close its cycle,
  // increasing the initial inventory cannot repair final-minus-initial.
  if (!witness.feasible)
    return {
      status: 'closed-cycle-infeasible' as const,
      minimumInitialReserve: null,
      impossibleRound: null,
      minimumWitness: null,
      declaredReplay: r.initialReserve === undefined ? null : replay(r.initialReserve),
    };
  return {
    status: 'feasible' as const,
    minimumInitialReserve: minimum,
    impossibleRound: null,
    minimumWitness: witness,
    declaredReplay: r.initialReserve === undefined ? null : replay(r.initialReserve),
  };
}
export interface StochasticNeutralAtomReloadRequest {
  readonly reserveCapacity: number;
  readonly initialReserve: number;
  readonly independentLosses: true;
  readonly rounds: ReadonlyArray<{
    readonly id: string;
    readonly supply: number;
    readonly groups: ReadonlyArray<{
      readonly atoms: number;
      readonly lossNumerator: number;
      readonly lossDenominator: number;
    }>;
  }>;
  readonly maxIntegerBits: number;
  readonly maxTransitions: number;
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const fraction = (n: bigint, d: bigint) => ({ numerator: n.toString(), denominator: d.toString() });
/** Exact Poisson-binomial replacement demand and survival DP over reserve
 * inventory under explicitly independent loss events within/across rounds.
 * A lost atom must be replaced in its round; no backlog or new-atom loss
 * process is inferred. Exhaustion never yields a final stockout estimate.
 */
export function evaluateStochasticNeutralAtomReload(r: StochasticNeutralAtomReloadRequest) {
  const B = r.reserveCapacity,
    bits = r.maxIntegerBits,
    independence: unknown = r.independentLosses;
  if (
    !int(B, 0, 128) ||
    !int(r.initialReserve, 0, B) ||
    !int(r.rounds.length, 1, 64) ||
    !int(bits, 1, 16384) ||
    !int(r.maxTransitions, 1, 2_000_000) ||
    independence !== true
  )
    throw new RangeError('Invalid bounded independent reload risk model');
  const ids = new Set<string>();
  for (const round of r.rounds) {
    if (
      !round.id ||
      ids.has(round.id) ||
      !int(round.supply, 0, 1_000_000) ||
      round.groups.length > 32 ||
      round.groups.some(
        (g) =>
          !int(g.atoms, 1, 128) ||
          !int(g.lossDenominator, 1, 1_000_000) ||
          !int(g.lossNumerator, 0, g.lossDenominator),
      ) ||
      round.groups.reduce((a, g) => a + g.atoms, 0) > 128
    )
      throw new RangeError('Invalid independent loss group');
    ids.add(round.id);
  }
  const checked = (v: bigint) => {
    if (v < 0n || v.toString(2).length > bits)
      throw new RangeError('Reload risk integer budget exceeded');
    return v;
  };
  let states = Array<bigint>(B + 1).fill(0n),
    den = 1n,
    transitions = 0,
    completed = 0;
  states[r.initialReserve] = 1n;
  function spend() {
    if (transitions >= r.maxTransitions) return false;
    transitions++;
    return true;
  }
  const incomplete = () => ({
    status: 'transition-budget-exhausted' as const,
    completedRounds: completed,
    transitions,
    stockoutProbability: null,
    finalSurvivingInventory: null,
  });
  for (const round of r.rounds) {
    let weights = [1n],
      roundDen = 1n;
    for (const group of round.groups) {
      const p0 = BigInt(group.lossNumerator),
        q0 = BigInt(group.lossDenominator),
        g = gcd(p0, q0),
        p = p0 / g,
        q = q0 / g;
      for (let atom = 0; atom < group.atoms; atom++) {
        const next = Array<bigint>(weights.length + 1).fill(0n);
        for (const [k, w] of weights.entries()) {
          if (w === 0n) continue;
          if (!spend()) return incomplete();
          next[k] = checked(next[k]! + w * (q - p));
          next[k + 1] = checked(next[k + 1]! + w * p);
        }
        weights = next;
        roundDen = checked(roundDen * q);
      }
    }
    if (weights.reduce((s, v) => s + v, 0n) !== roundDen)
      throw new Error('Reload loss distribution mass invariant');
    const next = Array<bigint>(B + 1).fill(0n);
    for (const [inv, mass] of states.entries()) {
      if (mass === 0n) continue;
      const available = Math.min(B, inv + round.supply);
      for (let losses = 0; losses < weights.length; losses++) {
        const w = weights[losses]!;
        if (w === 0n) continue;
        if (!spend()) return incomplete();
        if (losses <= available)
          next[available - losses] = checked(next[available - losses]! + mass * w);
      }
    }
    states = next;
    den = checked(den * roundDen);
    completed++;
  }
  const survival = states.reduce((a, b) => a + b, 0n);
  if (survival > den) throw new Error('Reload reserve survival mass invariant');
  return {
    status: 'evaluated' as const,
    completedRounds: completed,
    transitions,
    stockoutProbability: fraction(den - survival, den),
    finalSurvivingInventory: states.flatMap((mass, reserve) =>
      mass === 0n ? [] : [{ reserve, unconditionalProbability: fraction(mass, den) }],
    ),
    scope: 'declared-independent-finite-loss-and-reload-model' as const,
  };
}

export interface NeutralAtomReloadRiskSelectionRequest extends Omit<
  StochasticNeutralAtomReloadRequest,
  'initialReserve'
> {
  readonly maximumStockoutNumerator: number;
  readonly maximumStockoutDenominator: number;
}
/** Monotonicity under a common declared loss trajectory: more initial
 * inventory can never create a first stockout with capped replenishment.
 * Binary search shares the transition budget and proves every smaller
 * candidate fails only when the search completes.
 */
export function minimizeStochasticReloadReserve(r: NeutralAtomReloadRiskSelectionRequest) {
  if (
    !int(r.maxTransitions, 1, 2_000_000) ||
    !int(r.maximumStockoutDenominator, 1, 1_000_000) ||
    !int(r.maximumStockoutNumerator, 0, r.maximumStockoutDenominator)
  )
    throw new RangeError('Invalid reload stockout target');
  let used = 0,
    lo = 0,
    hi = r.reserveCapacity;
  type Evaluation = ReturnType<typeof evaluateStochasticNeutralAtomReload>;
  function evaluate(initialReserve: number): Evaluation | null {
    const remaining = r.maxTransitions - used;
    if (remaining <= 0) return null;
    const result = evaluateStochasticNeutralAtomReload({
      ...r,
      initialReserve,
      maxTransitions: remaining,
    });
    used += result.transitions;
    return result;
  }
  function meets(result: Evaluation) {
    if (result.stockoutProbability === null) throw new Error('Incomplete reload risk witness');
    return (
      BigInt(result.stockoutProbability.numerator) * BigInt(r.maximumStockoutDenominator) <=
      BigInt(result.stockoutProbability.denominator) * BigInt(r.maximumStockoutNumerator)
    );
  }
  const cap = evaluate(hi);
  if (cap?.status !== 'evaluated')
    return {
      status: 'budget-exhausted' as const,
      minimumInitialReserve: null,
      lowerCandidate: lo,
      knownFeasibleUpper: null,
      transitions: used,
      witness: null,
    };
  if (!meets(cap))
    return {
      status: 'no-reserve-meets-target' as const,
      minimumInitialReserve: null,
      lowerCandidate: null,
      knownFeasibleUpper: null,
      transitions: used,
      witness: cap,
    };
  let witness = cap;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2),
      result = evaluate(mid);
    if (result?.status !== 'evaluated')
      return {
        status: 'bounded' as const,
        minimumInitialReserve: null,
        lowerCandidate: lo,
        knownFeasibleUpper: hi,
        transitions: used,
        witness,
      };
    if (meets(result)) {
      hi = mid;
      witness = result;
    } else lo = mid + 1;
  }
  return {
    status: 'minimal' as const,
    minimumInitialReserve: lo,
    lowerCandidate: lo,
    knownFeasibleUpper: hi,
    transitions: used,
    witness,
  };
}
