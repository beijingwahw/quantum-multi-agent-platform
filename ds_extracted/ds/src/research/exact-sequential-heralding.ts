/** Exact finite rational version of sequential-v1 HEG CDF in
 * arXiv:2612.35472 Appendix C, no memory or real-device assumptions. */
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface ExactSequentialHeraldingRequest {
  readonly weight: number;
  readonly trialProbability: { readonly numerator: string; readonly denominator: string };
  readonly trialSlots: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
export function certifyExactSequentialHeralding(r: ExactSequentialHeraldingRequest) {
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.weight, 1, 128) ||
    !safe(r.trialSlots, 0, 128) ||
    !safe(r.maxRationalBits, 1, 16384) ||
    !safe(r.maxWork, 1, 2000000)
  )
    throw new RangeError('Invalid bounded exact sequential heralding request');
  const bits = r.maxRationalBits,
    p = parseExactProbabilityFraction(
      r.trialProbability.numerator,
      r.trialProbability.denominator,
      bits,
    ),
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted();
    work++;
  };
  const exact = (n: bigint, d: bigint) => {
    charge();
    return exactProbability(n, d, bits);
  };
  const mul = (a: ExactProbability, b: ExactProbability) => exact(a.p * b.p, a.q * b.q);
  const add = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return addExactProbability(a, b, bits);
  };
  const sub = (a: ExactProbability, b: ExactProbability) => exact(a.p * b.q - b.p * a.q, a.q * b.q);
  function pow(a: ExactProbability, n: number) {
    let result = one;
    while (n > 0) {
      if (n % 2 === 1) result = mul(result, a);
      n = Math.floor(n / 2);
      if (n > 0) a = mul(a, a);
    }
    return result;
  }
  const scope =
    'exact-declared-independent-sequential-v1-herald-acquisition-not-logical-qec' as const;
  try {
    let result = zero;
    if (r.weight === 1) result = one;
    else if (r.trialSlots > 0) {
      const fail = sub(one, p),
        failure = [one];
      for (let t = 1; t <= r.trialSlots; t++) failure.push(mul(failure[t - 1]!, fail));
      const success = failure.map((v) => sub(one, v));
      if (r.weight === 2) result = success[r.trialSlots]!;
      else {
        const m = Math.floor(r.weight / 2);
        const all = success.map((v) => pow(v, m));
        const second =
          r.weight % 2 === 1
            ? all
            : success.map((v, t) => {
                // m*q*(1-q)^(m-1) is a disjoint union of m choices.
                const term = mul(failure[t]!, pow(v, m - 1));
                return add(all[t]!, exact(term.p * BigInt(m), term.q));
              });
        for (let t = 1; t < r.trialSlots; t++)
          result = add(result, mul(sub(all[t]!, all[t - 1]!), second[r.trialSlots - t]!));
      }
    }
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        weight: r.weight,
        trialSlots: r.trialSlots,
        trialProbability: serializeExactProbability(p),
        success: serializeExactProbability(result),
        work,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
