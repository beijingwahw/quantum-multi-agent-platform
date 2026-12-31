import {
  certifyGkpWeylShots,
  type GkpWeylShotRequest,
  type WeylShotGroup,
} from './gkp-weyl-shot-witness.js';
import { certifyGkpWeylPlateau } from './gkp-weyl-plateau-witness.js';
export interface GkpWeylShotConfidenceRequest {
  readonly shots: GkpWeylShotRequest;
  readonly exponentialRationalPower: number;
}
/** Strengthen the same finite-shot quantization boxes using the minimum of
 * the existing squared modulus Markov bound and a rational upper bound on
 * coordinate-wise Hoeffding/union failure. No coordinate independence needed. */
export function certifyGkpWeylShotConfidence(input: GkpWeylShotConfidenceRequest) {
  const r = structuredClone(input),
    scope = 'finite-Weyl-shot-Markov-and-coordinate-Hoeffding-confidence' as const,
    S = 1000000000n;
  if (
    !Number.isSafeInteger(r.exponentialRationalPower) ||
    r.exponentialRationalPower < 1 ||
    r.exponentialRationalPower > 64
  )
    throw new RangeError('Invalid finite exponential rational bound power');
  const base = certifyGkpWeylShots(r.shots),
    power = BigInt(r.exponentialRationalPower),
    tighten = (group: WeylShotGroup, box: typeof base.first) => {
      const N = BigInt(group.samples.length),
        R = BigInt(group.samplingRadiusNumerator),
        D = BigInt(group.samplingRadiusDenominator),
        denominator = 2n * power * D * D,
        numerator = denominator + N * R * R,
        // exp(-z) <= (1+z/k)^(-k); then Bonferroni over two two-sided coordinate events.
        a = 4n * S * denominator ** power,
        b = numerator ** power,
        upper = (a + b - 1n) / b,
        markov = BigInt(box.failureNumerator),
        tightened = upper < markov ? upper : markov;
      return {
        box: { ...box, failureNumerator: Number(tightened) },
        markovFailureNumerator: Number(markov),
        hoeffdingFailureNumerator: Number(upper > S ? S : upper),
        selectedMethod:
          upper < markov ? ('coordinate-hoeffding-union' as const) : ('modulus-markov' as const),
      };
    };
  const first = tighten(r.shots.first, base.first),
    second = tighten(r.shots.second, base.second),
    witness = certifyGkpWeylPlateau({
      contextId: r.shots.contextId,
      thetaAOverPi: r.shots.thetaAOverPi,
      thetaBOverPi: r.shots.thetaBOverPi,
      first: first.box,
      second: second.box,
    });
  return {
    status: 'certified-GKP-Weyl-shot-strengthened-confidence' as const,
    scope,
    certificate: {
      base,
      first,
      second,
      witness,
      physicalMeasurementAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
