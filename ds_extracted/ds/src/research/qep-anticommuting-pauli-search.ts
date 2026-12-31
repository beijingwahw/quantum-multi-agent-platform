export interface QepAnticommutingPauliSearchRequest {
  readonly qubits: number;
  /** Every listed term can vary independently, including probe fields. */
  readonly variableTerms: ReadonlyArray<{ readonly id: string; readonly pauli: string }>;
  /** Null disallows the corresponding axis. I costs zero. */
  readonly axisCosts: ReadonlyArray<{
    readonly X: number | null;
    readonly Y: number | null;
    readonly Z: number | null;
  }>;
  readonly maximumCandidates: number;
}
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const parity = (a: bigint) => {
  let x = a,
    p = 0;
  while (x) {
    x &= x - 1n;
    p ^= 1;
  }
  return p;
};
/** Exact affine symplectic anticommutation solve, with row provenance
 * giving an algebraic contradiction witness or a complete bounded
 * cost-weighted Pauli coupling census. Inspir. arXiv:2612.46490v1 Eq.2. */
export function certifyQepAnticommutingPauliSearch(input: QepAnticommutingPauliSearchRequest) {
  const r = structuredClone(input),
    n = r.qubits,
    scope = 'finite-QEP-fixed-anticommuting-Pauli-coupling-search' as const;
  if (
    !int(n, 1, 32) ||
    !int(r.variableTerms.length, 1, 128) ||
    r.axisCosts.length !== n ||
    !int(r.maximumCandidates, 1, 1000000) ||
    r.axisCosts.some((x) => [x.X, x.Y, x.Z].some((v) => v !== null && !int(v, 0, 1000000)))
  )
    throw new RangeError('Invalid bounded QEP Pauli search');
  const ids = new Set<string>(),
    rows = r.variableTerms.map((t, i) => {
      if (
        !t.id ||
        t.id.length > 128 ||
        ids.has(t.id) ||
        t.pauli.length !== n ||
        !/^[IXYZ]+$/.test(t.pauli)
      )
        throw new RangeError('Invalid independent QEP Pauli term');
      ids.add(t.id);
      let mask = 0n;
      for (const [j, a] of [...t.pauli].entries()) {
        if (a === 'Y' || a === 'Z') mask |= 1n << BigInt(j);
        if (a === 'X' || a === 'Y') mask |= 1n << BigInt(n + j);
      }
      return { mask, rhs: 1, source: 1n << BigInt(i) };
    });
  let rank = 0;
  const pivots: number[] = [];
  for (let col = 0; col < 2 * n; col++) {
    const bit = 1n << BigInt(col),
      index = rows.findIndex((x, i) => i >= rank && (x.mask & bit) !== 0n);
    if (index < 0) continue;
    [rows[rank], rows[index]] = [rows[index]!, rows[rank]!];
    const pivot = rows[rank]!;
    for (let i = 0; i < rows.length; i++)
      if (i !== rank && (rows[i]!.mask & bit) !== 0n) {
        const row = rows[i]!;
        rows[i] = {
          mask: row.mask ^ pivot.mask,
          rhs: row.rhs ^ pivot.rhs,
          source: row.source ^ pivot.source,
        };
      }
    pivots.push(col);
    rank++;
  }
  const contradiction = rows.find((x) => x.mask === 0n && x.rhs === 1);
  if (contradiction)
    return {
      status: 'certified-QEP-anticommutation-inconsistent' as const,
      scope,
      certificate: {
        rank,
        contradictoryTermIds: r.variableTerms.flatMap((x, i) =>
          contradiction.source & (1n << BigInt(i)) ? [x.id] : [],
        ),
        hardwareExecuted: false as const,
      },
    };
  const free = Array.from({ length: 2 * n }, (_, i) => i).filter((i) => !pivots.includes(i)),
    count = 1n << BigInt(free.length);
  if (count > BigInt(r.maximumCandidates))
    return {
      status: 'QEP-anticommutation-candidate-cap-withheld' as const,
      scope,
      certificate: null,
    };
  let best: string | null = null,
    bestCost = Infinity,
    bestSupport = Infinity,
    ties = 0,
    feasible = 0;
  for (let k = 0; k < Number(count); k++) {
    let v = 0n;
    for (const [i, j] of free.entries()) if (k & (1 << i)) v |= 1n << BigInt(j);
    for (const [i, j] of pivots.entries())
      if ((parity(rows[i]!.mask & v) ^ rows[i]!.rhs) !== 0) v |= 1n << BigInt(j);
    let word = '',
      cost = 0,
      support = 0,
      allowed = true;
    for (let i = 0; i < n; i++) {
      const x = Boolean(v & (1n << BigInt(i))),
        z = Boolean(v & (1n << BigInt(n + i))),
        axis = x ? (z ? 'Y' : 'X') : z ? 'Z' : 'I';
      word += axis;
      if (axis === 'I') continue;
      support++;
      const amount = r.axisCosts[i]![axis];
      if (amount === null) {
        allowed = false;
        break;
      }
      cost += amount;
    }
    if (!allowed) continue;
    feasible++;
    if (cost < bestCost || (cost === bestCost && support < bestSupport)) {
      best = word;
      bestCost = cost;
      bestSupport = support;
      ties = 1;
    } else if (cost === bestCost && support === bestSupport) {
      ties++;
      if (best === null || word < best) best = word;
    }
  }
  return {
    status: 'certified-QEP-anticommutation-complete-census' as const,
    scope,
    certificate: {
      rank,
      nullity: free.length,
      completeAffineCandidates: Number(count),
      allowedCandidates: feasible,
      minimumCostPauli: best,
      minimumCost: best === null ? null : bestCost,
      minimumSupportAtCost: best === null ? null : bestSupport,
      optimalCostAndSupportTies: ties,
      hardwareExecuted: false as const,
    },
  };
}
