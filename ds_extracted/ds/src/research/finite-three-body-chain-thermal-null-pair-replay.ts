import { createHash } from 'node:crypto';
import { parseChainSpinInteger } from './exact-three-body-chain-ground.js';
import { verifyExactThreeBodyChainThermalEnergyMatch } from './exact-three-body-chain-thermal-energy-match-replay.js';
import { verifyExactThreeBodyChainThermal } from './exact-three-body-chain-thermal-replay.js';
import type {
  FiniteThreeBodyChainThermalNullPairRequest,
  compareFiniteThreeBodyChainThermalNullPair,
} from './finite-three-body-chain-thermal-null-pair.js';
export type FiniteThreeBodyChainThermalNullPairReport = ReturnType<
  typeof compareFiniteThreeBodyChainThermalNullPair
>;
/** Recompute original sample energies, exact empirical mean, and original
 * seeded 32-bit words independently. Verify rejection ranks against the
 * exact matched partition, then independently replay each weighted sample. */
export function verifyFiniteThreeBodyChainThermalNullPair(
  input: FiniteThreeBodyChainThermalNullPairRequest,
  claimed: FiniteThreeBodyChainThermalNullPairReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.match.common.chain.fields.length,
      N = r.candidateSamples.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (
      !safe(n, 1, 10000) ||
      !safe(N, 1, 10000) ||
      r.candidateSamples.some(
        (s) => s.length !== n || s.some((x) => !Object.is(x, -1) && !Object.is(x, 1)),
      ) ||
      !['declared', 'simulated', 'measured'].includes(r.candidateOrigin) ||
      !safe(r.classicalNullSeed, 0, 0xffffffff) ||
      !safe(r.maximumRandomWords, 1, 10000000) ||
      !safe(r.maximumObservedWork, 1, 100000000) ||
      'declaredTargetMeanEnergy' in r.match ||
      'targetEvidenceOrigin' in r.match ||
      'targetEvidenceDigest' in r.match ||
      n * N > r.maximumObservedWork
    )
      return mismatch('Original paired samples or model caps invalid');
    const chain = r.match.common.chain;
    if (
      chain.nearestCouplings.length !== Math.max(0, n - 1) ||
      chain.nextNearestCouplings.length !== Math.max(0, n - 2) ||
      chain.tripletCouplings.length !== Math.max(0, n - 2)
    )
      return mismatch('Original paired chain coefficient population invalid');
    const h = chain.fields.map(parseChainSpinInteger),
      j = chain.nearestCouplings.map(parseChainSpinInteger),
      l = chain.nextNearestCouplings.map(parseChainSpinInteger),
      k = chain.tripletCouplings.map(parseChainSpinInteger),
      energies = r.candidateSamples.map((s) => {
        let E = 0n;
        for (let i = 0; i < n; i++) E += h[i]! * BigInt(s[i]!);
        for (let i = 0; i < n - 1; i++) E += j[i]! * BigInt(s[i]! * s[i + 1]!);
        for (let i = 0; i < n - 2; i++)
          E += l[i]! * BigInt(s[i]! * s[i + 2]!) + k[i]! * BigInt(s[i]! * s[i + 1]! * s[i + 2]!);
        return E;
      }),
      sum = energies.reduce((a, b) => a + b, 0n),
      candidateEvidenceDigest = createHash('sha256')
        .update(JSON.stringify([chain, r.candidateOrigin, r.candidateSamples]))
        .digest('hex'),
      matchRequest = {
        ...r.match,
        declaredTargetMeanEnergy: { numerator: String(sum), denominator: String(N) },
        targetEvidenceOrigin: r.candidateOrigin,
        targetEvidenceDigest: candidateEvidenceDigest,
      };
    if (!equal(matchRequest, c.matchRequest))
      return mismatch('Original empirical candidate mean or evidence digest differs');
    const matchReplay = verifyExactThreeBodyChainThermalEnergyMatch(matchRequest, c.match);
    if (
      !matchReplay.certificate ||
      Object.is(c.match.certificate, null) ||
      Object.is(c.match.certificate, undefined) ||
      !equal(matchReplay, c.matchReplay)
    )
      return mismatch('Original exact thermal matching proof differs');
    const selected = matchReplay.certificate.selectedIndex;
    let paired = null as typeof c.paired;
    if (selected !== null) {
      if (!c.paired) return mismatch('Original matched thermal pair missing');
      const row = c.match.certificate.rows[selected]!,
        W = BigInt(row.replay.certificate.integerPartitionWeight),
        bits = (W - 1n).toString(2).length,
        words = Math.ceil(bits / 32),
        mask = (1n << BigInt(bits)) - 1n,
        ranks: string[] = [];
      let state = r.classicalNullSeed >>> 0,
        consumed = 0;
      const next32 = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return (t ^ (t >>> 14)) >>> 0;
      };
      for (let i = 0; i < N; i++) {
        if (W === 1n) {
          ranks.push('0');
          continue;
        }
        for (;;) {
          let v = 0n;
          for (let w = 0; w < words; w++) {
            if (++consumed > r.maximumRandomWords)
              return mismatch('Original deterministic random word cap exceeded');
            v = v * 4294967296n + BigInt(next32());
          }
          const choice = v & mask;
          if (choice < W) {
            ranks.push(String(choice));
            break;
          }
        }
      }
      const thermalRequest = { ...r.match.common, boltzmannBase: row.base, exactRanks: ranks },
        thermalReplay = verifyExactThreeBodyChainThermal(thermalRequest, c.paired.thermal);
      if (
        !thermalReplay.certificate ||
        !c.paired.thermal.certificate ||
        !equal(thermalReplay, c.paired.thermalReplay) ||
        thermalReplay.certificate.integerPartitionWeight !== String(W)
      )
        return mismatch('Original exact thermal rank samples differ');
      const ground = BigInt(c.paired.thermal.certificate.groundReplay.certificate.optimalEnergy),
        resA = energies.map((e) => e - ground),
        resB = thermalReplay.certificate.samples.map((x) => BigInt(x.residualFromExactGround)),
        best = (x: bigint[]) => x.reduce((m, v) => (v < m ? v : m)),
        aBest = best(resA),
        bBest = best(resB),
        aSum = resA.reduce((s, v) => s + v, 0n),
        bSum = resB.reduce((s, v) => s + v, 0n);
      paired = {
        sampleCount: N,
        matchedBase: row.base,
        ranks,
        randomWordsConsumed: consumed,
        thermal: c.paired.thermal,
        thermalReplay,
        groundEnergy: String(ground),
        candidateBestResidual: String(aBest),
        nullBestResidual: String(bBest),
        candidateSumResidual: String(aSum),
        nullSumResidual: String(bSum),
        candidateMinusNullBestResidual: String(aBest - bBest),
        candidateMinusNullSumResidual: String(aSum - bSum),
      };
    }
    const expected = {
        candidateEvidenceDigest,
        candidateEnergies: energies.map(String),
        matchRequest,
        match: c.match,
        matchReplay,
        paired,
        targetEvidenceAuthenticityEstablished: false as const,
        randomRanksDeterministicSeededNotCryptographic: true as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-three-body-chain-thermal-null-pair') ||
      !Object.is(
        p.scope,
        'finite-same-chain-equal-sample-budget-energy-matched-thermal-null-pair',
      ) ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original paired candidate/thermal null residual report differs');
    return {
      status: 'verified-declared-three-body-chain-thermal-null-pair' as const,
      certificate: {
        artifactDigest: digest,
        paired,
        quantumAdvantageEstablished: false as const,
        targetEvidenceAuthenticityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
