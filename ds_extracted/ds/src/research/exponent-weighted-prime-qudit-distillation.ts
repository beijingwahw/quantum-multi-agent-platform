import { createHash } from 'node:crypto';
import {
  deriveExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureRequest,
} from './exponent-weighted-prime-qudit-puncture.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditDistillationRequest {
  readonly code: ExponentWeightedPrimeQuditPunctureRequest;
  /** Independent categorical Z errors in each actual exponent-specific
   * physical site's frame. No unprovided input-state conversion inferred. */
  readonly siteWeights: ReadonlyArray<readonly number[]>;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxIntegerBits: number;
}
const ratio = (n: bigint, d: bigint) => {
  if (d === 0n) return null;
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: String(n / a), denominator: String(d / a) };
};
/** Exact finite categorical weighted-code distribution, including
 * normalized reference-output Z frame via original cube-root factors. */
export function evaluateExponentWeightedPrimeQuditDistillation(
  input: ExponentWeightedPrimeQuditDistillationRequest,
) {
  const r = structuredClone(input),
    code = deriveExponentWeightedPrimeQuditPuncture(r.code),
    replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code);
  if (!replay.valid || !code.distanceAtLeastTwo)
    throw new RangeError('Weighted code proof or single-site Z detection withheld');
  const p = code.prime,
    k = code.logicalOutputs,
    h = code.checks.length,
    n = code.physicalInputs;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 128 ||
    r.siteWeights.length !== n ||
    !safe(r.maxStates, 1, 262144) ||
    !safe(r.maxTransitions, 1, 10000000) ||
    !safe(r.maxIntegerBits, 1, 16384)
  )
    throw new RangeError('Invalid bounded weighted qudit convolution');
  const size = p ** (h + k);
  if (!Number.isSafeInteger(size) || size > r.maxStates)
    throw new RangeError('Weighted qudit state cap exceeded');
  const checked = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Weighted qudit integer budget exceeded');
    return x;
  };
  const powers = Array.from({ length: h + k }, (_, i) => p ** i),
    rows = [
      ...code.checks,
      ...code.logical.map((row, i) => row.map((x) => (x * code.logicalNormalizationRoots[i]!) % p)),
    ];
  let masses = new Map<number, bigint>([[0, 1n]]),
    total = 1n,
    transitions = 0;
  for (let i = 0; i < n; i++) {
    const raw = r.siteWeights[i]!;
    if (raw.length !== p || raw.some((x) => !safe(x, 0, 1000000)))
      throw new RangeError('Invalid original weighted qudit site mass');
    const weights = raw.map(BigInt),
      den = weights.reduce((a, b) => a + b, 0n);
    if (den === 0n) throw new RangeError('Zero original weighted qudit site mass');
    total = checked(total * den);
    const next = new Map<number, bigint>();
    for (const [state, mass] of masses)
      for (let z = 0; z < p; z++) {
        const w = weights[z]!;
        if (w === 0n) continue;
        if (++transitions > r.maxTransitions)
          throw new RangeError('Weighted qudit transition cap exceeded');
        let key = 0;
        for (let j = 0; j < rows.length; j++)
          key += (((Math.floor(state / powers[j]!) % p) + rows[j]![i]! * z) % p) * powers[j]!;
        next.set(key, checked((next.get(key) ?? 0n) + mass * w));
      }
    masses = next;
  }
  if ([...masses.values()].reduce((a, b) => a + b, 0n) !== total)
    throw new Error('Weighted qudit exact mass conservation failed');
  const synMod = p ** h,
    acceptedMass: Array<{ key: number; mass: ReturnType<typeof ratio> }> = [],
    marginals = Array<bigint>(k).fill(0n);
  let accepted = 0n,
    any = 0n,
    sumErrors = 0n,
    pairs = 0n;
  for (const [key, mass] of masses) {
    if (key % synMod !== 0) continue;
    accepted += mass;
    const logicalKey = key / synMod;
    acceptedMass.push({ key: logicalKey, mass: ratio(mass, total) });
    if (logicalKey !== 0) any += mass;
    let wrong = 0;
    for (let j = 0; j < k; j++)
      if (Math.floor(logicalKey / p ** j) % p !== 0) {
        marginals[j] = marginals[j]! + mass;
        wrong++;
      }
    sumErrors += BigInt(wrong) * mass;
    pairs += BigInt(wrong * (wrong - 1)) * mass;
  }
  acceptedMass.sort((a, b) => a.key - b.key);
  const certificate = {
    code,
    independentCodeReplay: replay,
    transitions,
    acceptance: ratio(accepted, total),
    conditionalAnyLogicalError: ratio(any, accepted),
    conditionalAverageLogicalError: ratio(sumErrors, accepted * BigInt(k)),
    conditionalMarginals: marginals.map((x) => ratio(x, accepted)),
    conditionalPairError: k > 1 ? ratio(pairs, accepted * BigInt(k * (k - 1))) : null,
    acceptedLogicalMass: acceptedMass,
  };
  return {
    ...certificate,
    digest: createHash('sha256')
      .update(JSON.stringify([r, certificate]))
      .digest('hex'),
    scope:
      'exact-independent-weighted-prime-qudit-Z-noise-normalized-output-frame-ideal-acceptance' as const,
  };
}
