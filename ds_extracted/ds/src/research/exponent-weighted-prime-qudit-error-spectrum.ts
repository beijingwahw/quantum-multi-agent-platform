import { createHash } from 'node:crypto';
import {
  deriveExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureRequest,
} from './exponent-weighted-prime-qudit-puncture.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditErrorSpectrumRequest {
  readonly code: ExponentWeightedPrimeQuditPunctureRequest;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxIntegerBits: number;
}
/** Exact complete uniform-input error-weight spectrum. Track the original
 * Z error weight jointly with syndrome and normalized logical response,
 * counting all field strings once within bounded state/transition caps. */
export function certifyExponentWeightedPrimeQuditErrorSpectrum(
  input: ExponentWeightedPrimeQuditErrorSpectrumRequest,
) {
  const r = structuredClone(input),
    code = deriveExponentWeightedPrimeQuditPuncture(r.code),
    replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code),
    scope = 'exact-weighted-prime-qudit-uniform-Z-error-weight-spectrum' as const;
  if (!replay.valid)
    return {
      status: 'weighted-error-spectrum-code-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const p = code.prime,
    n = code.physicalInputs,
    h = code.checks.length,
    k = code.logicalOutputs,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 128 ||
    !safe(r.maxStates, 1, 262144) ||
    !safe(r.maxTransitions, 1, 20000000) ||
    !safe(r.maxIntegerBits, 1, 32768)
  )
    throw new RangeError('Invalid weighted error spectrum bounds');
  const size = p ** (h + k);
  if (!Number.isSafeInteger(size) || BigInt(size) * BigInt(n + 1) > BigInt(r.maxStates))
    return {
      status: 'weighted-error-spectrum-state-cap-withheld' as const,
      scope,
      certificate: null,
    };
  const checked = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Weighted error spectrum integer budget exceeded');
    return x;
  };
  const powers = Array.from({ length: h + k }, (_, i) => p ** i),
    rows = [
      ...code.checks,
      ...code.logical.map((row, j) => row.map((x) => (x * code.logicalNormalizationRoots[j]!) % p)),
    ];
  let masses = new Map<number, bigint>([[0, 1n]]),
    transitions = 0;
  try {
    for (let i = 0; i < n; i++) {
      const next = new Map<number, bigint>();
      for (const [key, mass] of masses) {
        const w = Math.floor(key / size),
          state = key % size;
        for (let error = 0; error < p; error++) {
          if (++transitions > r.maxTransitions)
            return {
              status: 'weighted-error-spectrum-transition-cap-withheld' as const,
              scope,
              certificate: null,
            };
          let dest = (w + (error === 0 ? 0 : 1)) * size;
          for (let j = 0; j < rows.length; j++)
            dest +=
              (((Math.floor(state / powers[j]!) % p) + rows[j]![i]! * error) % p) * powers[j]!;
          next.set(dest, checked((next.get(dest) ?? 0n) + mass));
        }
      }
      masses = next;
    }
    const byWeight = Array.from({ length: n + 1 }, () => ({
        total: 0n,
        accepted: 0n,
        any: 0n,
        marginals: Array<bigint>(k).fill(0n),
        pairs: 0n,
      })),
      synMod = p ** h;
    for (const [key, mass] of masses) {
      const w = Math.floor(key / size),
        state = key % size,
        row = byWeight[w]!;
      row.total = checked(row.total + mass);
      if (state % synMod !== 0) continue;
      row.accepted = checked(row.accepted + mass);
      const logical = state / synMod;
      if (logical !== 0) row.any = checked(row.any + mass);
      let wrong = 0;
      for (let j = 0; j < k; j++)
        if (Math.floor(logical / p ** j) % p !== 0) {
          row.marginals[j] = checked(row.marginals[j]! + mass);
          wrong++;
        }
      row.pairs = checked(row.pairs + BigInt(wrong * (wrong - 1)) * mass);
    }
    let binomial = 1n;
    for (let w = 0; w <= n; w++) {
      if (w > 0) binomial = (binomial * BigInt(n - w + 1)) / BigInt(w);
      if (byWeight[w]!.total !== checked(binomial * BigInt(p - 1) ** BigInt(w)))
        throw new Error('Original error-weight population not conserved');
    }
    const spectrum = byWeight.map((row, weight) => ({
      weight,
      totalVectors: String(row.total),
      acceptedVectors: String(row.accepted),
      nontrivialLogicalVectors: String(row.any),
      perOutputLogicalErrorVectors: row.marginals.map(String),
      orderedPairErrorVectors: String(row.pairs),
    }));
    const firstNontrivialWeight =
      spectrum.find((row) => row.nontrivialLogicalVectors !== '0')?.weight ?? null;
    const digest = createHash('sha256')
      .update(JSON.stringify([r, code, replay, transitions, spectrum, firstNontrivialWeight]))
      .digest('hex');
    return {
      status: 'certified-exact-weighted-uniform-Z-error-spectrum' as const,
      scope,
      certificate: {
        code,
        independentCodeReplay: replay,
        transitions,
        spectrum,
        firstNontrivialWeight,
        digest,
        uniformNonzeroZPowersRequired: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof RangeError && error.message.includes('integer budget exceeded'))
      return {
        status: 'weighted-error-spectrum-integer-cap-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
