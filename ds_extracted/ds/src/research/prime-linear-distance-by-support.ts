import { createHash } from 'node:crypto';
export interface PrimeLinearDistanceBySupportRequest {
  readonly prime: number;
  readonly generator: ReadonlyArray<readonly number[]>;
  readonly maxSupportTests: number;
}
/** Independent finite minimum-distance certificate by rank of punctured
 * generator complements. A nonzero codeword supported inside S exists iff
 * the columns outside S have rank less than the full generator rank. */
export function certifyPrimeLinearDistanceBySupport(input: PrimeLinearDistanceBySupportRequest) {
  const r = structuredClone(input),
    q = r.prime,
    k = r.generator.length,
    n = r.generator[0]?.length ?? 0,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    prime = (x: number) =>
      safe(x, 2, 31) &&
      !Array.from({ length: Math.max(0, Math.floor(Math.sqrt(x)) - 1) }, (_, i) => i + 2).some(
        (d) => x % d === 0,
      );
  if (
    !prime(q) ||
    !safe(n, 1, 256) ||
    !safe(k, 1, Math.min(96, n)) ||
    r.generator.some((row) => row.length !== n || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxSupportTests, 1, 1_000_000)
  )
    throw new RangeError('Invalid prime support-distance request');
  const mod = (x: number) => ((x % q) + q) % q,
    inverse = (x: number) => {
      for (let a = 1; a < q; a++) if ((a * x) % q === 1) return a;
      throw new Error('Noninvertible prime pivot');
    };
  function rank(columns: readonly number[]) {
    const matrix = r.generator.map((row) => columns.map((c) => row[c]!));
    let pivot = 0;
    for (let j = 0; j < columns.length && pivot < k; j++) {
      let i = pivot;
      while (i < k && matrix[i]![j] === 0) i++;
      if (i === k) continue;
      [matrix[pivot], matrix[i]] = [matrix[i]!, matrix[pivot]!];
      const row = matrix[pivot]!,
        scale = inverse(row[j]!);
      for (let t = j; t < columns.length; t++) row[t] = mod(row[t]! * scale);
      for (let u = pivot + 1; u < k; u++) {
        const dst = matrix[u]!,
          a = dst[j]!;
        if (a === 0) continue;
        for (let t = j; t < columns.length; t++) dst[t] = mod(dst[t]! - a * row[t]!);
      }
      pivot++;
    }
    return pivot;
  }
  const all = Array.from({ length: n }, (_, i) => i);
  if (rank(all) !== k) throw new RangeError('Generator is not full row rank');
  const scope = 'exact-finite-prime-linear-distance-via-complement-rank' as const,
    state: { tests: number; exhausted: boolean; support: number[] | null; rank: number | null } = {
      tests: 0,
      exhausted: false,
      support: null,
      rank: null,
    },
    byWeight: number[] = [];
  for (let weight = 1; weight <= n - k + 1; weight++) {
    const before = state.tests;
    function visit(start: number, selected: number[]) {
      if (selected.length === weight) {
        if (state.tests === r.maxSupportTests) {
          state.exhausted = true;
          return;
        }
        state.tests++;
        const included = new Set(selected),
          value = rank(all.filter((c) => !included.has(c)));
        if (value < k) {
          state.support = [...selected];
          state.rank = value;
        }
        return;
      }
      for (let c = start; c <= n - (weight - selected.length); c++) {
        selected.push(c);
        visit(c + 1, selected);
        selected.pop();
        if (state.support !== null || Boolean(state.exhausted)) return;
      }
    }
    visit(0, []);
    byWeight.push(state.tests - before);
    if (state.exhausted)
      return {
        status: 'linear-distance-support-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    if (state.support !== null) {
      const support = state.support;
      return {
        status: 'certified-prime-linear-minimum-distance' as const,
        scope,
        certificate: {
          modelDigest: createHash('sha256')
            .update(JSON.stringify([r, weight, support, state.rank, byWeight]))
            .digest('hex'),
          length: n,
          dimension: k,
          exactDistance: weight,
          witnessSupport: support,
          complementRank: state.rank,
          supportTests: state.tests,
          supportTestsByWeight: byWeight,
        },
      };
    }
  }
  throw new Error('Singleton support bound invariant failed');
}
