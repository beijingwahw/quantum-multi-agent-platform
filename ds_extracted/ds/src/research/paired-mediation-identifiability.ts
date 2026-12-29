import { createHash } from 'node:crypto';
/** Exact FWL attribution and nullspace diagnostics, arXiv:2603.16321v2
 * Sec III.1, Lemmas S1/S2 and Proposition S1. Descriptive, not a causal
 * identification test or quantum advantage from paired outcomes. */
export interface PairedMediationRequest {
  readonly contextId: string;
  readonly testSetDigest: string;
  readonly baselinePipelineDigest: string;
  readonly candidatePipelineDigest: string;
  readonly mediatorIds: readonly string[];
  readonly outcomeDenominator: number;
  readonly maxIntegerBits: number;
  readonly rows: ReadonlyArray<{
    readonly id: string;
    readonly baselineOutcomeNumerator: number;
    readonly candidateOutcomeNumerator: number;
    readonly baselineMediatorNumerators: readonly number[];
    readonly candidateMediatorNumerators: readonly number[];
  }>;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n },
  ONE: F = { n: 1n, d: 1n };
const abs = (v: bigint) => (v < 0n ? -v : v);
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const ser = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
export function auditPairedMediation(r: PairedMediationRequest) {
  const {
    contextId,
    testSetDigest,
    baselinePipelineDigest,
    candidatePipelineDigest,
    mediatorIds,
    outcomeDenominator,
    maxIntegerBits: bits,
    rows,
  } = r;
  const validDigest = (x: string) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    ![testSetDigest, baselinePipelineDigest, candidatePipelineDigest].every(validDigest) ||
    !isArray(mediatorIds) ||
    mediatorIds.length < 1 ||
    mediatorIds.length > 12 ||
    !Array.from(mediatorIds).every((x) => typeof x === 'string' && x.trim().length > 0) ||
    new Set(mediatorIds).size !== mediatorIds.length ||
    !Number.isSafeInteger(outcomeDenominator) ||
    outcomeDenominator < 1 ||
    !Number.isSafeInteger(bits) ||
    bits < 16 ||
    bits > 65536 ||
    !isArray(rows) ||
    rows.length < 2 ||
    rows.length > 4096
  )
    throw new RangeError('Invalid bounded paired mediation model');
  const n = rows.length,
    k = mediatorIds.length,
    N = BigInt(n),
    D = BigInt(outcomeDenominator);
  function check(v: bigint) {
    if (abs(v).toString(2).length > bits)
      throw new RangeError('Mediation rational bit budget exceeded');
    return v;
  }
  function f(num: bigint, den = 1n): F {
    if (den === 0n) throw new Error('Zero rational pivot');
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = gcd(num, den);
    return { n: check(num / g), d: check(den / g) };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    sub = (a: F, b: F) => f(a.n * b.d - b.n * a.d, a.d * b.d);
  const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d),
    div = (a: F, b: F) => f(a.n * b.d, a.d * b.n);
  const dot = (a: readonly F[], b: readonly F[]) => a.reduce((s, x, i) => add(s, mul(x, b[i]!)), Z);
  const seen = new Set<string>();
  const snapshot = Array.from(rows, (row) => {
    const raw: unknown = row;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof row.id !== 'string' ||
      !row.id.trim() ||
      seen.has(row.id) ||
      !Number.isSafeInteger(row.baselineOutcomeNumerator) ||
      !Number.isSafeInteger(row.candidateOutcomeNumerator)
    )
      throw new RangeError('Invalid paired mediation row');
    seen.add(row.id);
    const parse = (x: readonly number[]) => {
      if (!isArray(x) || x.length !== k || !Array.from(x).every(Number.isSafeInteger))
        throw new RangeError('Invalid mediator vector');
      return Array.from(x);
    };
    return {
      id: row.id,
      y0: row.baselineOutcomeNumerator,
      y1: row.candidateOutcomeNumerator,
      m0: parse(row.baselineMediatorNumerators),
      m1: parse(row.candidateMediatorNumerators),
    };
  });
  const matrices = [
    snapshot.map((x) => ({ y: BigInt(x.y0), m: x.m0.map(BigInt) })),
    snapshot.map((x) => ({ y: BigInt(x.y1), m: x.m1.map(BigInt) })),
  ];
  const sums = matrices.map((a) => ({
    y: a.reduce((s, x) => s + x.y, 0n),
    m: Array.from({ length: k }, (_, j) => a.reduce((s, x) => s + x.m[j]!, 0n)),
  }));
  const alpha = sums[1]!.m.map((x, j) => f(x - sums[0]!.m[j]!, N));
  const ate = f(sums[1]!.y - sums[0]!.y, N * D);
  const G = Array.from({ length: k }, () => Array<bigint>(k).fill(0n)),
    rhs = Array<bigint>(k).fill(0n);
  for (const [arm, a] of matrices.entries())
    for (const row of a) {
      const centered = row.m.map((x, j) => N * x - sums[arm]!.m[j]!),
        y = N * row.y - sums[arm]!.y;
      for (let i = 0; i < k; i++) {
        rhs[i] = check(rhs[i]! + centered[i]! * y);
        for (let j = 0; j < k; j++) G[i]![j] = check(G[i]![j]! + centered[i]! * centered[j]!);
      }
    }
  const A = G.map((x, i) => [...x, rhs[i]!].map((v) => f(v))),
    pivots: number[] = [];
  for (let col = 0; col < k; col++) {
    const rank = pivots.length;
    let row = rank;
    while (row < k && A[row]![col]!.n === 0n) row++;
    if (row === k) continue;
    [A[rank], A[row]] = [A[row]!, A[rank]!];
    const p = A[rank][col]!;
    A[rank] = A[rank].map((v) => div(v, p));
    for (let i = 0; i < k; i++)
      if (i !== rank) {
        const v = A[i]![col]!;
        if (v.n !== 0n) A[i] = A[i]!.map((x, j) => sub(x, mul(v, A[rank]![j]!)));
      }
    pivots.push(col);
  }
  for (let i = pivots.length; i < k; i++)
    if (A[i]![k]!.n !== 0n) throw new Error('Inconsistent FWL normal equation');
  const beta = Array<F>(k).fill(Z);
  pivots.forEach((col, i) => {
    beta[col] = A[i]![k]!;
  });
  const free = Array.from({ length: k }, (_, i) => i).filter((i) => !pivots.includes(i));
  const kernel = free.map((col) => {
    const v = Array<F>(k).fill(Z);
    v[col] = ONE;
    pivots.forEach((p, i) => {
      v[p] = f(-A[i]![col]!.n, A[i]![col]!.d);
    });
    return v;
  });
  const aggregateIdentified = kernel.every((v) => dot(alpha, v).n === 0n);
  const rawIndirect = dot(alpha, beta),
    indirect = div(rawIndirect, f(D)),
    direct = sub(ate, indirect);
  const mediated = mediatorIds.map((id, i) => ({
    id,
    shiftInDeclaredUnits: ser(alpha[i]!),
    contribution:
      alpha[i]!.n === 0n || kernel.every((v) => v[i]!.n === 0n)
        ? ser(div(mul(alpha[i]!, beta[i]!), f(D)))
        : null,
    coordinateRangesOverlap: (() => {
      const a = snapshot.map((x) => x.m0[i]!),
        b = snapshot.map((x) => x.m1[i]!);
      return Math.max(...a) >= Math.min(...b) && Math.max(...b) >= Math.min(...a);
    })(),
  }));
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          testSetDigest,
          baselinePipelineDigest,
          candidatePipelineDigest,
          mediatorIds,
          outcomeDenominator,
          snapshot,
        }),
      )
      .digest('hex'),
    samplePairs: n,
    mediatorCount: k,
    withinArmRank: pivots.length,
    kernelDimension: free.length,
    averageTotalEffect: ser(ate),
    modelBasedTotalIndirect: aggregateIdentified ? ser(indirect) : null,
    modelBasedDirect: aggregateIdentified ? ser(direct) : null,
    algebraicReconstructionIsValidation: false as const,
    aggregateIdentifiedWithinModel: aggregateIdentified,
    mediators: mediated,
    nullspace: kernel.map((v) => v.map(ser)),
    nonparametricCausalIdentification: 'not-established' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
