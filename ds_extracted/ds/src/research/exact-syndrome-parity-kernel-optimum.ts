import { createHash } from 'node:crypto';
export interface ExactSyndromeParityKernelOptimumRequest {
  readonly syndromeBits: number;
  readonly allowedSyndromes: readonly number[];
  readonly maximumSearchWork: number;
  readonly maximumReplayWork: number;
}
const safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const parity = (x: number) => {
  x ^= x >>> 8;
  x ^= x >>> 4;
  return (0x6996 >>> (x & 15)) & 1;
};
/** A linear parity map separates the declared syndrome set precisely when
 * its kernel contains no nonzero pair difference. Exhaustively find the
 * largest difference-free binary subspace, not merely a greedy cover. */
export function optimizeExactSyndromeParityKernel(input: ExactSyndromeParityKernelOptimumRequest) {
  const r = structuredClone(input),
    scope =
      'finite-exhaustive-largest-difference-free-syndrome-kernel-minimum-linear-parity-rank' as const,
    w = r.syndromeBits,
    N = 2 ** w;
  if (
    !safe(w, 1, 12) ||
    !safe(r.maximumSearchWork, 1, 100000000) ||
    !safe(r.maximumReplayWork, 1, 100000000) ||
    r.allowedSyndromes.length < 1 ||
    r.allowedSyndromes.length > N ||
    r.allowedSyndromes.some((x) => !safe(x, 0, N - 1)) ||
    new Set(r.allowedSyndromes).size !== r.allowedSyndromes.length
  )
    throw new RangeError('Invalid exact syndrome kernel request');
  const s = [...r.allowedSyndromes].sort((a, b) => a - b),
    D = new Set<number>();
  let work = 0;
  for (let i = 0; i < s.length; i++)
    for (let j = 0; j < i; j++) {
      if (++work > r.maximumSearchWork)
        return {
          status: 'exact-syndrome-kernel-search-work-withheld' as const,
          scope,
          certificate: null,
        };
      D.add(s[i]! ^ s[j]!);
    }
  const available = Array.from({ length: N - 1 }, (_, i) => i + 1).filter((x) => !D.has(x)),
    info = s.length <= 1 ? 0 : (s.length - 1).toString(2).length;
  const attempts: Array<{ dimension: number; visited: number; found: boolean }> = [];
  let basis: number[] | null = null;
  for (let dim = w - info; dim >= 0; dim--) {
    let visited = 0;
    const state = { exhausted: false };
    const search = (start: number, span: number[], selected: number[]): number[] | null => {
      visited++;
      if (++work > r.maximumSearchWork) {
        state.exhausted = true;
        return null;
      }
      if (selected.length === dim) return selected;
      for (let i = start; i < available.length; i++) {
        const x = available[i]!;
        if (span.includes(x)) continue;
        const extend = [] as number[];
        let ok = true;
        for (const y of span) {
          if (++work > r.maximumSearchWork) {
            state.exhausted = true;
            return null;
          }
          const v = x ^ y;
          if (D.has(v)) {
            ok = false;
            break;
          }
          extend.push(v);
        }
        if (ok) {
          const found = search(i + 1, [...span, ...extend], [...selected, x]);
          if (found) return found;
          if (state.exhausted) return null;
        }
      }
      return null;
    };
    const found = search(0, [0], []);
    if (state.exhausted)
      return {
        status: 'exact-syndrome-kernel-search-work-withheld' as const,
        scope,
        certificate: null,
      };
    attempts.push({ dimension: dim, visited, found: found !== null });
    if (found !== null) {
      basis = found;
      break;
    }
  }
  if (basis === null) throw new Error('Zero-dimensional kernel is always feasible');
  const selected: number[] = [];
  let span = [0];
  for (let m = 1; m < N && selected.length < w - basis.length; m++) {
    if (basis.some((b) => parity(m & b) !== 0) || span.includes(m)) continue;
    selected.push(m);
    span = [...span, ...span.map((x) => x ^ m)];
  }
  const signatures = s.map((x) => ({
    syndrome: x,
    signature: selected.reduce((a, m, i) => a + parity(m & x) * 2 ** i, 0),
  }));
  if (
    selected.length !== w - basis.length ||
    new Set(signatures.map((x) => x.signature)).size !== s.length
  )
    throw new Error('Optimal kernel annihilator failed');
  const payload = {
    differenceCount: D.size,
    informationMinimumRows: info,
    attempts,
    kernelBasis: basis,
    minimumParityRows: selected.length,
    selectedParityMasks: selected,
    signatures,
    exhaustiveMinimumEstablished: true as const,
    work,
    hardwareRecoveryEstablished: false as const,
  };
  return {
    status: 'certified-exact-syndrome-parity-kernel-optimum' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
