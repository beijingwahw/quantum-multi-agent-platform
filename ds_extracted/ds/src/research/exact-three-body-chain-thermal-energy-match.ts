import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  evaluateExactThreeBodyChainThermal,
  type ExactThreeBodyChainThermalRequest,
} from './exact-three-body-chain-thermal.js';
import { verifyExactThreeBodyChainThermal } from './exact-three-body-chain-thermal-replay.js';
export interface ExactThreeBodyChainThermalEnergyMatchRequest {
  readonly common: Omit<ExactThreeBodyChainThermalRequest, 'boltzmannBase' | 'exactRanks'>;
  readonly candidateBases: ReadonlyArray<ExactThreeBodyChainThermalRequest['boltzmannBase']>;
  readonly declaredTargetMeanEnergy: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maximumAbsoluteMismatch: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly targetEvidenceOrigin: 'declared' | 'simulated' | 'measured';
  readonly targetEvidenceDigest: string;
  readonly maximumAggregateWork: number;
  readonly maxRationalBits: number;
}
/** Fixed, finite rational temperature-base grid and common declared
 * original bias/chain. Exact mean-energy differences, no continuous
 * calibration or assumption that target evidence is authentic. */
export function matchExactThreeBodyChainThermalEnergy(
  input: ExactThreeBodyChainThermalEnergyMatchRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-rational-base-energy-matched-three-body-chain-classical-null-menu' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.candidateBases.length, 1, 64) ||
    !safe(r.maximumAggregateWork, 1, 100000000) ||
    !safe(r.common.maximumWork, 1, 100000000) ||
    !['declared', 'simulated', 'measured'].includes(r.targetEvidenceOrigin) ||
    !/^[0-9a-f]{64}$/.test(r.targetEvidenceDigest) ||
    'boltzmannBase' in r.common ||
    'exactRanks' in r.common ||
    r.candidateBases.some(
      (x) => !safe(x.numerator, 1, 1000000000) || !safe(x.denominator, x.numerator, 1000000000),
    )
  )
    throw new RangeError('Invalid declared thermal energy-matching grid or evidence binding');
  const rational = boundedComplexRational(r.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      rational.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator })
        .re,
    target = f(r.declaredTargetMeanEnergy),
    cap = f(r.maximumAbsoluteMismatch),
    keys = r.candidateBases.map((x) => JSON.stringify(serializeSignedRational(f(x))));
  if (cap.n < 0n || new Set(keys).size !== keys.length)
    throw new RangeError('Invalid declared thermal energy tolerance or duplicate rational base');
  const reservedWork = r.candidateBases.length * r.common.maximumWork;
  if (reservedWork > r.maximumAggregateWork)
    return {
      status: 'three-body-chain-thermal-energy-match-work-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = [];
  let best: { index: number; error: SignedRational } | null = null;
  for (const [index, base] of r.candidateBases.entries()) {
    const request = { ...r.common, boltzmannBase: base, exactRanks: [] },
      proof = evaluateExactThreeBodyChainThermal(request),
      replay = verifyExactThreeBodyChainThermal(request, proof);
    if (!replay.certificate)
      return {
        status: 'three-body-chain-thermal-energy-match-original-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const delta = rational.sub(f(replay.certificate.meanEnergy), target),
      error = delta.n < 0n ? rational.neg(delta) : delta;
    if (!best || rational.sub(error, best.error).n < 0n) best = { index, error };
    rows.push({
      base,
      request,
      proof,
      replay,
      exactAbsoluteMismatch: serializeSignedRational(error),
    });
  }
  const selectedIndex = best && rational.sub(best.error, cap).n <= 0n ? best.index : null,
    certificate = {
      rows,
      reservedWork,
      selectedIndex,
      nearestGridIndex: best!.index,
      nearestExactAbsoluteMismatch: serializeSignedRational(best!.error),
      matchedWithinDeclaredTolerance: selectedIndex !== null,
      finiteGridOptimumEstablished: true as const,
      continuousOrPhysicalTemperatureMatchingEstablished: false as const,
      targetEvidenceAuthenticityEstablished: false as const,
      quantumAdvantageEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'certified-finite-declared-three-body-chain-thermal-energy-match' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
