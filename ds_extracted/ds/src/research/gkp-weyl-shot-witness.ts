import {
  certifyGkpWeylPlateau,
  type WeylComplexBox,
  type WeylRationalInterval,
} from './gkp-weyl-plateau-witness.js';
export interface WeylShotGroup {
  readonly settingId: string;
  readonly sampleScale: number;
  readonly quantizationErrorUnits: number;
  /** Sampling-radius bound in physical complex-modulus units. */
  readonly samplingRadiusNumerator: number;
  readonly samplingRadiusDenominator: number;
  readonly samples: ReadonlyArray<{
    readonly id: string;
    readonly realUnits: number;
    readonly imagUnits: number;
  }>;
}
export interface GkpWeylShotRequest {
  readonly contextId: string;
  readonly assumption: 'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization';
  readonly thetaAOverPi: WeylRationalInterval;
  readonly thetaBOverPi: WeylRationalInterval;
  readonly first: WeylShotGroup;
  readonly second: WeylShotGroup;
}
const S = 1_000_000_000n;
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const abs = (x: bigint) => (x < 0n ? -x : x);
const ceil = (a: bigint, b: bigint) => (a >= 0n ? (a + b - 1n) / b : a / b);
const floor = (a: bigint, b: bigint) => -ceil(-a, b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Rigorous finite-shot calibration of the two-Weyl-value witness
 * (arXiv:2612.45406v1 Eq.4/5 and measurement prescription). For iid Z on
 * the complex unit circle, E|mean(Z)-E Z|^2 <= 1/N. Markov on the squared
 * modulus gives a simultaneous coordinate bound without independence
 * between real and imaginary components. Add declared deterministic
 * quantization error and round every endpoint outward.
 */
export function certifyGkpWeylShots(r: GkpWeylShotRequest) {
  const tag: unknown = r.assumption;
  if (
    tag !== 'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization' ||
    !r.first.settingId ||
    !r.second.settingId ||
    r.first.settingId === r.second.settingId
  )
    throw new RangeError('Distinct declared IID Weyl ensembles required');
  const ids = new Set<string>();
  function box(group: WeylShotGroup): WeylComplexBox {
    const {
      sampleScale: s,
      quantizationErrorUnits: q,
      samplingRadiusNumerator: rn,
      samplingRadiusDenominator: rd,
      samples,
    } = group;
    if (
      !int(s, 1, 1_000_000_000) ||
      !int(q, 0, s) ||
      !int(rn, 1, 1_000_000_000) ||
      !int(rd, 1, 1_000_000_000) ||
      rn > rd ||
      !int(samples.length, 1, 100000)
    )
      throw new RangeError('Invalid bounded Weyl shot ensemble');
    const D = BigInt(s),
      Q = BigInt(q),
      N = BigInt(samples.length),
      R = BigInt(rn),
      RD = BigInt(rd);
    let re = 0n,
      im = 0n;
    const nearest = (a: bigint) => max(0n, abs(a) - Q);
    const far = (a: bigint) => min(D, abs(a) + Q);
    for (const sample of samples) {
      if (
        !sample.id ||
        ids.has(sample.id) ||
        !int(sample.realUnits, -s, s) ||
        !int(sample.imagUnits, -s, s)
      )
        throw new RangeError('Invalid or repeated Weyl shot identity');
      ids.add(sample.id);
      const x = BigInt(sample.realUnits),
        y = BigInt(sample.imagUnits);
      if (nearest(x) ** 2n + nearest(y) ** 2n > D ** 2n || far(x) ** 2n + far(y) ** 2n < D ** 2n)
        throw new RangeError('Weyl shot quantization box cannot contain a unit-circle value');
      re += x;
      im += y;
    }
    // Empirical quantized mean +/- (samplingRadius + quantization radius).
    const den = N * D * RD,
      radius = R * N * D + Q * N * RD;
    const interval = (sum: bigint) =>
      [
        Number(max(-S, floor(S * (sum * RD - radius), den))),
        Number(min(S, ceil(S * (sum * RD + radius), den))),
      ] as const;
    const [realLower, realUpper] = interval(re),
      [imagLower, imagUpper] = interval(im);
    const upper = min(S, ceil(S * RD * RD, N * R * R));
    return {
      realLower,
      realUpper,
      imagLower,
      imagUpper,
      denominator: Number(S),
      failureNumerator: Number(upper),
      failureDenominator: Number(S),
    };
  }
  const first = box(r.first),
    second = box(r.second);
  return {
    first,
    second,
    firstSampleCount: r.first.samples.length,
    secondSampleCount: r.second.samples.length,
    witness: certifyGkpWeylPlateau({
      contextId: r.contextId,
      thetaAOverPi: r.thetaAOverPi,
      thetaBOverPi: r.thetaBOverPi,
      first,
      second,
    }),
    scope: 'conditional-iid-bounded-unit-circle-shot-estimator-not-device-calibration' as const,
  };
}
