import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CssFiniteStochasticSingleShotMemoryRequest {
  readonly qubits: number;
  readonly checkRows: readonly string[];
  readonly stabilizerRows: readonly string[];
  readonly decoder: ReadonlyArray<{ readonly syndrome: string; readonly correction: string }>;
  readonly rounds: number;
  readonly dataFlip: Fraction;
  readonly syndromeFlip: Fraction;
  readonly maxIntegerBits: number;
  readonly maxCensusStates: number;
  readonly maxTransitions: number;
}
const count = (x: number) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
const mask = (row: string) => Array.from(row).reduce((s, b, i) => s | (b === '1' ? 1 << i : 0), 0);
const bits = (v: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((v & (1 << i)) !== 0 ? '1' : '0')).join('');
/** Exact finite binary Pauli memory recurrence. Independently declared
 * homogeneous Bernoulli data flips and syndrome bit flips are applied per
 * cycle, the supplied decoder is used without hidden repair, and an ideal
 * final minimum-weight syndrome recovery measures residual logical failure.
 * This is a phenomenological finite sector model, not local CPTP noise. */
export function evaluateCssFiniteStochasticSingleShotMemory(
  input: CssFiniteStochasticSingleShotMemoryRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-finite-binary-Pauli-memory-with-declared-IID-data-syndrome-noise-and-ideal-terminal-recovery' as const;
  const n = r.qubits,
    m = r.checkRows.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, len: number) =>
      typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    r.stabilizerRows.length > 12 ||
    !safe(r.rounds, 1, 64) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxCensusStates, 1, 4096) ||
    !safe(r.maxTransitions, 1, 2_000_000) ||
    [...r.checkRows, ...r.stabilizerRows].some((s) => !valid(s, n) || !s.includes('1')) ||
    r.decoder.length > 2 ** m
  )
    throw new RangeError('Invalid bounded finite CSS memory request');
  const H = r.checkRows.map(mask),
    S = r.stabilizerRows.map(mask);
  if (H.some((h) => S.some((s) => count(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting finite memory sector');
  if (2 ** n > r.maxCensusStates || 2 ** m > r.maxCensusStates)
    return { status: 'census-budget-exhausted' as const, scope, certificate: null };
  const p = parseExactProbabilityFraction(
      r.dataFlip.numerator,
      r.dataFlip.denominator,
      r.maxIntegerBits,
    ),
    q = parseExactProbabilityFraction(
      r.syndromeFlip.numerator,
      r.syndromeFlip.denominator,
      r.maxIntegerBits,
    );
  const decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(mask(row.syndrome)))
      throw new RangeError('Invalid duplicate finite memory decoder row');
    decoder.set(mask(row.syndrome), mask(row.correction));
  }
  if (decoder.size !== 2 ** m)
    return { status: 'decoder-table-incomplete' as const, scope, certificate: null };
  const basis = Array<number>(n).fill(0);
  for (let s of S)
    for (let i = n - 1; i >= 0 && s !== 0; i--)
      if ((s & (1 << i)) !== 0) {
        if (basis[i] !== 0) s ^= basis[i]!;
        else {
          basis[i] = s;
          break;
        }
      }
  const canonical = (e: number) => {
    for (let i = n - 1; i >= 0; i--) if ((e & (1 << i)) !== 0 && basis[i] !== 0) e ^= basis[i]!;
    return e;
  };
  const syndrome = (e: number) =>
    H.reduce((a, h, i) => a | (count(e & h) % 2 !== 0 ? 1 << i : 0), 0);
  const idealRecovery = new Map<number, { candidate: number; weight: number }>(),
    classes = new Set<number>();
  for (let e = 0; e < 2 ** n; e++) {
    const s = syndrome(e),
      w = count(e),
      old = idealRecovery.get(s);
    if (!old || w < old.weight) idealRecovery.set(s, { candidate: e, weight: w });
    classes.add(canonical(e));
  }
  let transitions = 0;
  class Exhausted extends Error {}
  const check = (v: bigint) => {
    if (v.toString(2).length > r.maxIntegerBits) throw new Exhausted();
    return v;
  };
  const charge = () => {
    if (transitions === r.maxTransitions) throw new Exhausted();
    transitions++;
  };
  const probabilityWeights = (size: number, v: typeof p) =>
    Array.from({ length: size + 1 }, (_, i) =>
      check(check(v.p ** BigInt(i)) * check((v.q - v.p) ** BigInt(size - i))),
    );
  try {
    const dw = probabilityWeights(n, p),
      sw = probabilityWeights(m, q),
      data = new Map<number, bigint>(),
      faults = new Map<number, bigint>();
    for (let e = 0; e < 2 ** n; e++) {
      charge();
      const w = dw[count(e)]!;
      if (w === 0n) continue;
      const k = canonical(e);
      data.set(k, check((data.get(k) ?? 0n) + w));
    }
    for (let u = 0; u < 2 ** m; u++) {
      charge();
      const w = sw[count(u)]!;
      if (w !== 0n) faults.set(u, w);
    }
    const periodDen = check(check(p.q ** BigInt(n)) * check(q.q ** BigInt(m)));
    if (
      [...data.values()].reduce((a, b) => a + b, 0n) *
        [...faults.values()].reduce((a, b) => a + b, 0n) !==
      periodDen
    )
      throw new Error('Finite memory noise population normalization mismatch');
    let den = 1n,
      states = new Map<number, bigint>([[0, 1n]]),
      alive = new Map<number, bigint>([[0, 1n]]);
    const terminalFailure = (e: number) =>
      canonical(e ^ idealRecovery.get(syndrome(e))!.candidate) !== 0;
    const rounds = [];
    for (let round = 1; round <= r.rounds; round++) {
      const next = new Map<number, bigint>(),
        nextAlive = new Map<number, bigint>();
      den = check(den * periodDen);
      let correctionWeightMass = 0n;
      for (const [e, mass] of states)
        for (const [f, dw] of data)
          for (const [u, sw] of faults) {
            charge();
            const error = canonical(e ^ f),
              correction = decoder.get(syndrome(error) ^ u)!;
            const residual = canonical(error ^ correction),
              add = check(check(mass * dw) * sw);
            next.set(residual, check((next.get(residual) ?? 0n) + add));
            correctionWeightMass = check(
              correctionWeightMass + check(add * BigInt(count(correction))),
            );
            const live = alive.get(e) ?? 0n;
            if (live > 0n && !terminalFailure(residual)) {
              charge();
              const liveAdd = check(check(live * dw) * sw);
              nextAlive.set(residual, check((nextAlive.get(residual) ?? 0n) + liveAdd));
            }
          }
      if ([...next.values()].reduce((a, b) => a + b, 0n) !== den)
        throw new Error('Finite memory probability conservation mismatch');
      let failure = 0n,
        nonzeroSyndrome = 0n;
      for (const [e, mass] of next) {
        charge();
        const s = syndrome(e);
        if (s !== 0) nonzeroSyndrome += mass;
        const correction = idealRecovery.get(s);
        if (!correction) throw new Error('Missing complete ideal final recovery');
        if (canonical(e ^ correction.candidate) !== 0) failure += mass;
      }
      const survival = [...nextAlive.values()].reduce((s, x) => s + x, 0n);
      if (survival > den || [...nextAlive].some(([e, x]) => x > (next.get(e) ?? 0n)))
        throw new Error('Finite memory survival mass invariant');
      const gcd = (a: bigint, b: bigint) => {
          while (b !== 0n) {
            const t = a % b;
            a = b;
            b = t;
          }
          return a;
        },
        div = gcd(correctionWeightMass, den);
      rounds.push({
        round,
        firstPassageTerminalFailure: serializeExactProbability(
          exactProbability(den - survival, den, r.maxIntegerBits),
        ),
        expectedCorrectionWeight: {
          numerator: (correctionWeightMass / div).toString(),
          denominator: (den / div).toString(),
        },
        logicalFailure: serializeExactProbability(exactProbability(failure, den, r.maxIntegerBits)),
        nonzeroSyndrome: serializeExactProbability(
          exactProbability(nonzeroSyndrome, den, r.maxIntegerBits),
        ),
        residualCosets: next.size,
      });
      states = next;
      alive = nextAlive;
    }
    return {
      status: 'evaluated-exact-finite' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([
              n,
              r.checkRows,
              r.stabilizerRows,
              r.decoder,
              r.dataFlip,
              r.syndromeFlip,
              r.rounds,
            ]),
          )
          .digest('hex'),
        qubits: n,
        residualQuotientCosets: classes.size,
        rounds,
        transitions,
        idealFinalRecovery: [...idealRecovery]
          .sort((a, b) => a[0] - b[0])
          .map(([s, v]) => ({
            syndrome: bits(s, m),
            correction: bits(v.candidate, n),
            weight: v.weight,
          })),
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return {
        status: 'memory-arithmetic-or-transition-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
