import type { Hash } from 'node:crypto';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { createBoundedDecoderDraws } from './frozen-categorical-draws.js';
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Shared exact integer-ratio sampler for finite numerical binary64 Born
 * weights. It does not claim an exact mathematical or physical distribution. */
export function sampleExactNumericalBornProfile(
  source: {
    readonly probabilities: readonly number[];
    readonly globalOptimalBasisIndices: readonly number[];
  },
  id: string,
  seed: number,
  shots: number,
  maxRandomWords: number,
  digest: Hash,
) {
  const raw = source.probabilities.map(exactBinary64Units),
    divisor = raw.reduce((a, b) => gcd(a, b), 0n);
  if (divisor <= 0n) throw new Error('Empty exact binary64 Born mass');
  let total = 0n;
  const cumulative = raw.map((w) => {
    if (w < 0n) throw new Error('Negative exact Born weight');
    total += w / divisor;
    return total;
  });
  const rng = createBoundedDecoderDraws(seed, (seed ^ 0x9e3779b9) >>> 0, maxRandomWords);
  const optimal = new Set(source.globalOptimalBasisIndices),
    counts = new Map<number, number>();
  let successes = 0;
  for (let shot = 0; shot < shots; shot++) {
    const ticket = rng.drawFault(total);
    let lo = 0,
      hi = cumulative.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ticket < cumulative[m]!) hi = m;
      else lo = m + 1;
    }
    const index = lo,
      success = optimal.has(index);
    counts.set(index, (counts.get(index) ?? 0) + 1);
    if (success) successes++;
    digest.update(JSON.stringify([id, shot, index, success]));
    digest.update('\n');
  }
  return {
    id,
    seed,
    shots,
    optimalSuccesses: successes,
    counts: [...counts]
      .sort(([a], [b]) => a - b)
      .map(([basisIndex, count]) => ({ basisIndex, count })),
    randomWords: rng.words,
  };
}
