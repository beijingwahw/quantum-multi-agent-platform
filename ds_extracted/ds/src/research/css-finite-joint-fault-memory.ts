import { createHash } from 'node:crypto';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
import {
  compileCssFiniteJointFaultDistribution,
  compileCssFiniteJointFaultDistributionGrouped,
  type CssFiniteJointFaultDistributionRequest,
} from './css-finite-joint-fault-distribution.js';
import { verifyCssFiniteJointFaultDistribution } from './css-finite-joint-fault-distribution-replay.js';
import type { CssFiniteStochasticSingleShotMemoryRequest } from './css-finite-stochastic-single-shot-memory.js';
export interface CssFiniteJointFaultMemoryRequest {
  readonly distribution: CssFiniteJointFaultDistributionRequest;
  readonly maxJointReplayWork: number;
  readonly distributionAlgorithm?: 'sequential' | 'grouped-power';
  /** When present, explicitly different laws for rounds after the first. */
  readonly subsequentDistributions?: readonly CssFiniteJointFaultDistributionRequest[];
  readonly maxDistributionEvaluations?: number;
  readonly maxTotalJointReplayReservation?: number;
  readonly memory: Omit<
    CssFiniteStochasticSingleShotMemoryRequest,
    'qubits' | 'dataFlip' | 'syndromeFlip'
  >;
}
export function compileMemoryJointDistribution(
  input: CssFiniteJointFaultDistributionRequest,
  algorithm: unknown,
) {
  if (algorithm === undefined || algorithm === 'sequential')
    return {
      algorithm: 'sequential' as const,
      report: compileCssFiniteJointFaultDistribution(input),
    };
  if (algorithm === 'grouped-power')
    return {
      algorithm: 'grouped-power' as const,
      report: compileCssFiniteJointFaultDistributionGrouped(input),
    };
  throw new RangeError('Invalid joint memory distribution algorithm');
}
/** Compile each distinct declared round manifest once, verify its exact joint law,
 * and retain the chronological law identities. Stationary default stays unchanged. */
export function prepareMemoryJointSequence(r: CssFiniteJointFaultMemoryRequest) {
  const inputs =
    r.subsequentDistributions === undefined
      ? [r.distribution]
      : [r.distribution, ...r.subsequentDistributions];
  if (
    r.subsequentDistributions !== undefined &&
    (inputs.length !== r.memory.rounds ||
      inputs.some((x) => x.qubits !== r.distribution.qubits || x.checks !== r.distribution.checks))
  )
    throw new RangeError(
      'Time-varying joint memory laws must match every declared round and code dimension',
    );
  const maxEvaluations = r.maxDistributionEvaluations ?? 1,
    maxReservation = r.maxTotalJointReplayReservation ?? r.maxJointReplayWork;
  if (
    !Number.isSafeInteger(maxEvaluations) ||
    maxEvaluations < 1 ||
    maxEvaluations > 64 ||
    !Number.isSafeInteger(maxReservation) ||
    maxReservation < 1 ||
    !Number.isSafeInteger(r.maxJointReplayWork) ||
    r.maxJointReplayWork < 1 ||
    r.maxJointReplayWork > 20_000_000
  )
    throw new RangeError('Invalid round joint distribution preparation budget');
  const keys = inputs.map((x) => JSON.stringify(x)),
    unique = new Set(keys);
  if (unique.size > maxEvaluations || unique.size * r.maxJointReplayWork > maxReservation)
    return null;
  type Compiled = NonNullable<
    ReturnType<typeof compileMemoryJointDistribution>['report']['certificate']
  >;
  const cache = new Map<string, Compiled>();
  let transitions = 0;
  let algorithm: 'sequential' | 'grouped-power' = 'sequential';
  for (const [i, input] of inputs.entries()) {
    const key = keys[i]!;
    if (cache.has(key)) continue;
    const p = compileMemoryJointDistribution(input, r.distributionAlgorithm);
    algorithm = p.algorithm;
    if (
      p.report.certificate === null ||
      verifyCssFiniteJointFaultDistribution(input, p.report, r.maxJointReplayWork).certificate ===
        null
    )
      return null;
    cache.set(key, p.report.certificate);
    transitions += p.report.certificate.transitions;
  }
  const sequence = Array.from({ length: r.memory.rounds }, (_, i) =>
    cache.get(keys[r.subsequentDistributions === undefined ? 0 : i]!)!,
  );
  const digests = sequence.map((x) => x.modelDigest);
  return {
    algorithm,
    sequence,
    digests,
    distributionTransitions: transitions,
    distributionEvaluations: cache.size,
    modelLawIdentity: digests.every((x) => x === digests[0]) ? digests[0]! : digests,
  };
}
const count = (x: number) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
const mask = (s: string) => Array.from(s).reduce((z, b, i) => z | (b === '1' ? 1 << i : 0), 0);
const bits = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
/** Exact same correlated joint fault distribution independently applied per
 * round; quotient-state recovery uses the actual measured syndrome. Track
 * final marginal, latent first passage, syndrome residue and correction cost
 * without factorizing the correlated data/readout noise atoms. */
