import { lowerBoundTriorthogonalLength } from './triorthogonal-length.js';
export interface BinaryRedundancyRequest {
  readonly dimension: number;
  readonly distance: number;
  readonly maxRedundancy: number;
  readonly maxWork: number;
}
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const wt = (x: number) => {
  let k = 0;
  for (let v = x; v !== 0; v &= v - 1) k++;
  return k;
};
/** Exact bounded systematic binary-linear code multicover. Every full-rank
 * generator can be put in [I_k | P] by basis/coordinate changes. Extra
 * nonzero k-bit columns are a multiset; each nonzero message needs at least
 * d-wt(message) positive parity evaluations among the chosen columns.
 * Exhausting a size gives a proof of infeasibility, budget exhaustion never
 * does. A feasible witness is independently replayed over all codewords.
 * This provides a sharper classical redundancy premise for arXiv:2612.41005. */
export function certifyBinaryLinearRedundancy(r: BinaryRedundancyRequest) {
  const k = r.dimension,
    d = r.distance;
  if (
    !int(k, 1, 8) ||
    !int(d, 2, 32) ||
    !int(r.maxRedundancy, 1, 64) ||
    !int(r.maxWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid bounded binary redundancy search');
  const baseline = lowerBoundTriorthogonalLength({
    logicalQubits: k,
    zDistanceLower: d,
    maxHammingCandidates: 65536,
  });
  const initial = baseline.redundancyLower,
    messages = Array.from({ length: (1 << k) - 1 }, (_, i) => i + 1);
  const deficits = messages.map((u) => Math.max(0, d - wt(u)));
  const covers = messages.map((c) => Uint8Array.from(messages, (u) => wt(u & c) % 2));
  const suffix = Array.from({ length: messages.length + 1 }, () => new Uint8Array(messages.length));
  for (let c = messages.length - 1; c >= 0; c--)
    for (let i = 0; i < messages.length; i++) suffix[c]![i] = covers[c]![i]! | suffix[c + 1]![i]!;
  const budget = { work: 0, exhausted: false };
  let columns: number[] | null = null,
    lower = initial;
  const attempted: Array<{
    redundancy: number;
    status: 'infeasible' | 'feasible' | 'budget-exhausted';
    work: number;
  }> = [];
  const consume = (n: number) => {
    if (budget.work + n > r.maxWork) {
      budget.exhausted = true;
      return false;
    }
    budget.work += n;
    return true;
  };
  for (let red = initial; red <= r.maxRedundancy; red++) {
    const start = budget.work,
      chosen: number[] = [];
    function search(first: number, left: number, need: readonly number[]): number[] | null {
      if (!consume(need.length + 1)) return null;
      let unsatisfied = false;
      for (let i = 0; i < need.length; i++) {
        if (need[i]! > left || (need[i]! > 0 && !suffix[first]![i])) return null;
        if (need[i]! > 0) unsatisfied = true;
      }
      if (!unsatisfied)
        return [
          ...chosen,
          ...new Array<number>(left).fill(messages[Math.min(first, messages.length - 1)]!),
        ];
      if (left === 0) return null;
      for (let c = first; c < messages.length && !budget.exhausted; c++) {
        if (!consume(need.length)) return null;
        const next = need.map((v, j) => Math.max(0, v - covers[c]![j]!));
        chosen.push(messages[c]!);
        const found = search(c, left - 1, next);
        if (found !== null) return found;
        chosen.pop();
      }
      return null;
    }
    const found = search(0, red, deficits);
    if (found !== null) {
      columns = found;
      attempted.push({ redundancy: red, status: 'feasible', work: budget.work - start });
      lower = red;
      break;
    }
    if (budget.exhausted) {
      attempted.push({ redundancy: red, status: 'budget-exhausted', work: budget.work - start });
      lower = red;
      break;
    }
    attempted.push({ redundancy: red, status: 'infeasible', work: budget.work - start });
    lower = red + 1;
  }
  const witness: readonly number[] | null = columns;
  let verifiedDistance: number | null = null;
  if (witness !== null) {
    if (witness.length !== lower) throw new Error('Binary redundancy witness length mismatch');
    verifiedDistance = Math.min(
      ...messages.map((u) => wt(u) + witness.reduce((v, c) => v + (wt(u & c) % 2), 0)),
    );
    if (verifiedDistance < d) throw new Error('Binary systematic code witness failed');
  }
  const bound = 3 * k + 3 * lower + d + ((lower + d) % 2);
  return {
    dimension: k,
    distance: d,
    baselineRedundancyLower: initial,
    redundancyLower: lower,
    exactMinimumRedundancy: witness === null ? null : lower,
    verifiedDistance,
    witnessParityColumns: witness,
    triorthogonalLengthLower: Math.max(bound, baseline.previousLengthLower),
    workUnits: budget.work,
    status:
      witness !== null
        ? ('exact-minimum' as const)
        : budget.exhausted
          ? ('budget-exhausted' as const)
          : ('bounded-lower' as const),
    attempted,
    scope: 'systematic-binary-code-redundancy-proof-not-quantum-code-construction' as const,
  };
}
