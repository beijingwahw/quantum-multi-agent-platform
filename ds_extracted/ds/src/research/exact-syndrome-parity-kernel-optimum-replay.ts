import { createHash } from 'node:crypto';
import type {
  ExactSyndromeParityKernelOptimumRequest,
  optimizeExactSyndromeParityKernel,
} from './exact-syndrome-parity-kernel-optimum.js';
type Result = ReturnType<typeof optimizeExactSyndromeParityKernel>;
/** Verify the supplied kernel, then independently enumerate all
 * reduced-row-echelon subspaces of any larger dimension. This is a
 * finite exact lower certificate, not a heuristic rank estimate. */
export function verifyExactSyndromeParityKernel(
  r: ExactSyndromeParityKernelOptimumRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
      w = r.syndromeBits,
      N = 2 ** w;
    if (
      !Object.is(p.status, 'certified-exact-syndrome-parity-kernel-optimum') ||
      !Object.is(
        p.scope,
        'finite-exhaustive-largest-difference-free-syndrome-kernel-minimum-linear-parity-rank',
      ) ||
      !valid(w, 1, 12) ||
      !valid(r.maximumSearchWork, 1, 100000000) ||
      !valid(r.maximumReplayWork, 1, 100000000) ||
      r.allowedSyndromes.length < 1 ||
      r.allowedSyndromes.length > N ||
      r.allowedSyndromes.some((x) => !valid(x, 0, N - 1)) ||
      new Set(r.allowedSyndromes).size !== r.allowedSyndromes.length ||
      !valid(c.work, 1, r.maximumSearchWork) ||
      !Object.is(c.exhaustiveMinimumEstablished, true) ||
      !Object.is(c.hardwareRecoveryEstablished, false)
    )
      return fail('scope or bounds');
    const s = [...r.allowedSyndromes].sort((a, b) => a - b),
      diff = new Set<number>();
    let work = 0;
    for (let i = 0; i < s.length; i++)
      for (let j = 0; j < i; j++) {
        if (++work > r.maximumReplayWork)
          return {
            status: 'independent-syndrome-kernel-work-withheld' as const,
            certificate: null,
          };
        diff.add(s[i]! ^ s[j]!);
      }
    const info = s.length <= 1 ? 0 : (s.length - 1).toString(2).length;
    const span = (rows: readonly number[]) => {
      let v = [0];
      for (const a of rows) v = v.concat(v.map((x) => x ^ a));
      return v;
    };
    const dim = c.kernelBasis.length,
      K = span(c.kernelBasis);
    if (
      c.kernelBasis.some((x) => !valid(x, 1, N - 1)) ||
      new Set(K).size !== K.length ||
      K.some((x) => diff.has(x)) ||
      c.differenceCount !== diff.size ||
      c.informationMinimumRows !== info ||
      c.minimumParityRows !== w - dim ||
      c.selectedParityMasks.length !== c.minimumParityRows ||
      c.selectedParityMasks.some((x) => !valid(x, 1, N - 1)) ||
      new Set(span(c.selectedParityMasks)).size !== 2 ** c.selectedParityMasks.length
    )
      return fail('ker or row rank invalid');
    const parity = (x: number) => {
      let y = 0;
      while (x) {
        y ^= x & 1;
        x >>>= 1;
      }
      return y;
    };
    if (c.kernelBasis.some((x) => c.selectedParityMasks.some((y) => parity(x & y) !== 0)))
      return fail('kernel not annihilated');
    const signatures = s.map((syndrome) => ({
      syndrome,
      signature: c.selectedParityMasks.reduce((a, m, i) => a + parity(syndrome & m) * 2 ** i, 0),
    }));
    if (
      JSON.stringify(signatures) !== JSON.stringify(c.signatures) ||
      new Set(signatures.map((x) => x.signature)).size !== s.length ||
      c.attempts.length !== w - info - dim + 1 ||
      c.attempts.some(
        (x, i) =>
          x.dimension !== w - info - i ||
          !valid(x.visited, 1, r.maximumSearchWork) ||
          x.found !== (x.dimension === dim),
      )
    )
      return fail('signature or search census mismatch');
    // Only one dimension larger is enough to exclude all larger kernels.
    const target = dim + 1;
    if (target <= w - info) {
      const state = { found: false, exhausted: false };
      const enumerate = (start: number, pivots: number[]) => {
        if (state.found || state.exhausted) return;
        if (pivots.length < target) {
          for (let j = start; j <= w - (target - pivots.length); j++)
            enumerate(j + 1, [...pivots, j]);
          return;
        }
        const free: Array<{ row: number; col: number }> = [];
        for (let i = 0; i < target; i++)
          for (let j = pivots[i]! + 1; j < w; j++)
            if (!pivots.includes(j)) free.push({ row: i, col: j });
        const rows = pivots.map((q) => 1 << q);
        const fill = (i: number) => {
          if (state.found || state.exhausted) return;
          if (++work > r.maximumReplayWork) {
            state.exhausted = true;
            return;
          }
          if (i === free.length) {
            const K = span(rows);
            if (K.every((x) => !diff.has(x))) state.found = true;
            return;
          }
          const e = free[i]!;
          fill(i + 1);
          rows[e.row] = rows[e.row]! ^ (1 << e.col);
          fill(i + 1);
          rows[e.row] = rows[e.row]! ^ (1 << e.col);
        };
        fill(0);
      };
      enumerate(0, []);
      if (state.exhausted)
        return { status: 'independent-syndrome-kernel-work-withheld' as const, certificate: null };
      if (state.found) return fail('larger admissible kernel exists');
    }
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('artifact digest mismatch');
    return {
      status: 'verified-exact-syndrome-parity-kernel-optimum' as const,
      certificate: {
        artifactDigest,
        minimumParityRows: c.minimumParityRows,
        independentReducedRowEchelonExclusion: true as const,
        replayWork: work,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid kernel proof');
  }
}
