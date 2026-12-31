import { createHash } from 'node:crypto';
import { mulberry32 } from '../utils/rng.js';
import { parseChainSpinInteger } from './exact-three-body-chain-ground.js';
import {
  matchExactThreeBodyChainThermalEnergy,
  type ExactThreeBodyChainThermalEnergyMatchRequest,
} from './exact-three-body-chain-thermal-energy-match.js';
import { verifyExactThreeBodyChainThermalEnergyMatch } from './exact-three-body-chain-thermal-energy-match-replay.js';
import { evaluateExactThreeBodyChainThermal } from './exact-three-body-chain-thermal.js';
import { verifyExactThreeBodyChainThermal } from './exact-three-body-chain-thermal-replay.js';
export interface FiniteThreeBodyChainThermalNullPairRequest {
  readonly match: Omit<
    ExactThreeBodyChainThermalEnergyMatchRequest,
    'declaredTargetMeanEnergy' | 'targetEvidenceOrigin' | 'targetEvidenceDigest'
  >;
  readonly candidateOrigin: 'declared' | 'simulated' | 'measured';
  readonly candidateSamples: ReadonlyArray<ReadonlyArray<-1 | 1>>;
  readonly classicalNullSeed: number;
  readonly maximumRandomWords: number;
  readonly maximumObservedWork: number;
}
/** Same original declared chain and observed sample budget. Derive the
 * candidate empirical mean rather than accept a caller mean, match on
 * a finite exact rational grid, then draw deterministic seeded ranks
 * with rejection rather than modulo reduction. One finite comparison,
 * no quantum advantage or hardware-evidence authentication. */
export function compareFiniteThreeBodyChainThermalNullPair(
  input: FiniteThreeBodyChainThermalNullPairRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-same-chain-equal-sample-budget-energy-matched-thermal-null-pair' as const,
    n = r.match.common.chain.fields.length,
    N = r.candidateSamples.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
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
    'targetEvidenceDigest' in r.match
  )
    throw new RangeError('Invalid original paired chain samples or model controls');
  if (n * N > r.maximumObservedWork)
    return {
      status: 'three-body-chain-thermal-null-observed-work-withheld' as const,
      scope,
      certificate: null,
    };
  const chain = r.match.common.chain;
  if (
    chain.nearestCouplings.length !== Math.max(0, n - 1) ||
    chain.nextNearestCouplings.length !== Math.max(0, n - 2) ||
    chain.tripletCouplings.length !== Math.max(0, n - 2)
  )
    throw new RangeError('Invalid original observed chain coefficients');
  const h = chain.fields.map(parseChainSpinInteger),
    j = chain.nearestCouplings.map(parseChainSpinInteger),
    l = chain.nextNearestCouplings.map(parseChainSpinInteger),
    k = chain.tripletCouplings.map(parseChainSpinInteger),
    energies = r.candidateSamples.map((s) =>
      s.reduce(
        (e, v, i) =>
          e +
          h[i]! * BigInt(v) +
          (i > 0 ? j[i - 1]! * BigInt(v * s[i - 1]!) : 0n) +
          (i > 1
            ? l[i - 2]! * BigInt(v * s[i - 2]!) + k[i - 2]! * BigInt(v * s[i - 1]! * s[i - 2]!)
            : 0n),
        0n,
      ),
    ),
    sum = energies.reduce((s, x) => s + x, 0n),
    candidateEvidenceDigest = createHash('sha256')
      .update(JSON.stringify([chain, r.candidateOrigin, r.candidateSamples]))
      .digest('hex'),
    matchRequest: ExactThreeBodyChainThermalEnergyMatchRequest = {
      ...r.match,
      declaredTargetMeanEnergy: { numerator: String(sum), denominator: String(N) },
      targetEvidenceOrigin: r.candidateOrigin,
      targetEvidenceDigest: candidateEvidenceDigest,
    },
    match = matchExactThreeBodyChainThermalEnergy(matchRequest),
    matchReplay = verifyExactThreeBodyChainThermalEnergyMatch(matchRequest, match);
  if (!match.certificate || !matchReplay.certificate)
    return {
      status: 'three-body-chain-thermal-null-matching-proof-withheld' as const,
      scope,
      certificate: null,
    };
  let paired: null | {
    sampleCount: number;
    matchedBase: ExactThreeBodyChainThermalEnergyMatchRequest['candidateBases'][number];
    ranks: string[];
    randomWordsConsumed: number;
    thermal: ReturnType<typeof evaluateExactThreeBodyChainThermal>;
    thermalReplay: ReturnType<typeof verifyExactThreeBodyChainThermal>;
    groundEnergy: string;
    candidateBestResidual: string;
    nullBestResidual: string;
    candidateSumResidual: string;
    nullSumResidual: string;
    candidateMinusNullBestResidual: string;
    candidateMinusNullSumResidual: string;
  } = null;
  const selected = matchReplay.certificate.selectedIndex;
  if (selected !== null) {
    const row = match.certificate.rows[selected]!,
      W = BigInt(row.replay.certificate.integerPartitionWeight),
      bits = (W - 1n).toString(2).length,
      words = Math.ceil(bits / 32),
      mask = (1n << BigInt(bits)) - 1n,
      rng = mulberry32(r.classicalNullSeed),
      ranks: string[] = [];
    let consumed = 0;
    for (let i = 0; i < N; i++) {
      if (W === 1n) {
        ranks.push('0');
        continue;
      }
      for (;;) {
        let v = 0n;
        for (let j = 0; j < words; j++) {
          if (++consumed > r.maximumRandomWords)
            return {
              status: 'three-body-chain-thermal-null-random-word-work-withheld' as const,
              scope,
              certificate: null,
            };
          v = (v << 32n) | BigInt(Math.floor(rng() * 4294967296));
        }
        v &= mask;
        if (v < W) {
          ranks.push(String(v));
          break;
        }
      }
    }
    const thermalRequest = { ...r.match.common, boltzmannBase: row.base, exactRanks: ranks },
      thermal = evaluateExactThreeBodyChainThermal(thermalRequest),
      thermalReplay = verifyExactThreeBodyChainThermal(thermalRequest, thermal);
    if (!thermal.certificate || thermalReplay.certificate?.integerPartitionWeight !== String(W))
      return {
        status: 'three-body-chain-thermal-null-sample-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const ground = BigInt(thermal.certificate.groundReplay.certificate.optimalEnergy),
      resA = energies.map((x) => x - ground),
      resB = thermalReplay.certificate.samples.map((x) => BigInt(x.residualFromExactGround)),
      minimum = (v: bigint[]) => v.reduce((a, b) => (a < b ? a : b)),
      aBest = minimum(resA),
      bBest = minimum(resB),
      aSum = resA.reduce((s, x) => s + x, 0n),
      bSum = resB.reduce((s, x) => s + x, 0n);
    paired = {
      sampleCount: N,
      matchedBase: row.base,
      ranks,
      randomWordsConsumed: consumed,
      thermal,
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
  const certificate = {
    candidateEvidenceDigest,
    candidateEnergies: energies.map(String),
    matchRequest,
    match,
    matchReplay,
    paired,
    targetEvidenceAuthenticityEstablished: false as const,
    randomRanksDeterministicSeededNotCryptographic: true as const,
    quantumAdvantageEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-three-body-chain-thermal-null-pair' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
