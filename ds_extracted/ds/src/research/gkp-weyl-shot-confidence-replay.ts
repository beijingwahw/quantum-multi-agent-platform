import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type { WeylShotGroup } from './gkp-weyl-shot-witness.js';
import type { WeylComplexBox } from './gkp-weyl-plateau-witness.js';
import type {
  GkpWeylShotConfidenceRequest,
  certifyGkpWeylShotConfidence,
} from './gkp-weyl-shot-confidence.js';
export type GkpWeylShotConfidenceReport = ReturnType<typeof certifyGkpWeylShotConfidence>;
/** Independently reconstruct quantization boxes and exact outward confidence,
 * then re-evaluate the plateau radical inequality and joint failure budget. */
export function verifyGkpWeylShotConfidence(
  input: GkpWeylShotConfidenceRequest,
  claimed: GkpWeylShotConfidenceReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    s = r.shots,
    S = 1000000000n,
    valid = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    abs = (x: bigint) => (x < 0n ? -x : x),
    min = (a: bigint, b: bigint) => (a < b ? a : b),
    max = (a: bigint, b: bigint) => (a > b ? a : b),
    ceil = (a: bigint, b: bigint) => {
      const q = a / b,
        rem = a % b;
      return rem > 0n ? q + 1n : q;
    },
    floor = (a: bigint, b: bigint) => -ceil(-a, b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !valid(r.exponentialRationalPower, 1, 64) ||
    !Object.is(
      s.assumption,
      'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization',
    ) ||
    !s.first.settingId ||
    !s.second.settingId ||
    s.first.settingId === s.second.settingId ||
    !s.contextId.trim()
  )
    throw new RangeError('Invalid finite Weyl replay context');
  const ids = new Set<string>();
  function group(g: WeylShotGroup) {
    if (
      !valid(g.sampleScale, 1, 1e9) ||
      !valid(g.quantizationErrorUnits, 0, g.sampleScale) ||
      !valid(g.samplingRadiusNumerator, 1, 1e9) ||
      !valid(g.samplingRadiusDenominator, 1, 1e9) ||
      g.samplingRadiusNumerator > g.samplingRadiusDenominator ||
      !valid(g.samples.length, 1, 100000)
    )
      throw new RangeError('Invalid Weyl shot replay group');
    const D = BigInt(g.sampleScale),
      Q = BigInt(g.quantizationErrorUnits),
      R = BigInt(g.samplingRadiusNumerator),
      RD = BigInt(g.samplingRadiusDenominator),
      N = BigInt(g.samples.length);
    let real = 0n,
      imag = 0n;
    for (const shot of g.samples) {
      if (
        !shot.id ||
        ids.has(shot.id) ||
        !valid(shot.realUnits, -g.sampleScale, g.sampleScale) ||
        !valid(shot.imagUnits, -g.sampleScale, g.sampleScale)
      )
        throw new RangeError('Invalid or duplicate shot identity');
      ids.add(shot.id);
      const x = BigInt(shot.realUnits),
        y = BigInt(shot.imagUnits);
      if (
        max(0n, abs(x) - Q) ** 2n + max(0n, abs(y) - Q) ** 2n > D * D ||
        min(D, abs(x) + Q) ** 2n + min(D, abs(y) + Q) ** 2n < D * D
      )
        throw new RangeError('Quantization unit circle incompatibility');
      real += x;
      imag += y;
    }
    const den = N * D * RD,
      radius = R * N * D + Q * N * RD;
    const limits = (sum: bigint) =>
        [
          Number(max(-S, floor(S * (sum * RD - radius), den))),
          Number(min(S, ceil(S * (sum * RD + radius), den))),
        ] as const,
      [realLower, realUpper] = limits(real),
      [imagLower, imagUpper] = limits(imag),
      markov = min(S, ceil(S * RD * RD, N * R * R)),
      k = BigInt(r.exponentialRationalPower),
      base = 2n * k * RD * RD,
      scaled = base + N * R * R;
    let top = 4n * S,
      bottom = 1n;
    for (let j = 0; j < r.exponentialRationalPower; j++) {
      top *= base;
      bottom *= scaled;
    }
    const hoeffding = min(S, ceil(top, bottom)),
      tight = min(markov, hoeffding),
      original = {
        realLower,
        realUpper,
        imagLower,
        imagUpper,
        denominator: Number(S),
        failureNumerator: Number(markov),
        failureDenominator: Number(S),
      };
    return {
      original,
      tightened: {
        box: { ...original, failureNumerator: Number(tight) },
        markovFailureNumerator: Number(markov),
        hoeffdingFailureNumerator: Number(hoeffding),
        selectedMethod: hoeffding < markov ? 'coordinate-hoeffding-union' : 'modulus-markov',
      },
    };
  }
  const first = group(s.first),
    second = group(s.second),
    A = boundedComplexRational(1024),
    zero = A.f(0n),
    one = A.f(1n);
  function witness(a: WeylComplexBox, b: WeylComplexBox) {
    const interval = (x: typeof s.thetaAOverPi) => {
        if (
          !valid(x.denominator, 1, 1e9) ||
          !valid(x.lower, -1e9, 1e9) ||
          !valid(x.upper, x.lower, 1e9)
        )
          throw new RangeError('Invalid angle interval');
        return {
          plateau: 2 * x.lower >= x.denominator && x.upper <= x.denominator,
          pi: x.lower === x.denominator && x.upper === x.denominator,
        };
      },
      left = interval(s.thetaAOverPi),
      right = interval(s.thetaBOverPi),
      failure = (x: { failureNumerator: number; failureDenominator: number }) => {
        if (
          !valid(x.failureDenominator, 1, 1e9) ||
          !valid(x.failureNumerator, 0, x.failureDenominator)
        )
          throw new RangeError('Invalid replay confidence allocation');
        return A.f(BigInt(x.failureNumerator), BigInt(x.failureDenominator));
      },
      lower = (x: WeylComplexBox) => {
        const close = (lo: number, hi: number) =>
          lo <= 0 && hi >= 0 ? 0n : min(abs(BigInt(lo)), abs(BigInt(hi)));
        return A.f(
          close(x.realLower, x.realUpper) ** 2n + close(x.imagLower, x.imagUpper) ** 2n,
          BigInt(x.denominator) ** 2n,
        );
      },
      u = lower(a),
      v = lower(b),
      sum = [a, b, s.thetaAOverPi, s.thetaBOverPi].map(failure).reduce(A.add, zero),
      confidence = sum.n >= sum.d ? zero : A.sub(one, sum),
      // Equivalent inequality using (1-u-v)^2 versus 4uv.
      remaining = A.sub(one, A.add(u, v)),
      lhs = A.scale(A.mul(u, v), 4n),
      rhs = A.mul(remaining, remaining),
      exceeds = remaining.n < 0n || lhs.n * rhs.d > rhs.n * lhs.d,
      common = {
        contextId: s.contextId,
        minimumSquaredModuli: [serializeSignedRational(u), serializeSignedRational(v)],
        jointConfidenceLower: serializeSignedRational(confidence),
      };
    if (!left.plateau || !right.plateau)
      return {
        ...common,
        status: 'outside-proved-plateau',
        entanglementCertified: false,
        nonGaussianCertified: false,
        nptCertified: false,
      };
    const certified = exceeds && confidence.n > 0n;
    return {
      ...common,
      status: certified ? 'certified' : 'not-certified',
      separabilityUpper: { numerator: '1', denominator: '1' },
      entanglementCertified: certified,
      nonGaussianCertified: certified,
      nptCertified: certified && (left.pi || right.pi),
      scope: 'conditional-on-declared-simultaneous-characteristic-and-calibration-boxes',
    };
  }
  const base = {
      first: first.original,
      second: second.original,
      firstSampleCount: s.first.samples.length,
      secondSampleCount: s.second.samples.length,
      witness: witness(first.original, second.original),
      scope: 'conditional-iid-bounded-unit-circle-shot-estimator-not-device-calibration',
    },
    tightened = witness(first.tightened.box, second.tightened.box);
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.base,
      c.first,
      c.second,
      c.witness,
      c.physicalMeasurementAuthenticated,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-GKP-Weyl-shot-strengthened-confidence',
      'finite-Weyl-shot-Markov-and-coordinate-Hoeffding-confidence',
      base,
      first.tightened,
      second.tightened,
      tightened,
      false,
      false,
    ])
  )
    return mismatch('finite shot confidence, plateau witness or scope differs');
  return {
    status: 'verified-GKP-Weyl-shot-strengthened-confidence' as const,
    certificate: {
      jointConfidenceLower: tightened.jointConfidenceLower,
      entanglementCertified: tightened.entanglementCertified,
      hardwareExecuted: false as const,
    },
  };
}
