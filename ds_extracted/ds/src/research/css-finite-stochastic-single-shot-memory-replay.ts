import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import type {
  evaluateCssFiniteStochasticSingleShotMemory,
  CssFiniteStochasticSingleShotMemoryRequest,
} from './css-finite-stochastic-single-shot-memory.js';
export type CssFiniteStochasticSingleShotMemoryReport = ReturnType<
  typeof evaluateCssFiniteStochasticSingleShotMemory
>;
const count = (x: number) => {
  let w = 0;
  while (x) {
    x &= x - 1;
    w++;
  }
  return w;
};
const mask = (s: string) => Array.from(s).reduce((z, b, i) => z | (b === '1' ? 1 << i : 0), 0);
const bits = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
/** Independent full physical-error distribution, without quotient
 * compression during evolution. Explicit stabilizer group membership is
 * used only to classify final logical failures and residual class counts. */
export function verifyCssFiniteStochasticSingleShotMemory(
  input: CssFiniteStochasticSingleShotMemoryRequest,
  claimed: CssFiniteStochasticSingleShotMemoryReport,
  maxReplayTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-full-physical-binary-error-memory-distribution-replay' as const;
  const n = r.qubits,
    m = r.checkRows.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, l: number) => typeof s === 'string' && s.length === l && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    r.stabilizerRows.length > 12 ||
    !safe(r.rounds, 1, 64) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxCensusStates, 1, 4096) ||
    !safe(maxReplayTransitions, 1, 2_000_000) ||
    [...r.checkRows, ...r.stabilizerRows].some((s) => !valid(s, n) || !s.includes('1'))
  )
    throw new RangeError('Invalid finite physical memory replay bounds');
  if (p.certificate === null)
    return { status: 'claimed-memory-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const digest = createHash('sha256')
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
    .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.qubits !== n ||
    c.rounds.length !== r.rounds ||
    c.transitions > r.maxTransitions
  )
    return mismatch('original finite memory identity');
  if (2 ** n > r.maxCensusStates || 2 ** m > r.maxCensusStates)
    return { status: 'physical-census-withheld' as const, scope, certificate: null };
  const H = r.checkRows.map(mask),
    S = r.stabilizerRows.map(mask);
  if (H.some((h) => S.some((s) => count(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting original memory sector');
  const decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(mask(row.syndrome)))
      throw new RangeError('Invalid original memory decoder table');
    decoder.set(mask(row.syndrome), mask(row.correction));
  }
  if (decoder.size !== 2 ** m) return mismatch('claimed full decoder table missing rows');
  const syndrome = (e: number) =>
      H.reduce((a, h, i) => a | (count(e & h) % 2 !== 0 ? 1 << i : 0), 0),
    ideal = new Map<number, { e: number; w: number }>();
  for (let e = 0; e < 2 ** n; e++) {
    const s = syndrome(e),
      w = count(e),
      old = ideal.get(s);
    if (!old || w < old.w) ideal.set(s, { e, w });
  }
  const table = [...ideal]
    .sort((a, b) => a[0] - b[0])
    .map(([s, v]) => ({ syndrome: bits(s, m), correction: bits(v.e, n), weight: v.w }));
  if (JSON.stringify(table) !== JSON.stringify(c.idealFinalRecovery))
    return mismatch('original ideal terminal recovery table');
  const pData = parseExactProbabilityFraction(
      r.dataFlip.numerator,
      r.dataFlip.denominator,
      r.maxIntegerBits,
    ),
    pSyndrome = parseExactProbabilityFraction(
      r.syndromeFlip.numerator,
      r.syndromeFlip.denominator,
      r.maxIntegerBits,
    );
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === maxReplayTransitions) throw new Exhausted();
    work++;
  };
  const check = (v: bigint) => {
    if (v.toString(2).length > r.maxIntegerBits) throw new Exhausted();
    return v;
  };
  try {
    let group = new Set<number>([0]);
    for (const s of S) {
      const next = new Set(group);
      for (const e of group) {
        charge();
        next.add(e ^ s);
      }
      group = next;
    }
    if (c.residualQuotientCosets !== 2 ** n / group.size)
      return mismatch('false stabilizer quotient size');
    const probability = (v: typeof pData, len: number, w: number) =>
      check(check(v.p ** BigInt(w)) * check((v.q - v.p) ** BigInt(len - w)));
    const errors: Array<{ mask: number; mass: bigint }> = [],
      noise: Array<{ mask: number; mass: bigint }> = [];
    for (let e = 0; e < 2 ** n; e++) {
      charge();
      const mass = probability(pData, n, count(e));
      if (mass > 0n) errors.push({ mask: e, mass });
    }
    for (let e = 0; e < 2 ** m; e++) {
      charge();
      const mass = probability(pSyndrome, m, count(e));
      if (mass > 0n) noise.push({ mask: e, mass });
    }
    const period = check(check(pData.q ** BigInt(n)) * check(pSyndrome.q ** BigInt(m)));
    let den = 1n,
      states = new Map<number, bigint>([[0, 1n]]),
      alive = new Map<number, bigint>([[0, 1n]]);
    const terminalFailure = (e: number) => !group.has(e ^ ideal.get(syndrome(e))!.e);
    for (let round = 1; round <= r.rounds; round++) {
      const next = new Map<number, bigint>(),
        nextAlive = new Map<number, bigint>();
      den = check(den * period);
      let correctionWeightMass = 0n;
      for (const [e, a] of states)
        for (const f of errors)
          for (const u of noise) {
            charge();
            const error = e ^ f.mask,
              correction = decoder.get(syndrome(error) ^ u.mask)!,
              residual = error ^ correction;
            const mass = check(check(a * f.mass) * u.mass);
            next.set(residual, check((next.get(residual) ?? 0n) + mass));
            correctionWeightMass = check(
              correctionWeightMass + check(mass * BigInt(count(correction))),
            );
            const live = alive.get(e) ?? 0n;
            if (live > 0n && !terminalFailure(residual)) {
              charge();
              const liveAdd = check(check(live * f.mass) * u.mass);
              nextAlive.set(residual, check((nextAlive.get(residual) ?? 0n) + liveAdd));
            }
          }
      if ([...next.values()].reduce((s, x) => s + x, 0n) !== den)
        throw new Error('Independent physical memory probability normalization mismatch');
      let failure = 0n,
        nonzero = 0n;
      const cosets = new Set<number>();
      for (const [e, mass] of next) {
        charge();
        const s = syndrome(e);
        if (s !== 0) nonzero += mass;
        if (!group.has(e ^ ideal.get(s)!.e)) failure += mass;
        let canonical = e;
        for (const g of group) {
          charge();
          canonical = Math.min(canonical, e ^ g);
        }
        cosets.add(canonical);
      }
      const survival = [...nextAlive.values()].reduce((s, x) => s + x, 0n);
      if (survival > den) return mismatch('false survival mass');
      const row = c.rounds[round - 1]!;
      if (
        JSON.stringify(row.firstPassageTerminalFailure) !==
        JSON.stringify(
          serializeExactProbability(exactProbability(den - survival, den, r.maxIntegerBits)),
        )
      )
        return mismatch('false first-passage terminal failure');
      const gcd = (a: bigint, b: bigint) => {
          while (b !== 0n) {
            const t = a % b;
            a = b;
            b = t;
          }
          return a;
        },
        div = gcd(correctionWeightMass, den);
      if (
        row.expectedCorrectionWeight.numerator !== (correctionWeightMass / div).toString() ||
        row.expectedCorrectionWeight.denominator !== (den / div).toString()
      )
        return mismatch('false expected physical correction weight');
      if (
        row.round !== round ||
        row.residualCosets !== cosets.size ||
        JSON.stringify(row.logicalFailure) !==
          JSON.stringify(
            serializeExactProbability(exactProbability(failure, den, r.maxIntegerBits)),
          ) ||
        JSON.stringify(row.nonzeroSyndrome) !==
          JSON.stringify(
            serializeExactProbability(exactProbability(nonzero, den, r.maxIntegerBits)),
          )
      )
        return mismatch('false finite memory round probability or logical classification');
      states = next;
      alive = nextAlive;
    }
    return {
      status: 'verified-exact-finite' as const,
      scope,
      certificate: {
        modelDigest: digest,
        rounds: r.rounds,
        replayTransitions: work,
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return {
        status: 'physical-memory-replay-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
