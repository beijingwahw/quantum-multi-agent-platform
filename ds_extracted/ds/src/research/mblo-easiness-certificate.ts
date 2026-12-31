import { createHash } from 'node:crypto';
/** The paper's universal even-mode brickwork MBLO with calibrated uniform
 * homodyne feed-forward, arXiv:2604.07804v2 Thm 6,9,10.
 * Input variance is e^-2r, not r or a dB value. */
export interface MbloEasinessRequest {
  readonly contextId: string;
  readonly architecture: 'paper-brickwork-uniform-homodyne';
  readonly modes: number;
  readonly completeStages: number;
  readonly squeezingVarianceNumerator: number;
  readonly squeezingVarianceDenominator: number;
  readonly homodyneEfficiencyNumerator: number;
  readonly homodyneEfficiencyDenominator: number;
  readonly approximateTvdBudget?: { readonly numerator: number; readonly denominator: number };
  readonly maxPowerBits: number;
}
const S = 1n << 128n;
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const sqrtFloor = (x: bigint) => {
  let v = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const y = (v + x / v) >> 1n;
    if (y >= v) return v;
    v = y;
  }
};
const lo5 = sqrtFloor(5n * S * S),
  lo13 = sqrtFloor(13n * S * S);
const bDen = 4n * S * S;
const bLo = 5n * S * S + 2n * (3n * S - (lo5 + 1n)) * (4n * S - (lo13 + 1n));
const bHi = 5n * S * S + 2n * (3n * S - lo5) * (4n * S - lo13);
type Fraction = { numerator: string; denominator: string };
const fraction = (n: bigint, d: bigint): Fraction => ({
  numerator: n.toString(),
  denominator: d.toString(),
});
export function certifyMbloEasiness(r: MbloEasinessRequest) {
  const {
    contextId,
    architecture,
    modes,
    completeStages,
    squeezingVarianceNumerator: sn,
    squeezingVarianceDenominator: sd,
    homodyneEfficiencyNumerator: en,
    homodyneEfficiencyDenominator: ed,
    approximateTvdBudget,
    maxPowerBits,
  } = r;
  const arch: unknown = architecture;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    arch !== 'paper-brickwork-uniform-homodyne' ||
    !pos(modes) ||
    modes % 2 !== 0 ||
    !pos(completeStages) ||
    completeStages < modes / 2 ||
    !pos(sn) ||
    !pos(sd) ||
    sn > sd ||
    !pos(en) ||
    !pos(ed) ||
    en > ed ||
    !pos(maxPowerBits) ||
    maxPowerBits > 65536
  )
    throw new RangeError('Invalid declared MBLO brickwork model');
  if (
    approximateTvdBudget !== undefined &&
    (!nonneg(approximateTvdBudget.numerator) ||
      !pos(approximateTvdBudget.denominator) ||
      approximateTvdBudget.numerator >= approximateTvdBudget.denominator)
  )
    throw new RangeError('Invalid approximate TVD budget');
  const t = BigInt(completeStages),
    sN = BigInt(sn),
    sD = BigInt(sd),
    eN = BigInt(en),
    eD = BigInt(ed);
  const denominator = bDen * sD * eN,
    loss = (t + 2n) * (eD - eN) * bDen * sD;
  const low = (2n * bLo * t + 2n * bDen) * sN * eN + loss,
    high = (2n * bHi * t + 2n * bDen) * sN * eN + loss;
  const exactCertified = low >= denominator;
  const exactStatus = exactCertified
    ? ('certified-easy' as const)
    : high < denominator
      ? ('not-certified' as const)
      : ('boundary-unresolved' as const);
  let approximateStatus:
    | 'not-requested'
    | 'certified-easy'
    | 'not-certified'
    | 'budget-exceeded'
    | 'outside-ideal-detection-theorem' = 'not-requested';
  let tvdSquaredUpper: Fraction | null = null;
  if (approximateTvdBudget !== undefined) {
    if (exactCertified) {
      approximateStatus = 'certified-easy';
      tvdSquaredUpper = fraction(0n, 1n);
    } else if (en !== ed) approximateStatus = 'outside-ideal-detection-theorem';
    else {
      // For g=(2b*t+2)e^-2r<1, sech^2(gamma)=4g/(1+g)^2.
      // It increases in g on [0,1], so using the directed lower endpoint is safe.
      const numerator = 4n * low * denominator,
        den = (low + denominator) ** 2n;
      if (BigInt(den.toString(2).length) * BigInt(modes) > BigInt(maxPowerBits))
        approximateStatus = 'budget-exceeded';
      else {
        const common = den ** BigInt(modes),
          tail = common - numerator ** BigInt(modes);
        tvdSquaredUpper = fraction(tail, common);
        const e = BigInt(approximateTvdBudget.numerator),
          d = BigInt(approximateTvdBudget.denominator);
        approximateStatus = tail * d * d <= common * e * e ? 'certified-easy' : 'not-certified';
      }
    }
  }
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          architecture,
          modes,
          completeStages,
          sn,
          sd,
          en,
          ed,
          approximateTvdBudget,
        }),
      )
      .digest('hex'),
    exactStatus,
    approximateStatus,
    twiceNoiseSpectralFloor: {
      lowerNumerator: low.toString(),
      upperNumerator: high.toString(),
      denominator: denominator.toString(),
    },
    bStarInterval: {
      lowerNumerator: bLo.toString(),
      upperNumerator: bHi.toString(),
      denominator: bDen.toString(),
    },
    detectorNoiseAloneCertified: (t + 2n) * (eD - eN) >= eN,
    detectorEfficiencyAllSqueezingThreshold: fraction(t + 2n, t + 3n),
    tvdSquaredUpper,
    hardnessCertified: false as const,
  };
}
