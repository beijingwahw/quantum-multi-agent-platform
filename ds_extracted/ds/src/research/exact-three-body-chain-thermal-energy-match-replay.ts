import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactThreeBodyChainThermal } from './exact-three-body-chain-thermal-replay.js';
import type {
  ExactThreeBodyChainThermalEnergyMatchRequest,
  matchExactThreeBodyChainThermalEnergy,
} from './exact-three-body-chain-thermal-energy-match.js';
export type ExactThreeBodyChainThermalEnergyMatchReport = ReturnType<
  typeof matchExactThreeBodyChainThermalEnergy
>;
export function verifyExactThreeBodyChainThermalEnergyMatch(
  input: ExactThreeBodyChainThermalEnergyMatchRequest,
  claimed: ExactThreeBodyChainThermalEnergyMatchReport,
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
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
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
      ) ||
      c.rows.length !== r.candidateBases.length
    )
      return mismatch('Original declared thermal matching grid or evidence invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      target = f(r.declaredTargetMeanEnergy),
      cap = f(r.maximumAbsoluteMismatch),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    if (
      cap.n < 0n ||
      r.candidateBases.some((x, i) =>
        r.candidateBases.slice(0, i).some((y) => cmp(f(x), f(y)) === 0n),
      )
    )
      return mismatch('Original duplicate exact rational base or tolerance invalid');
    const reservedWork = r.candidateBases.length * r.common.maximumWork;
    if (reservedWork > r.maximumAggregateWork)
      return mismatch('Original thermal matching declared work exceeded');
    const rows = [],
      errors: SignedRational[] = [];
    for (const [i, base] of r.candidateBases.entries()) {
      const row = c.rows[i]!,
        request = { ...r.common, boltzmannBase: base, exactRanks: [] };
      if (JSON.stringify(request) !== JSON.stringify(row.request))
        return mismatch('Original common thermal null model differs');
      const replay = verifyExactThreeBodyChainThermal(request, row.proof);
      if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(row.replay))
        return mismatch('Original independently verified thermal mean differs');
      const mean = f(replay.certificate.meanEnergy),
        error = a.f(
          (() => {
            const n = mean.n * target.d - target.n * mean.d;
            return n < 0n ? -n : n;
          })(),
          mean.d * target.d,
        );
      errors.push(error);
      rows.push({
        base,
        request,
        proof: row.proof,
        replay,
        exactAbsoluteMismatch: serializeSignedRational(error),
      });
    }
    const nearestGridIndex = errors.reduce(
        (best, e, i) => (cmp(e, errors[best]!) < 0n ? i : best),
        0,
      ),
      nearest = errors[nearestGridIndex]!,
      selectedIndex = cmp(nearest, cap) <= 0n ? nearestGridIndex : null,
      expected = {
        rows,
        reservedWork,
        selectedIndex,
        nearestGridIndex,
        nearestExactAbsoluteMismatch: serializeSignedRational(nearest),
        matchedWithinDeclaredTolerance: selectedIndex !== null,
        finiteGridOptimumEstablished: true as const,
        continuousOrPhysicalTemperatureMatchingEstablished: false as const,
        targetEvidenceAuthenticityEstablished: false as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-finite-declared-three-body-chain-thermal-energy-match') ||
      !Object.is(
        p.scope,
        'finite-declared-rational-base-energy-matched-three-body-chain-classical-null-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact thermal matching result or scope differs');
    return {
      status: 'verified-finite-declared-three-body-chain-thermal-energy-match' as const,
      certificate: {
        artifactDigest: digest,
        selectedIndex,
        nearestGridIndex,
        nearestExactAbsoluteMismatch: expected.nearestExactAbsoluteMismatch,
        matchedWithinDeclaredTolerance: expected.matchedWithinDeclaredTolerance,
        finiteGridOptimumEstablished: true as const,
        continuousOrPhysicalTemperatureMatchingEstablished: false as const,
        targetEvidenceAuthenticityEstablished: false as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