export function evaluateCssFiniteJointFaultMemory(input: CssFiniteJointFaultMemoryRequest) {
  const r = structuredClone(input),
    scope =
      'exact-finite-binary-quotient-memory-under-verified-joint-categorical-Pauli-fault-law' as const,
    n = r.distribution.qubits,
    m = r.distribution.checks,
    a = r.memory;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    valid = (s: string, len: number) =>
      typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    a.checkRows.length !== m ||
    a.stabilizerRows.length > 12 ||
    !safe(a.rounds, 1, 64) ||
    !safe(a.maxIntegerBits, 1, 65536) ||
    !safe(a.maxCensusStates, 1, 4096) ||
    !safe(a.maxTransitions, 1, 2_000_000) ||
    [...a.checkRows, ...a.stabilizerRows].some((s) => !valid(s, n) || !s.includes('1')) ||
    a.decoder.length > 2 ** m
  )
    throw new RangeError('Invalid joint fault memory request');
  const sequence = prepareMemoryJointSequence(r);
  if (sequence === null)
    return { status: 'joint-distribution-withheld' as const, scope, certificate: null };
  const f = sequence.sequence[0]!,
    H = a.checkRows.map(mask),
    S = a.stabilizerRows.map(mask);
  if (H.some((h) => S.some((s) => count(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting CSS memory sector');
  if (2 ** n > a.maxCensusStates || 2 ** m > a.maxCensusStates)
    return { status: 'quotient-census-budget-exhausted' as const, scope, certificate: null };
  const decoder = new Map<number, number>();
  for (const row of a.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(mask(row.syndrome)))
      throw new RangeError('Invalid duplicate joint memory decoder row');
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
      H.reduce((s, h, i) => s | (count(h & e) % 2 !== 0 ? 1 << i : 0), 0),
    ideal = new Map<number, { e: number; w: number }>(),
    classes = new Set<number>();
  for (let e = 0; e < 2 ** n; e++) {
    const s = syndrome(e),
      w = count(e),
      old = ideal.get(s);
    if (!old || w < old.w) ideal.set(s, { e, w });
    classes.add(canonical(e));
  }
  const finalFailure = (e: number) => canonical(e ^ ideal.get(syndrome(e))!.e) !== 0;
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === a.maxTransitions) throw new Exhausted();
    work++;
  };
  const check = (x: bigint) => {
    if (x.toString(2).length > a.maxIntegerBits) throw new Exhausted();
    return x;
  };
  try {
    const lawCache = new Map<string, { joint: Map<number, bigint>; period: bigint }>();
    for (const law of sequence.sequence) {
      if (lawCache.has(law.modelDigest)) continue;
      const joint = new Map<number, bigint>(),
        period = check(BigInt(law.denominator));
      for (const x of law.atoms) {
        charge();
        const k = canonical(mask(x.data)) | (mask(x.syndrome) << n);
        joint.set(k, check((joint.get(k) ?? 0n) + BigInt(x.numerator)));
      }
      if ([...joint.values()].reduce((s, x) => s + x, 0n) !== period)
        throw new Error('Joint memory atom quotient mass mismatch');
      lawCache.set(law.modelDigest, { joint, period });
    }
    const dataMask = (1 << n) - 1;
    let den = 1n,
      states = new Map<number, bigint>([[0, 1n]]),
      alive = new Map<number, bigint>([[0, 1n]]);
    const rounds = [];
    for (let round = 1; round <= a.rounds; round++) {
      const next = new Map<number, bigint>(),
        nextAlive = new Map<number, bigint>();
      const { joint, period } = lawCache.get(sequence.digests[round - 1]!)!;
      den = check(den * period);
      let correctionMass = 0n;
      for (const [e, mass] of states)
        for (const [atom, w] of joint) {
          charge();
          const error = canonical(e ^ (atom & dataMask)),
            correction = decoder.get(syndrome(error) ^ (atom >> n))!,
            residual = canonical(error ^ correction),
            add = check(mass * w);
          next.set(residual, check((next.get(residual) ?? 0n) + add));
          correctionMass = check(correctionMass + check(add * BigInt(count(correction))));
          const live = alive.get(e) ?? 0n;
          if (live > 0n && !finalFailure(residual)) {
            charge();
            nextAlive.set(residual, check((nextAlive.get(residual) ?? 0n) + check(live * w)));
          }
        }
      if ([...next.values()].reduce((s, x) => s + x, 0n) !== den)
        throw new Error('Joint memory round probability normalization mismatch');
      let failure = 0n,
        nonzero = 0n;
      for (const [e, mass] of next) {
        charge();
        if (syndrome(e) !== 0) nonzero += mass;
        if (finalFailure(e)) failure += mass;
      }
      const survival = [...nextAlive.values()].reduce((s, x) => s + x, 0n);
      if (survival > den || [...nextAlive].some(([e, x]) => x > (next.get(e) ?? 0n)))
        throw new Error('Joint memory survival mass invariant');
      const gcd = (x: bigint, y: bigint) => {
          while (y !== 0n) {
            const t = x % y;
            x = y;
            y = t;
          }
          return x;
        },
        div = gcd(correctionMass, den);
      rounds.push({
        round,
        logicalFailure: serializeExactProbability(exactProbability(failure, den, a.maxIntegerBits)),
        firstPassageTerminalFailure: serializeExactProbability(
          exactProbability(den - survival, den, a.maxIntegerBits),
        ),
        nonzeroSyndrome: serializeExactProbability(
          exactProbability(nonzero, den, a.maxIntegerBits),
        ),
        expectedCorrectionWeight: {
          numerator: (correctionMass / div).toString(),
          denominator: (den / div).toString(),
        },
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
              sequence.modelLawIdentity,
              a.checkRows,
              a.stabilizerRows,
              a.decoder,
              a.rounds,
            ]),
          )
          .digest('hex'),
        jointDistributionDigest: f.modelDigest,
        distributionAlgorithm: sequence.algorithm,
        distributionTransitions: sequence.distributionTransitions,
        distributionEvaluations: sequence.distributionEvaluations,
        roundDistributionDigests: sequence.digests,
        residualQuotientCosets: classes.size,
        rounds,
        transitions: work,
        idealFinalRecovery: [...ideal]
          .sort((a, b) => a[0] - b[0])
          .map(([s, x]) => ({ syndrome: bits(s, m), correction: bits(x.e, n), weight: x.w })),
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return {
        status: 'joint-memory-arithmetic-or-transition-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
