import { createHash } from 'node:crypto';
export interface IntegerMonarchLayer {
  readonly blockSize: number;
  /** Each global output row has block-local weights in channel order. */
  readonly weights: ReadonlyArray<readonly number[]>;
  readonly biases: readonly number[];
  readonly accumulatorBits: number;
  readonly outputRightShift: number;
  readonly leakyRelu: boolean;
}
export interface DecoderMonarchIntegerRequest {
  readonly contextId: string;
  readonly input: readonly number[];
  readonly first: IntegerMonarchLayer;
  /** Intermediate output at position j is firstOutput[permutation[j]]. */
  readonly permutation: readonly number[];
  readonly second: IntegerMonarchLayer;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const abs = (x: bigint) => (x < 0n ? -x : x);
/** Bit-exact declared two-block Monarch step inspired by Rapids
 * arXiv:2611.26447v1. Signed 4-bit weights, signed 8-bit activations,
 * arithmetic-floor shift and optional 1/8 leaky-ReLU, then saturation.
 * All partial sums are conservatively bounded; no FPGA LUT/latency claim. */
export function evaluateDecoderMonarchInteger(input: DecoderMonarchIntegerRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !arr(r.input) ||
    r.input.length < 1 ||
    r.input.length > 256 ||
    !Array.from(r.input).every((x) => int(x, -128, 127)) ||
    !arr(r.permutation) ||
    r.permutation.length !== r.input.length ||
    new Set(r.permutation).size !== r.input.length ||
    !Array.from(r.permutation).every((x) => int(x, 0, r.input.length - 1)) ||
    !int(r.maxWork, 1, 20000000)
  )
    throw new RangeError('Invalid bounded Monarch input or permutation');
  const n = r.input.length;
  let work = 0;
  function layer(spec: IntegerMonarchLayer, values: readonly number[]) {
    const activation: unknown = spec.leakyRelu;
    if (
      !int(spec.blockSize, 1, n) ||
      n % spec.blockSize !== 0 ||
      !int(spec.accumulatorBits, 8, 64) ||
      !int(spec.outputRightShift, 0, 31) ||
      typeof activation !== 'boolean' ||
      !arr(spec.weights) ||
      spec.weights.length !== n ||
      !arr(spec.biases) ||
      spec.biases.length !== n ||
      !Array.from(spec.biases).every(Number.isSafeInteger)
    )
      throw new RangeError('Invalid bounded block-diagonal integer layer');
    const upper = (1n << BigInt(spec.accumulatorBits - 1)) - 1n,
      lower = -upper - 1n;
    let shiftedTerms = 0,
      additions = 0,
      negations = 0,
      saturated = 0,
      staticSafe = true;
    const rows = spec.weights.map((weights, i) => {
      const bias = BigInt(spec.biases[i]!);
      if (
        bias < lower ||
        bias > upper ||
        !arr(weights) ||
        weights.length !== spec.blockSize ||
        !Array.from(weights).every((x) => int(x, -8, 7))
      )
        throw new RangeError('Invalid signed four-bit weight row or bias');
      work += weights.length;
      if (work > r.maxWork) throw new RangeError('Monarch integer work budget exceeded');
      const offset = Math.floor(i / spec.blockSize) * spec.blockSize;
      let sum = bias,
        bound = abs(bias),
        staticBound = abs(bias);
      for (const [j, w] of weights.entries()) {
        const x = BigInt(values[offset + j]!);
        bound += abs(x) * BigInt(Math.abs(w));
        staticBound += 128n * BigInt(Math.abs(w));
        let p = 0n,
          terms = 0;
        for (let bit = 0; bit < 4; bit++)
          if ((Math.abs(w) & (1 << bit)) !== 0) {
            p += x << BigInt(bit);
            terms++;
          }
        if (w < 0) {
          p = -p;
          negations++;
        }
        shiftedTerms += terms;
        additions += Math.max(0, terms - 1);
        if (w !== 0) additions++;
        if (p !== x * BigInt(w)) throw new Error('Shift-add multiplication replay failed');
        sum += p;
      }
      if (bound > upper || sum < lower || sum > upper)
        throw new RangeError('Declared accumulator cannot certify every regrouped partial sum');
      if (staticBound > upper) staticSafe = false;
      let y = sum >> BigInt(spec.outputRightShift);
      if (spec.leakyRelu && y < 0n) y >>= 3n;
      if (y < -128n) {
        y = -128n;
        saturated++;
      } else if (y > 127n) {
        y = 127n;
        saturated++;
      }
      return {
        value: Number(y),
        accumulator: sum.toString(),
        absolutePartialSumBound: bound.toString(),
        allInputBound: staticBound.toString(),
      };
    });
    return {
      values: rows.map((x) => x.value),
      rows,
      shiftedTerms,
      additions,
      negations,
      saturated,
      staticAllInputAccumulatorSafe: staticSafe,
    };
  }
  const first = layer(r.first, r.input),
    intermediate = r.permutation.map((i) => first.values[i]!),
    second = layer(r.second, intermediate);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    first,
    intermediate,
    second,
    output: second.values,
    work,
    scope: 'declared-signed-integer-two-block-monarch-step' as const,
    hardwareAccuracyOrLatencyProved: false as const,
  };
}
