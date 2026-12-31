import {
  deriveExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureRequest,
} from './exponent-weighted-prime-qudit-puncture.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditZDistanceRequest {
  readonly code: ExponentWeightedPrimeQuditPunctureRequest;
  readonly cutoff: number;
  readonly maxSupportChecks: number;
  readonly maxEliminationWork: number;
}
/** Bounded exact support census for nontrivial accepted Z error. On each
 * support use check-kernel basis vectors, not enumeration of all field
 * coefficient strings. All smaller completed weights plus a witness
 * prove exact distance; incomplete budget never proves a lower weight. */
export function certifyExponentWeightedPrimeQuditZDistance(
  input: ExponentWeightedPrimeQuditZDistanceRequest,
) {
  const r = structuredClone(input),
    code = deriveExponentWeightedPrimeQuditPuncture(r.code),
    replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code);
  if (!replay.valid) throw new Error('Weighted original code replay withheld');
  const p = code.prime,
    n = code.physicalInputs,
    h = code.checks.length,
    k = code.logicalOutputs,
    mod = (x: number) => ((x % p) + p) % p,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.cutoff, 1, Math.min(n, 16)) ||
    !safe(r.maxSupportChecks, 1, 1000000) ||
    !safe(r.maxEliminationWork, 1, 20000000)
  )
    throw new RangeError('Invalid bounded weighted Z support search');
  const normalized = code.logical.map((row, i) =>
    row.map((x) => mod(x * code.logicalNormalizationRoots[i]!)),
  );
  const rows: Array<{ weight: number; checked: number; complete: boolean }> = [];
  let checkedSupports = 0,
    work = 0,
    lower = 1;
  const scope = 'bounded-exact-weighted-prime-qudit-Z-distance-not-circuit-fault-proof' as const;
  type Witness = {
    sites: Array<{ site: number; value: number }>;
    normalizedLogicalResponse: number[];
  };
  function* supports(size: number, start = 0, chosen: number[] = []): Generator<number[]> {
    if (chosen.length === size) {
      yield chosen;
      return;
    }
    for (let i = start; i <= n - (size - chosen.length); i++)
      yield* supports(size, i + 1, [...chosen, i]);
  }
  const response = (support: number[], x: number[]) =>
    normalized.map((row) => support.reduce((s, j, i) => mod(s + row[j]! * x[i]!), 0));
  function witness(support: number[]): Witness | null {
    const w = support.length,
      a = code.checks.map((row) => support.map((i) => row[i]!)),
      pivots: number[] = [];
    let rank = 0;
    for (let j = 0; j < w && rank < h; j++) {
      const pivot = a.findIndex((row, i) => i >= rank && row[j] !== 0);
      if (pivot < 0) continue;
      [a[rank], a[pivot]] = [a[pivot]!, a[rank]!];
      let inverse = 1;
      while (mod(inverse * a[rank]![j]!) !== 1) inverse++;
      a[rank] = a[rank]!.map((v) => mod(v * inverse));
      for (let i = 0; i < h; i++)
        if (i !== rank) {
          const factor = a[i]![j]!;
          if (factor !== 0) a[i] = a[i]!.map((v, c) => mod(v - factor * a[rank]![c]!));
        }
      pivots.push(j);
      rank++;
    }
    for (let free = 0; free < w; free++)
      if (!pivots.includes(free)) {
        const x = Array<number>(w).fill(0);
        x[free] = 1;
        for (let i = 0; i < rank; i++) x[pivots[i]!] = mod(-a[i]![free]!);
        const logical = response(support, x);
        if (logical.some((v) => v !== 0))
          return {
            sites: support.flatMap((site, i) => (x[i] === 0 ? [] : [{ site, value: x[i]! }])),
            normalizedLogicalResponse: logical,
          };
      }
    return null;
  }
  for (let w = 1; w <= r.cutoff; w++) {
    let checked = 0;
    // Conservative deterministic bound for rank elimination and all kernel
    // basis responses, independent of whether the support is dependent.
    const perSupport = (h + k + 1) * (w + 1) * (w + 1) * p;
    for (const support of supports(w)) {
      if (checkedSupports >= r.maxSupportChecks || work + perSupport > r.maxEliminationWork) {
        rows.push({ weight: w, checked, complete: false });
        return {
          status: 'weighted-Z-distance-work-exhausted' as const,
          scope,
          code,
          independentCodeReplay: replay,
          rows,
          checkedSupports,
          work,
          distanceLowerBound: lower,
          distanceUpperBound: null,
          witness: null,
        };
      }
      checked++;
      checkedSupports++;
      work += perSupport;
      const x = witness(support);
      if (x) {
        if (x.sites.length !== w)
          throw new Error('Smaller support contradicts prior completed census');
        rows.push({ weight: w, checked, complete: false });
        return {
          status: 'weighted-Z-distance-exact' as const,
          scope,
          code,
          independentCodeReplay: replay,
          rows,
          checkedSupports,
          work,
          distanceLowerBound: w,
          distanceUpperBound: w,
          witness: x,
        };
      }
    }
    rows.push({ weight: w, checked, complete: true });
    lower = w + 1;
  }
  return {
    status:
      r.cutoff === n
        ? ('weighted-Z-no-nontrivial-accepted-error' as const)
        : ('weighted-Z-distance-lower-bound' as const),
    scope,
    code,
    independentCodeReplay: replay,
    rows,
    checkedSupports,
    work,
    distanceLowerBound: lower,
    distanceUpperBound: null,
    witness: null,
  };
}
