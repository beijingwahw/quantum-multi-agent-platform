import { createHash } from 'node:crypto';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
import { prepareMemoryJointSequence } from './css-finite-joint-fault-memory.js';
import type {
  evaluateCssFiniteJointFaultMemory,
  CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
export type CssFiniteJointFaultMemoryReport = ReturnType<typeof evaluateCssFiniteJointFaultMemory>;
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
/** Independent physical error distribution under the original joint atoms,
 * with explicit stabilizer-group logical classification at terminal recovery.
 * It does not use the producer's quotient compression. */
export function verifyCssFiniteJointFaultMemory(
  input: CssFiniteJointFaultMemoryRequest,
  claimed: CssFiniteJointFaultMemoryReport,
  maxReplayTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-full-physical-memory-replay-under-verified-correlated-joint-atoms' as const,
    n = r.distribution.qubits,
    m = r.distribution.checks,
    a = r.memory;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    valid = (s: string, l: number) => typeof s === 'string' && s.length === l && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    a.checkRows.length !== m ||
    a.stabilizerRows.length > 12 ||
    !safe(a.rounds, 1, 64) ||
    !safe(a.maxIntegerBits, 1, 65536) ||
    !safe(a.maxCensusStates, 1, 4096) ||
    !safe(maxReplayTransitions, 1, 2_000_000) ||
    [...a.checkRows, ...a.stabilizerRows].some((s) => !valid(s, n) || !s.includes('1'))
  )
    throw new RangeError('Invalid independent joint fault memory replay bounds');
  if (p.certificate === null)
    return { status: 'claimed-memory-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const sequence = prepareMemoryJointSequence(r);
  if (sequence === null)
    return { status: 'joint-distribution-withheld' as const, scope, certificate: null };
  const f = sequence.sequence[0]!,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          sequence.modelLawIdentity,
          a.checkRows,
          a.stabilizerRows,
          a.decoder,
          a.rounds,
        ]),
      )
      .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.jointDistributionDigest !== f.modelDigest ||
    c.distributionAlgorithm !== sequence.algorithm ||
    c.distributionTransitions !== sequence.distributionTransitions ||
    c.distributionEvaluations !== sequence.distributionEvaluations ||
    JSON.stringify(c.roundDistributionDigests) !== JSON.stringify(sequence.digests) ||
    c.rounds.length !== a.rounds ||
    c.transitions > a.maxTransitions
  )
    return mismatch('original joint memory identity');
  if (2 ** n > a.maxCensusStates || 2 ** m > a.maxCensusStates)
    return { status: 'physical-census-withheld' as const, scope, certificate: null };
  const H = a.checkRows.map(mask),
    S = a.stabilizerRows.map(mask);
  if (H.some((h) => S.some((s) => count(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting original sector rows');
  const decoder = new Map<number, number>();
  for (const row of a.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(mask(row.syndrome)))
      throw new RangeError('Invalid original joint memory decoder row');
    decoder.set(mask(row.syndrome), mask(row.correction));
  }
  if (decoder.size !== 2 ** m) return mismatch('incomplete decoder table');
  const syndrome = (e: number) =>
      H.reduce((s, h, i) => s | (count(e & h) % 2 !== 0 ? 1 << i : 0), 0),
    ideal = new Map<number, { e: number; w: number }>();
  for (let e = 0; e < 2 ** n; e++) {
    const s = syndrome(e),
      w = count(e),
      old = ideal.get(s);
    if (!old || w < old.w) ideal.set(s, { e, w });
  }
  const recovery = [...ideal]
    .sort((a, b) => a[0] - b[0])
    .map(([s, v]) => ({ syndrome: bits(s, m), correction: bits(v.e, n), weight: v.w }));
  if (JSON.stringify(recovery) !== JSON.stringify(c.idealFinalRecovery))
    return mismatch('original ideal recovery');
  let work = 0;
  class Exhausted extends Error {}
  const check = (v: bigint) => {
    if (v.toString(2).length > a.maxIntegerBits) throw new Exhausted();
    return v;
  };
  const charge = () => {
    if (work === maxReplayTransitions) throw new Exhausted();
    work++;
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
      return mismatch('false quotient class population');
    const laws = new Map<
      string,
      { atoms: Array<{ data: number; syndrome: number; w: bigint }>; period: bigint }
    >();
    for (const law of sequence.sequence)
      if (!laws.has(law.modelDigest))
        laws.set(law.modelDigest, {
          atoms: law.atoms.map((x) => ({
            data: mask(x.data),
            syndrome: mask(x.syndrome),
            w: BigInt(x.numerator),
          })),
          period: check(BigInt(law.denominator)),
        });
    const failure = (e: number) => !group.has(e ^ ideal.get(syndrome(e))!.e);
    let den = 1n,
      states = new Map<number, bigint>([[0, 1n]]),
      alive = new Map<number, bigint>([[0, 1n]]);
    for (let round = 1; round <= a.rounds; round++) {
      const next = new Map<number, bigint>(),
        nextAlive = new Map<number, bigint>();
      const { atoms, period } = laws.get(sequence.digests[round - 1]!)!;
      den = check(den * period);
      let correctionMass = 0n;
      for (const [e, mass] of states)
        for (const atom of atoms) {
          charge();
          const error = e ^ atom.data,
            correction = decoder.get(syndrome(error) ^ atom.syndrome)!,
            residual = error ^ correction,
            add = check(mass * atom.w);
          next.set(residual, check((next.get(residual) ?? 0n) + add));
          correctionMass = check(correctionMass + check(add * BigInt(count(correction))));
          const live = alive.get(e) ?? 0n;
          if (live > 0n && !failure(residual)) {
            charge();
            nextAlive.set(residual, check((nextAlive.get(residual) ?? 0n) + check(live * atom.w)));
          }
        }
      if ([...next.values()].reduce((s, x) => s + x, 0n) !== den)
        throw new Error('Independent joint memory mass conservation failure');
      let bad = 0n,
        nonzero = 0n;
      const cosets = new Set<number>();
      for (const [e, mass] of next) {
        charge();
        if (syndrome(e) !== 0) nonzero += mass;
        if (failure(e)) bad += mass;
        let key = e;
        for (const g of group) {
          charge();
          key = Math.min(key, e ^ g);
        }
        cosets.add(key);
      }
      const survival = [...nextAlive.values()].reduce((s, w) => s + w, 0n);
      if (survival > den) return mismatch('independent survival mass invariant');
      const gcd = (x: bigint, y: bigint) => {
          while (y !== 0n) {
            const t = x % y;
            x = y;
            y = t;
          }
          return x;
        },
        div = gcd(correctionMass, den),
        row = c.rounds[round - 1]!;
      const frac = (x: bigint) =>
        serializeExactProbability(exactProbability(x, den, a.maxIntegerBits));
      if (
        row.round !== round ||
        row.residualCosets !== cosets.size ||
        JSON.stringify(row.logicalFailure) !== JSON.stringify(frac(bad)) ||
        JSON.stringify(row.firstPassageTerminalFailure) !== JSON.stringify(frac(den - survival)) ||
        JSON.stringify(row.nonzeroSyndrome) !== JSON.stringify(frac(nonzero)) ||
        row.expectedCorrectionWeight.numerator !== (correctionMass / div).toString() ||
        row.expectedCorrectionWeight.denominator !== (den / div).toString()
      )
        return mismatch('false joint memory round probability or expected correction burden');
      states = next;
      alive = nextAlive;
    }
    return {
      status: 'verified-exact-finite' as const,
      scope,
      certificate: {
        modelDigest: digest,
        rounds: a.rounds,
        replayTransitions: work,
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'joint-memory-replay-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
