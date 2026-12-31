import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import type {
  certifyBinaryGrsMatrixProductEquality,
  BinaryGrsMatrixProductEqualityRequest,
  BinaryGrsConstituent,
} from './binary-grs-matrix-product-equality-criterion.js';
export type BinaryGrsMatrixProductEqualityReport = ReturnType<
  typeof certifyBinaryGrsMatrixProductEquality
>;
/** Independent two-GRS criterion replay: use analytic Lagrange-dual
 * parity checks rather than generator row reduction, and meet-in-middle
 * XOR-syndrome collisions rather than a binary span solve.
 * Enumerate every minimum support, but only two half assignment menus. */
export function verifyBinaryGrsMatrixProductEquality(
  input: BinaryGrsMatrixProductEqualityRequest,
  claimed: BinaryGrsMatrixProductEqualityReport,
  maxHalfAssignmentEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createBinaryExtensionField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    validGrs = (g: BinaryGrsConstituent) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !validGrs(r.first) ||
    !validGrs(r.second) ||
    r.definingMatrix.length !== 2 ||
    r.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxMinimumSupports, 1, 2_000_000) ||
    !safe(maxHalfAssignmentEvaluations, 1, 100_000_000)
  )
    throw new RangeError('Invalid GRS equality replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const o = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    [a, b] = r.definingMatrix[0]!,
    [c, d] = r.definingMatrix[1]!;
  if (a === 0 || b === 0 || F.add(F.multiply(a!, d!), F.multiply(b!, c!)) === 0)
    throw new RangeError('Non-NSC replay matrix');
  const d1 = n - r.first.dimension + 1,
    d2 = n - r.second.dimension + 1,
    lower = Math.min(2 * d1, d2),
    l0 = F.multiply(c!, F.inverse(a!)),
    l1 = F.multiply(d!, F.inverse(b!)),
    delta = F.add(l0, l1),
    all = Array.from({ length: n }, (_, i) => i),
    G1 = Array.from({ length: r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.first.multipliers[j]!)),
    ),
    G2 = Array.from({ length: r.second.dimension }, (_, i) =>
      r.second.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.second.multipliers[j]!)),
    ),
    G = [
      ...G1.map((row) => r.definingMatrix[0]!.flatMap((x) => row.map((y) => F.multiply(x, y)))),
      ...G2.map((row) => r.definingMatrix[1]!.flatMap((x) => row.map((y) => F.multiply(x, y)))),
    ],
    weights = r.first.evaluationPoints.map((x, j) =>
      F.inverse(
        r.first.evaluationPoints.reduce(
          (z, y, k) => (k === j ? z : F.multiply(z, F.add(x, y))),
          r.first.multipliers[j]!,
        ),
      ),
    ),
    H = Array.from({ length: n - r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(weights[j]!, F.power(x, i))),
    ),
    dot = (a: readonly number[], b: readonly number[]) =>
      a.reduce((s, x, i) => F.add(s, F.multiply(x, b[i]!)), 0);
  if (H.some((h) => G1.some((g) => dot(h, g) !== 0)))
    throw new Error('Analytic GRS dual check invariant');
  const claimedH = o.firstParityCheck;
  if (
    claimedH.length !== H.length ||
    claimedH.some(
      (row) =>
        row.length !== n ||
        row.some((x) => !safe(x, 0, q - 1)) ||
        G1.some((g) => dot(row, g) !== 0),
    )
  )
    return mismatch('claimed first parity check is not a dual basis');
  // Independent rank check for the claimed parity check.
  const B = claimedH.map((v) => [...v]);
  let rank = 0;
  for (let j = 0; j < n && rank < B.length; j++) {
    let i = rank;
    while (i < B.length && B[i]![j] === 0) i++;
    if (i === B.length) continue;
    [B[rank], B[i]] = [B[i]!, B[rank]!];
    const row = B[rank]!,
      inv = F.inverse(row[j]!);
    for (let k = rank + 1; k < B.length; k++) {
      const dst = B[k]!,
        a = F.multiply(dst[j]!, inv);
      for (let t = j; t < n; t++) dst[t] = F.add(dst[t]!, F.multiply(a, row[t]!));
    }
    rank++;
  }
  if (rank !== H.length) return mismatch('claimed first parity check rank mismatch');
  const word = (g: BinaryGrsConstituent, support: readonly number[]) => {
      const S = new Set(support);
      return all.map((j) =>
        S.has(j)
          ? all
              .filter((k) => !S.has(k))
              .reduce(
                (z, k) => F.multiply(z, F.add(g.evaluationPoints[j]!, g.evaluationPoints[k]!)),
                g.multipliers[j]!,
              )
          : 0,
      );
    },
    product = (x: readonly number[], y: readonly number[]) =>
      r.definingMatrix[0]!.flatMap((v, j) =>
        x.map((z, t) => F.add(F.multiply(v, z), F.multiply(r.definingMatrix[1]![j]!, y[t]!))),
      ),
    weight = (x: readonly number[]) => x.filter((v) => v !== 0).length,
    pack = (v: readonly number[]) =>
      v.reduce((s, x, i) => s | (BigInt(x) << BigInt(i * r.field.degree)), 0n),
    state: { supports: number; half: number; exhausted: boolean; firstSupport: number[] | null } = {
      supports: 0,
      half: 0,
      exhausted: false,
      firstSupport: null,
    };
  if (2 * d1 <= d2) state.firstSupport = all.slice(0, d1);
  else {
    function visit(start: number, support: number[]) {
      if (support.length === d2) {
        if (state.supports === r.maxMinimumSupports) {
          state.exhausted = true;
          return;
        }
        state.supports++;
        const y = word(r.second, support),
          base = y.map((v) => F.multiply(l0, v)),
          target = pack(H.map((h) => dot(base, h))),
          columns = support.map((j) =>
            pack(H.map((h) => F.multiply(h[j]!, F.multiply(delta, y[j]!)))),
          ),
          split = Math.floor(columns.length / 2),
          left = columns.slice(0, split),
          right = columns.slice(split),
          required = 2 ** left.length + 2 ** right.length;
        if (state.half + required > maxHalfAssignmentEvaluations) {
          state.exhausted = true;
          return;
        }
        state.half += required;
        function sums(v: readonly bigint[]) {
          const a = Array<bigint>(2 ** v.length).fill(0n);
          for (let i = 1; i < a.length; i++) {
            const bit = i & -i;
            a[i] = a[i ^ bit]! ^ v[31 - Math.clz32(bit)]!;
          }
          return a;
        }
        const set = new Set(sums(left));
        if (sums(right).some((x) => set.has(x ^ target))) state.firstSupport = [...support];
        return;
      }
      for (let j = start; j <= n - (d2 - support.length); j++) {
        support.push(j);
        visit(j + 1, support);
        support.pop();
        if (state.firstSupport !== null || Boolean(state.exhausted)) return;
      }
    }
    visit(0, []);
  }
  if (state.exhausted)
    return { status: 'GRS-half-assignment-replay-budget-exhausted' as const, certificate: null };
  const equality = state.firstSupport !== null,
    w = o.equalityWitness;
  if (equality !== (w !== null)) return mismatch('minimum support equality result mismatch');
  if (w !== null) {
    if (JSON.stringify(w.support) !== JSON.stringify(state.firstSupport))
      return mismatch('first admitted support differs');
    const second = 2 * d1 <= d2 ? Array<number>(n).fill(0) : word(r.second, w.support);
    if (
      JSON.stringify(w.second) !== JSON.stringify(second) ||
      w.first.length !== n ||
      w.first.some((x) => !safe(x, 0, q - 1)) ||
      H.some((h) => dot(w.first, h) !== 0) ||
      (2 * d1 <= d2
        ? JSON.stringify(w.first) !== JSON.stringify(word(r.first, w.support))
        : w.first.some(
            (x, j) => x !== F.multiply(l0, w.second[j]!) && x !== F.multiply(l1, w.second[j]!),
          )) ||
      weight(product(w.first, w.second)) !== lower ||
      JSON.stringify(w.product) !== JSON.stringify(product(w.first, w.second))
    )
      return mismatch('equality witness does not match analytic constraints');
  }
  const upperWord = product(word(r.first, all.slice(0, d1)), Array<number>(n).fill(0)),
    lb = equality ? lower : lower + 1,
    ub = 2 * d1,
    digest = createHash('sha256')
      .update(JSON.stringify([r, claimedH, l0, l1, w, upperWord]))
      .digest('hex');
  if (
    JSON.stringify([
      o.modelDigest,
      o.length,
      o.dimension,
      o.firstDistance,
      o.secondDistance,
      o.normalizedCoefficientChoices,
      o.productGenerator,
      o.standardLowerBound,
      o.certifiedLowerBound,
      o.certifiedUpperBound,
      o.exactClassicalDistance,
      o.minimumSupportsChecked,
      o.firstRowUpperWitness,
      o.quantumDistanceEstablished,
    ]) !==
    JSON.stringify([
      digest,
      2 * n,
      r.first.dimension + r.second.dimension,
      d1,
      d2,
      [l0, l1],
      G,
      lower,
      lb,
      ub,
      lb === ub ? ub : equality ? lower : null,
      state.supports,
      upperWord,
      false,
    ])
  )
    return mismatch('GRS bound, support census, or witness mismatch');
  return {
    status: 'verified-two-GRS-matrix-product-distance-criterion' as const,
    certificate: {
      modelDigest: digest,
      certifiedLowerBound: lb,
      certifiedUpperBound: ub,
      exactClassicalDistance: lb === ub ? ub : equality ? lower : null,
      minimumSupportsChecked: state.supports,
      halfAssignmentEvaluations: state.half,
      equality,
    },
  };
}
