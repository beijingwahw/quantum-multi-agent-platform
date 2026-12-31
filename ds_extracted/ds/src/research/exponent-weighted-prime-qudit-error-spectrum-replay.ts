import { createHash } from 'node:crypto';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
import type {
  ExponentWeightedPrimeQuditErrorSpectrumRequest,
  certifyExponentWeightedPrimeQuditErrorSpectrum,
} from './exponent-weighted-prime-qudit-error-spectrum.js';
export type ExponentWeightedPrimeQuditErrorSpectrumReport = ReturnType<
  typeof certifyExponentWeightedPrimeQuditErrorSpectrum
>;
export function verifyExponentWeightedPrimeQuditErrorSpectrum(
  input: ExponentWeightedPrimeQuditErrorSpectrumRequest,
  claimed: ExponentWeightedPrimeQuditErrorSpectrumReport,
) {
  const r = structuredClone(input),
    e = structuredClone(claimed),
    c = e.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const code = c.code,
      replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code);
    if (!replay.valid || JSON.stringify(replay) !== JSON.stringify(c.independentCodeReplay))
      return mismatch('Original weighted code replay differs');
    const p = code.prime,
      n = code.physicalInputs,
      h = code.checks.length,
      k = code.logicalOutputs,
      safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      n > 128 ||
      !safe(r.maxStates, 1, 262144) ||
      !safe(r.maxTransitions, 1, 20000000) ||
      !safe(r.maxIntegerBits, 1, 32768) ||
      !Number.isSafeInteger(p ** (h + k)) ||
      BigInt(p ** (h + k)) * BigInt(n + 1) > BigInt(r.maxStates)
    )
      return mismatch('Original combined spectrum bounds exceeded');
    const checked = (x: bigint) => {
      if (x.toString(2).length > r.maxIntegerBits)
        throw new Error('Original spectrum integer budget exceeded');
      return x;
    };
    type State = { weight: number; v: number[]; mass: bigint };
    const zero = Array<number>(h + k).fill(0);
    let population = new Map<string, State>([
        ['0:' + zero.join(','), { weight: 0, v: zero, mass: 1n }],
      ]),
      transitions = 0;
    for (let i = 0; i < n; i++) {
      const next = new Map<string, State>();
      for (let error = 0; error < p; error++) {
        const response = [
          ...code.checks.map((row) => (row[i]! * error) % p),
          ...code.logical.map(
            (row, j) => (row[i]! * error * code.logicalNormalizationRoots[j]!) % p,
          ),
        ];
        for (const state of population.values()) {
          if (++transitions > r.maxTransitions)
            return mismatch('Original spectrum transition cap exceeded');
          const weight = state.weight + (error === 0 ? 0 : 1),
            v = state.v.map((x, j) => (x + response[j]!) % p),
            key = weight + ':' + v.join(',');
          next.set(key, { weight, v, mass: checked((next.get(key)?.mass ?? 0n) + state.mass) });
        }
      }
      population = next;
    }
    const counts = Array.from({ length: n + 1 }, () => ({
      total: 0n,
      accepted: 0n,
      any: 0n,
      marginals: Array<bigint>(k).fill(0n),
      pairs: 0n,
    }));
    for (const state of population.values()) {
      const row = counts[state.weight]!;
      row.total = checked(row.total + state.mass);
      if (state.v.slice(0, h).some((x) => x !== 0)) continue;
      row.accepted = checked(row.accepted + state.mass);
      const logical = state.v.slice(h);
      if (logical.some((x) => x !== 0)) row.any = checked(row.any + state.mass);
      for (let i = 0; i < k; i++)
        if (logical[i] !== 0) {
          row.marginals[i] = checked(row.marginals[i]! + state.mass);
          for (let j = 0; j < k; j++)
            if (j !== i && logical[j] !== 0) row.pairs = checked(row.pairs + state.mass);
        }
    }
    const spectrum = counts.map((row, weight) => {
      let choose = 1n;
      for (let i = 0; i < weight; i++) choose = (choose * BigInt(n - i)) / BigInt(i + 1);
      if (row.total !== checked(choose * BigInt(p - 1) ** BigInt(weight)))
        throw new Error('Original per-weight exact population mismatch');
      return {
        weight,
        totalVectors: String(row.total),
        acceptedVectors: String(row.accepted),
        nontrivialLogicalVectors: String(row.any),
        perOutputLogicalErrorVectors: row.marginals.map(String),
        orderedPairErrorVectors: String(row.pairs),
      };
    });
    const firstNontrivialWeight =
      spectrum.find((row) => row.nontrivialLogicalVectors !== '0')?.weight ?? null;
    const digest = createHash('sha256')
      .update(JSON.stringify([r, code, replay, transitions, spectrum, firstNontrivialWeight]))
      .digest('hex');
    if (
      !Object.is(e.status, 'certified-exact-weighted-uniform-Z-error-spectrum') ||
      !Object.is(e.scope, 'exact-weighted-prime-qudit-uniform-Z-error-weight-spectrum') ||
      JSON.stringify([
        c.transitions,
        c.spectrum,
        c.firstNontrivialWeight,
        c.digest,
        c.uniformNonzeroZPowersRequired,
        c.hardwareExecuted,
      ]) !== JSON.stringify([transitions, spectrum, firstNontrivialWeight, digest, true, false])
    )
      return mismatch('Independent complete weighted spectrum, first weight or scope mismatch');
    return {
      status: 'verified-exact-weighted-uniform-Z-error-spectrum' as const,
      certificate: { digest, spectrum, firstNontrivialWeight, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
