import { roundExactBinary64Units } from '../../utils/exact-binary64.js';
import { BackendError } from '../../utils/errors.js';
/** Exact integer pair census, O(K log K), with tie groups excluded from
 * the concordant/discordant tally. Count values are observed occurrences. */
export function evaluatePairwiseCountEvidence(a: readonly number[], b: readonly number[]) {
  const n = a.length;
  if (
    n !== b.length ||
    n > 1_000_000 ||
    !a.every((x) => Number.isSafeInteger(x) && x >= 0) ||
    !b.every((x) => Number.isSafeInteger(x) && x >= 0)
  )
    throw new BackendError('Invalid bounded pairwise count support');
  const rows = Array.from({ length: n }, (_, i) => ({ x: a[i]!, y: b[i]! })).sort(
    (a, b) => a.x - b.x || a.y - b.y,
  );
  const ys = [...new Set(b)].sort((a, b) => a - b),
    ranks = new Map(ys.map((v, i) => [v, i + 1]));
  const tree = new Float64Array(ys.length + 1);
  const prefix = (i: number) => {
    let s = 0;
    for (; i > 0; i -= i & -i) s += tree[i]!;
    return s;
  };
  const update = (i: number) => {
    for (; i < tree.length; i += i & -i) tree[i]!++;
  };
  const choose2 = (v: number) => (BigInt(v) * BigInt(v - 1)) / 2n;
  let concordant = 0n,
    discordant = 0n,
    tiesA = 0n,
    tiesB = 0n,
    seen = 0;
  const yCounts = new Map<number, number>();
  for (const y of b) yCounts.set(y, (yCounts.get(y) ?? 0) + 1);
  for (const count of yCounts.values()) tiesB += choose2(count);
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && rows[j]!.x === rows[i]!.x) j++;
    tiesA += choose2(j - i);
    for (let k = i; k < j; k++) {
      const rank = ranks.get(rows[k]!.y)!;
      concordant += BigInt(prefix(rank - 1));
      discordant += BigInt(seen - prefix(rank));
    }
    for (let k = i; k < j; k++) update(ranks.get(rows[k]!.y)!);
    seen += j - i;
    i = j;
  }
  const pairs = choose2(n),
    denA = pairs - tiesA,
    denB = pairs - tiesB;
  const kendallTauB =
    denA === 0n || denB === 0n
      ? null
      : Math.max(
          -1,
          Math.min(1, Number(concordant - discordant) / Math.sqrt(Number(denA) * Number(denB))),
        );
  const totalA = a.reduce((s, x) => s + BigInt(x), 0n),
    totalB = b.reduce((s, x) => s + BigInt(x), 0n);
  let numerator = 0n;
  const denominator = 2n * totalA * totalB;
  for (let i = 0; i < n; i++) {
    const d = BigInt(a[i]!) * totalB - BigInt(b[i]!) * totalA;
    numerator += d < 0n ? -d : d;
  }
  if (denominator !== 0n && numerator > denominator)
    throw new BackendError('Pairwise occurrence conservation failed');
  const totalVariation =
    denominator === 0n ? null : roundExactBinary64Units(numerator * (1n << 1074n), denominator);
  if (denominator !== 0n && totalVariation === null)
    throw new BackendError('Pairwise TV is not representable');
  return {
    kendallTauB,
    totalVariation,
    counts: {
      concordant: concordant.toString(),
      discordant: discordant.toString(),
      tiesA: tiesA.toString(),
      tiesB: tiesB.toString(),
      pairs: pairs.toString(),
    },
    totalVariationExact:
      denominator === 0n
        ? null
        : { numerator: numerator.toString(), denominator: denominator.toString() },
  };
}
