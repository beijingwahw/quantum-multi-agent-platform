import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { TemporalMemoryRankRequest, auditTemporalMemoryRank } from './temporal-memory-rank.js';
export type TemporalMemoryRankReport = ReturnType<typeof auditTemporalMemoryRank>;
/** Independent rational row-normalized flattening and symmetric
 * congruence inertia (1x1 or 2x2 pivots). Verify the exact dyadic lower
 * root bracket and confidence/drift margins instead of characteristic
 * polynomial signs. Device assumptions are still declared, not inferred. */
export function verifyTemporalMemoryRank(
  input: TemporalMemoryRankRequest,
  claimed: TemporalMemoryRankReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.links,
    B = r.centralOutcomes,
    N = 1 << n,
    A = boundedComplexRational(4096),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    zero = A.f(0n),
    one = A.f(1n),
    div = (a: SignedRational, b: SignedRational) =>
      b.n < 0n ? A.f(-a.n * b.d, a.d * -b.n) : A.f(a.n * b.d, a.d * b.n),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(n, 2, 4) ||
    !safe(B, 1, 16) ||
    !['exact-distribution', 'independent-shot-counts'].includes(r.mode) ||
    r.weights.length !== N ||
    r.weights.some((row) => row.length !== N * B || row.some((x) => !safe(x, 0, 1000000000)))
  )
    throw new RangeError('Invalid temporal rank replay table');
  const totals = r.weights.map((row) => row.reduce((a, b) => a + BigInt(b), 0n));
  if (totals.some((x) => x === 0n || x > 1000000000n))
    throw new RangeError('Invalid setting population');
  const statistical = r.mode === 'independent-shot-counts',
    a = r.assumptions,
    explicit = [
      a.twoLevelMemories,
      a.memoryOnlyCommunication,
      a.independentDevices,
      a.fixedCentralMeasurement,
    ].every((x) => Object.is(x, true));
  if (r.bilocalImperfections !== undefined && (n !== 2 || !statistical))
    throw new RangeError('Invalid bilocal imperfection mode');
  const prob = (x: { numerator: number; denominator: number }) => {
    if (
      !safe(x.numerator, 0, 1000000000) ||
      !safe(x.denominator, 1, 1000000000) ||
      x.numerator > x.denominator
    )
      throw new RangeError('Invalid temporal probability');
    return A.f(BigInt(x.numerator), BigInt(x.denominator));
  };
  const sqrtUpper = (x: SignedRational) => {
    const S = 1n << 24n,
      z = x.n * S * S;
    let l = 0n,
      h = 1n;
    while (h * h * x.d < z) h *= 2n;
    while (h - l > 1n) {
      const m = (h + l) / 2n;
      if (m * m * x.d < z) l = m;
      else h = m;
    }
    return z === 0n ? zero : A.f(h, S);
  };
  try {
    let margin = zero;
    if (statistical) {
      if (!r.failureProbability) throw new RangeError('Missing finite confidence');
      const gamma = prob(r.failureProbability);
      if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid finite confidence');
      let k = 0n,
        power = 1n;
      while (gamma.n * power < BigInt(N) * gamma.d) {
        power *= 2n;
        k++;
      }
      const q = A.add(one, sqrtUpper(A.f(7n * k, 10n))),
        sum = totals.reduce((s, x) => A.add(s, A.f(1n, x)), zero);
      margin = sqrtUpper(A.mul(A.mul(q, q), sum));
      if (r.bilocalImperfections) {
        const q = r.bilocalImperfections;
        margin = A.add(
          margin,
          A.add(
            A.scale(prob(q.leakage), 2n),
            A.scale(A.mul(sqrtUpper(A.f(2n)), prob(q.drift)), 2n),
          ),
        );
      }
    }
    const normalized = r.weights.map((row, i) => row.map((x) => A.f(BigInt(x), totals[i])));
    let marginalConsistent: boolean | null = null;
    if (!statistical) {
      marginalConsistent = true;
      const localByInput = new Map<string, SignedRational>();
      for (let x = 0; x < N; x++) {
        const outcomes = Array.from({ length: N }, (_, z) =>
            normalized[x]!.slice(z * B, (z + 1) * B).reduce(A.add, zero),
          ),
          local = Array.from({ length: n }, (_, i) =>
            outcomes.reduce((s, q, z) => (((z >> i) & 1) === 0 ? A.add(s, q) : s), zero),
          );
        for (let i = 0; i < n; i++) {
          const key = i + ':' + ((x >> i) & 1),
            old = localByInput.get(key);
          if (old && cmp(old, local[i]!) !== 0n) marginalConsistent = false;
          localByInput.set(key, local[i]!);
        }
        for (let z = 0; z < N; z++) {
          const product = local.reduce(
            (s, q, i) => A.mul(s, ((z >> i) & 1) === 0 ? q : A.sub(one, q)),
            one,
          );
          if (cmp(product, outcomes[z]!) !== 0n) marginalConsistent = false;
        }
      }
    }
    const sufficient =
      explicit &&
      marginalConsistent !== false &&
      (!statistical ||
        (Object.is(a.independentRuns, true) &&
          (Object.is(a.fixedStrategy, true) || r.bilocalImperfections !== undefined)));
    /** Congruence preserves inertia; zero diagonal blocks with nonzero
     * off-diagonal form a nonsingular hyperbolic 2x2 block. */
    function inertia(C: SignedRational[][]): number {
      let matrix = C.map((row) => [...row]),
        positive = 0;
      while (matrix.length) {
        const q = matrix.length;
        const pivot = matrix.findIndex((row, i) => row[i]!.n !== 0n);
        if (pivot >= 0) {
          const a = matrix[pivot]![pivot]!;
          if (a.n > 0n) positive++;
          const keep = Array.from({ length: q }, (_, i) => i).filter((i) => i !== pivot);
          matrix = keep.map((i) =>
            keep.map((j) =>
              A.sub(matrix[i]![j]!, div(A.mul(matrix[i]![pivot]!, matrix[pivot]![j]!), a)),
            ),
          );
        } else {
          let s = -1,
            t = -1;
          for (let i = 0; i < q && s < 0; i++)
            for (let j = i + 1; j < q; j++)
              if (matrix[i]![j]!.n !== 0n) {
                s = i;
                t = j;
                break;
              }
          if (s < 0) break;
          positive++;
          const a = matrix[s]![t]!,
            keep = Array.from({ length: q }, (_, i) => i).filter((i) => i !== s && i !== t);
          matrix = keep.map((i) =>
            keep.map((j) =>
              A.sub(
                matrix[i]![j]!,
                div(
                  A.add(
                    A.mul(matrix[i]![s]!, matrix[t]![j]!),
                    A.mul(matrix[i]![t]!, matrix[s]![j]!),
                  ),
                  a,
                ),
              ),
            ),
          );
        }
      }
      return positive;
    }
    const results = [],
      grid = 1n << 40n;
    for (let i = 0; i < n; i++) {
      const cols: number[] = [];
      for (let x = 0; x < N; x++) if (!(x & (1 << i))) cols.push(x);
      const rows = Array.from({ length: 4 }, (_, row) =>
        cols.flatMap((x) =>
          cols.flatMap((z) =>
            Array.from(
              { length: B },
              (_, b) => normalized[x | ((row >> 1) << i)]![(z | ((row & 1) << i)) * B + b]!,
            ),
          ),
        ),
      );
      const G = rows.map((row) =>
          rows.map((other) => row.reduce((s, x, j) => A.add(s, A.mul(x, other[j]!)), zero)),
        ),
        rank = inertia(G),
        trace = G.reduce((s, row, i) => A.add(s, row[i]!), zero);
      let low = 0n,
        high = (trace.n * grid) / trace.d + 1n;
      const positive = (x: bigint) =>
        inertia(G.map((row, i) => row.map((y, j) => (i === j ? A.sub(y, A.f(x, grid)) : y))));
      if (rank >= 3)
        while (high - low > 1n) {
          const mid = (low + high) / 2n;
          if (positive(mid) >= 3) low = mid;
          else high = mid;
        }
      const lower = A.f(low, grid),
        witness = positive(low);
      if (rank >= 3 && witness < 3) return mismatch('third singular lower bracket not positive');
      results.push({
        link: i,
        empiricalOrExactRank: rank,
        thirdSingularValueSquaredLower: serializeSignedRational(lower),
        positiveEigenvaluesAtLowerBound: witness,
        conditionallyCertifiesQuantumMemory:
          sufficient && (statistical ? cmp(lower, A.mul(margin, margin)) > 0n : rank > 2),
      });
    }
    const count = results.filter((x) => x.conditionallyCertifiesQuantumMemory).length,
      exact =
        !statistical && sufficient && Object.is(a.validTwoLevelRealizationDeclared, true)
          ? count
          : null,
      wire = statistical ? serializeSignedRational(margin) : null;
    if (
      !Object.is(
        p.scope,
        'conditional-temporal-memory-dimension-witness-not-proof-of-device-assumptions',
      ) ||
      JSON.stringify([
        p.mode,
        p.assumptionsSufficient,
        p.exactOuterMarginalsConsistent,
        p.commonSingularValueErrorUpper,
        p.conditionallyCertifiedQuantumMemories,
        p.exactMinimumQuantumMemories,
        p.results,
      ]) !== JSON.stringify([r.mode, sufficient, marginalConsistent, wire, count, exact, results])
    )
      return mismatch('exact rank, inertia bracket, confidence or declared assumptions differ');
    return {
      status: 'verified-temporal-memory-rank' as const,
      certificate: {
        conditionallyCertifiedQuantumMemories: count,
        exactMinimumQuantumMemories: exact,
        commonSingularValueErrorUpper: wire,
        results,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-memory-rank-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
