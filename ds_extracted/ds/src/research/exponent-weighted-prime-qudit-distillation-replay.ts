import { createHash } from 'node:crypto';
import type {
  ExponentWeightedPrimeQuditDistillationRequest,
  evaluateExponentWeightedPrimeQuditDistillation,
} from './exponent-weighted-prime-qudit-distillation.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditDistillationReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independently convolve explicit syndrome and normalized logical
 * vectors rather than the producer's packed integer state key. */
export function verifyExponentWeightedPrimeQuditDistillation(
  r: ExponentWeightedPrimeQuditDistillationRequest,
  e: ReturnType<typeof evaluateExponentWeightedPrimeQuditDistillation>,
): ExponentWeightedPrimeQuditDistillationReplayReport {
  try {
    const code = e.code,
      replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code);
    if (
      !replay.valid ||
      !code.distanceAtLeastTwo ||
      JSON.stringify(replay) !== JSON.stringify(e.independentCodeReplay)
    )
      throw new Error('Original weighted puncture evidence withheld');
    const p = code.prime,
      k = code.logicalOutputs,
      h = code.checks.length,
      n = code.physicalInputs,
      safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      n > 128 ||
      r.siteWeights.length !== n ||
      !safe(r.maxStates, 1, 262144) ||
      !safe(r.maxTransitions, 1, 10000000) ||
      !safe(r.maxIntegerBits, 1, 16384) ||
      !Number.isSafeInteger(p ** (h + k)) ||
      p ** (h + k) > r.maxStates
    )
      throw new Error('Invalid original weighted response bounds');
    const checked = (x: bigint) => {
      if (x.toString(2).length > r.maxIntegerBits)
        throw new Error('Original weighted integer budget exceeded');
      return x;
    };
    const ratio = (n: bigint, d: bigint) => {
      if (d === 0n) return null;
      let a = d,
        b = n;
      while (b !== 0n) {
        const t = a % b;
        a = b;
        b = t;
      }
      return { numerator: String(n / a), denominator: String(d / a) };
    };
    type State = { vector: number[]; mass: bigint };
    const zero = Array<number>(h + k).fill(0);
    let population = new Map<string, State>([[zero.join(','), { vector: zero, mass: 1n }]]),
      total = 1n,
      transitions = 0;
    for (let i = 0; i < n; i++) {
      const weights = Array.from(r.siteWeights[i]!);
      if (weights.length !== p || weights.some((x) => !safe(x, 0, 1000000)))
        throw new Error('Invalid original weighted site mass');
      const den = weights.reduce((s, x) => s + BigInt(x), 0n);
      if (den === 0n) throw new Error('Zero weighted site mass');
      total = checked(total * den);
      const next = new Map<string, State>();
      for (let z = 0; z < p; z++) {
        const w = BigInt(weights[z]!);
        if (w === 0n) continue;
        const response = [
          ...code.checks.map((row) => (row[i]! * z) % p),
          ...code.logical.map((row, j) => (row[i]! * z * code.logicalNormalizationRoots[j]!) % p),
        ];
        for (const { vector, mass } of population.values()) {
          if (++transitions > r.maxTransitions) throw new Error('Weighted transition cap exceeded');
          const v = vector.map((x, j) => (x + response[j]!) % p),
            key = v.join(','),
            old = next.get(key);
          next.set(key, { vector: v, mass: checked((old?.mass ?? 0n) + mass * w) });
        }
      }
      population = next;
    }
    if ([...population.values()].reduce((s, x) => s + x.mass, 0n) !== total)
      throw new Error('Independent exact weighted mass conservation mismatch');
    const acceptedLogicalMass: Array<{ key: number; mass: ReturnType<typeof ratio> }> = [],
      marginals = Array<bigint>(k).fill(0n);
    let accepted = 0n,
      any = 0n,
      sum = 0n,
      orderedPair = 0n;
    for (const { vector, mass } of population.values()) {
      if (vector.slice(0, h).some((x) => x !== 0)) continue;
      const logical = vector.slice(h),
        key = logical.reduce((s, x, i) => s + x * p ** i, 0);
      accepted += mass;
      acceptedLogicalMass.push({ key, mass: ratio(mass, total) });
      if (logical.some((x) => x !== 0)) any += mass;
      for (let j = 0; j < k; j++)
        if (logical[j] !== 0) {
          marginals[j] = marginals[j]! + mass;
          sum += mass;
          for (let z = 0; z < k; z++) if (z !== j && logical[z] !== 0) orderedPair += mass;
        }
    }
    acceptedLogicalMass.sort((a, b) => a.key - b.key);
    const certificate = {
      code,
      independentCodeReplay: replay,
      transitions,
      acceptance: ratio(accepted, total),
      conditionalAnyLogicalError: ratio(any, accepted),
      conditionalAverageLogicalError: ratio(sum, accepted * BigInt(k)),
      conditionalMarginals: marginals.map((x) => ratio(x, accepted)),
      conditionalPairError: k > 1 ? ratio(orderedPair, accepted * BigInt(k * (k - 1))) : null,
      acceptedLogicalMass,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, certificate]))
      .digest('hex');
    if (
      JSON.stringify(e) !==
      JSON.stringify({
        ...certificate,
        digest,
        scope:
          'exact-independent-weighted-prime-qudit-Z-noise-normalized-output-frame-ideal-acceptance',
      })
    )
      throw new Error('Original weighted normalized accepted joint distribution or digest differs');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
