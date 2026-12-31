import { createHash } from 'node:crypto';
export interface FiniteSyndromeParityCompressionRequest {
  readonly syndromeBits: number;
  readonly allowedSyndromes: readonly number[];
  readonly maximumParityRows: number;
  readonly maximumWork: number;
}
const safe = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
const parity = (x: number) => {
  x ^= x >>> 16;
  x ^= x >>> 8;
  x ^= x >>> 4;
  return (0x6996 >>> (x & 15)) & 1;
};
const log = (n: number) => (n <= 1 ? 0 : (n - 1).toString(2).length);
/** Constructive finite version of the parity-separation argument in
 * arXiv:2612.48678 Theorem 2, Eq. (22). Greedy exact difference hitting
 * provides a verified feasible measurement set; its size is only claimed
 * minimal if it attains the elementary information bound. */
export function compressFiniteSyndromeParities(input: FiniteSyndromeParityCompressionRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-correctable-syndrome-separation-by-binary-linear-parity-measurements' as const,
    width = r.syndromeBits,
    size = 2 ** width;
  if (
    !safe(width, 1, 16) ||
    !safe(r.maximumParityRows, 0, width) ||
    !safe(r.maximumWork, 1, 100000000) ||
    r.allowedSyndromes.length < 1 ||
    r.allowedSyndromes.length > 4096 ||
    r.allowedSyndromes.some((x) => !safe(x, 0, size - 1)) ||
    new Set(r.allowedSyndromes).size !== r.allowedSyndromes.length
  )
    throw new RangeError('Invalid finite syndrome menu');
  const allowed = [...r.allowedSyndromes].sort((a, b) => a - b),
    differences = new Set<number>();
  let work = 0;
  for (let i = 0; i < allowed.length; i++)
    for (let j = 0; j < i; j++) {
      if (++work > r.maximumWork)
        return { status: 'syndrome-parity-work-withheld' as const, scope, certificate: null };
      differences.add(allowed[i]! ^ allowed[j]!);
    }
  const differenceCount = differences.size,
    rows: number[] = [],
    coveredCounts: number[] = [];
  while (differences.size > 0 && rows.length < r.maximumParityRows) {
    let best = 0,
      score = 0;
    for (let mask = 1; mask < size; mask++) {
      let hit = 0;
      for (const x of differences) {
        if (++work > r.maximumWork)
          return { status: 'syndrome-parity-work-withheld' as const, scope, certificate: null };
        hit += parity(mask & x);
      }
      if (hit > score) {
        score = hit;
        best = mask;
      }
    }
    if (best === 0) throw new Error('Nonzero syndrome difference has no separating parity');
    rows.push(best);
    coveredCounts.push(score);
    for (const x of differences) if (parity(best & x)) differences.delete(x);
  }
  const signatures = allowed.map((s) => ({
    syndrome: s,
    signature: rows.reduce((a, p, i) => a + parity(s & p) * 2 ** i, 0),
  }));
  const separated = differences.size === 0,
    informationLower = log(allowed.length),
    optimal = separated && rows.length === informationLower;
  const payload = {
    selectedParityMasks: rows,
    newlySeparatedDifferenceCounts: coveredCounts,
    allowedSyndromeCount: allowed.length,
    distinctNonzeroDifferenceCount: differenceCount,
    remainingDifferenceCount: differences.size,
    witnessRemainingDifference: [...differences].sort((a, b) => a - b)[0] ?? null,
    signatures,
    informationTheoreticMinimumRows: informationLower,
    allDeclaredSyndromesSeparated: separated,
    minimumRowCountEstablished: optimal,
    work,
    hardwareRecoveryEstablished: false as const,
  };
  return {
    status: separated
      ? ('certified-finite-syndrome-parity-compression' as const)
      : ('syndrome-parity-greedy-cap-not-established' as const),
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
