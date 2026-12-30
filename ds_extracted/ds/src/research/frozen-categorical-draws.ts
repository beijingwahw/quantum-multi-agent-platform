import { mulberry32 } from '../utils/rng.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

type CategoricalOutcome = {
  readonly id: string;
  readonly syndrome: string;
  readonly probability: { readonly numerator: string; readonly denominator: string };
};

/** Common exact-integer categorical preparation, behind the validated frozen marker. */
export function prepareFrozenCategoricalGroups<T extends CategoricalOutcome>(model: {
  readonly groups: ReadonlyArray<{ readonly outcomes: readonly T[] }>;
  readonly maxRationalBits: number;
}) {
  const gcd = (a: bigint, b: bigint) => {
    while (b !== 0n) [a, b] = [b, a % b];
    return a;
  };
  return model.groups.map((group) => {
    const outcomes = [...group.outcomes]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((e) => ({
        ...e,
        p: parseExactProbabilityFraction(
          e.probability.numerator,
          e.probability.denominator,
          model.maxRationalBits,
        ),
      }));
    let den = 1n;
    for (const e of outcomes) {
      den = (den / gcd(den, e.p.q)) * e.p.q;
      if (den.toString(2).length > 4096)
        throw new RangeError('Decoder categorical draw rational budget exceeded');
    }
    const weights = outcomes.map((e) => e.p.p * (den / e.p.q));
    if (weights.reduce((s, v) => s + v, 0n) !== den)
      throw new Error('Declared categorical draw mass mismatch');
    return { den, outcomes, weights };
  });
}

export class DecoderDrawBudget extends Error {}

/** A bounded deterministic two-stream sampler. Distinct seeds do not authenticate
 * physical IID behavior; confidence is conditional on the stated ideal model. */
export function createBoundedDecoderDraws(
  faultSeed: number,
  markerSeed: number,
  maxRandomWords: number,
) {
  const faultRng = mulberry32(faultSeed),
    markerRng = mulberry32(markerSeed);
  let words = 0,
    rejections = 0;
  function drawBelow(bound: bigint, rng: () => number) {
    if (bound < 1n || bound.toString(2).length > 4097)
      throw new RangeError('Invalid bounded categorical integer draw');
    if (bound === 1n) return 0n;
    const bits = (bound - 1n).toString(2).length,
      parts = Math.ceil(bits / 32),
      mask = (1n << BigInt(bits)) - 1n;
    for (;;) {
      if (parts > maxRandomWords - words) throw new DecoderDrawBudget();
      let v = 0n;
      for (let i = 0; i < parts; i++) {
        v = (v << 32n) | BigInt(Math.floor(rng() * 0x100000000));
        words++;
      }
      v &= mask;
      if (v < bound) return v;
      rejections++;
    }
  }

  return {
    drawFault: (bound: bigint) => drawBelow(bound, faultRng),
    drawMarker: (bound: bigint) => drawBelow(bound, markerRng),
    get words() {
      return words;
    },
    get rejections() {
      return rejections;
    },
  };
}

export function drawFrozenCategorical<T extends CategoricalOutcome>(
  group: {
    readonly den: bigint;
    readonly outcomes: readonly T[];
    readonly weights: readonly bigint[];
  },
  draw: (bound: bigint) => bigint,
): T {
  let ticket = draw(group.den);
  for (const [i, w] of group.weights.entries()) {
    if (ticket < w) return group.outcomes[i]!;
    ticket -= w;
  }
  throw new Error('Categorical sampler selection invariant');
}
