import { createHash } from 'node:crypto';
import { verifyExponentWeightedPrimeQuditDistillation } from '../../research/exponent-weighted-prime-qudit-distillation-replay.js';
import { verifyExponentWeightedPrimeQuditZDistance } from '../../research/exponent-weighted-prime-qudit-z-distance-replay.js';
import type {
  ExponentWeightedPrimeQuditResourceArtifactRequest,
  compileExponentWeightedPrimeQuditResourceArtifact,
} from './exponent-weighted-prime-qudit-resource-artifact.js';
export type ExponentWeightedPrimeQuditResourceArtifactReport = ReturnType<
  typeof compileExponentWeightedPrimeQuditResourceArtifact
>;
export function verifyExponentWeightedPrimeQuditResourceArtifact(
  input: ExponentWeightedPrimeQuditResourceArtifactRequest,
  claimed: ExponentWeightedPrimeQuditResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      !safe(r.minimumZDistance, 1, 2048) ||
      !safe(r.maximumInputTypeClasses, 1, 30) ||
      !safe(r.maxResourceIntegerBits, 1, 32768) ||
      typeof r.requireSublogarithmicExponent !== 'boolean'
    )
      return mismatch('Invalid original weighted resource caps');
    const checked = (x: bigint) => {
      if (x.toString(2).length > r.maxResourceIntegerBits)
        throw new Error('Weighted resource integer bound exceeded');
      return x;
    };
    const parse = (x: { numerator: string; denominator: string }) => {
      const max = Math.ceil(r.maxResourceIntegerBits / 3) + 2;
      if (
        typeof x.numerator !== 'string' ||
        typeof x.denominator !== 'string' ||
        x.numerator.length > max ||
        x.denominator.length > max ||
        !/^(0|[1-9][0-9]*)$/.test(x.numerator) ||
        !/^[1-9][0-9]*$/.test(x.denominator)
      )
        throw new Error('Invalid exact weighted resource fraction');
      return [checked(BigInt(x.numerator)), checked(BigInt(x.denominator))] as const;
    };
    const min = parse(r.minimumAcceptance),
      maxError = parse(r.maximumConditionalAverageLogicalError),
      maxRaw = parse(r.maximumExpectedRawStatesPerOutput);
    if (min[0] > min[1] || maxError[0] > maxError[1]) return mismatch('Invalid probability cap');
    const distributionReplay = verifyExponentWeightedPrimeQuditDistillation(
        r.distribution,
        c.distribution,
      ),
      distanceReplay = verifyExponentWeightedPrimeQuditZDistance(
        { ...r.distance, code: r.distribution.code },
        c.distance,
      );
    if (
      !distributionReplay.valid ||
      !distanceReplay.valid ||
      c.distribution.code.digest !== c.distance.code.digest
    )
      return mismatch('Original distribution/distance proof withheld');
    const n = c.distribution.code.physicalInputs,
      k = c.distribution.code.logicalOutputs,
      acc = c.distribution.acceptance === null ? null : parse(c.distribution.acceptance),
      err =
        c.distribution.conditionalAverageLogicalError === null
          ? null
          : parse(c.distribution.conditionalAverageLogicalError);
    const raw =
      acc === null || acc[0] === 0n
        ? null
        : ([checked(BigInt(n) * acc[1]), checked(BigInt(k) * acc[0])] as const);
    const normalized = (x: readonly [bigint, bigint] | null) => {
      if (!x) return null;
      let a = x[1],
        b = x[0];
      while (b !== 0n) {
        const t = a % b;
        a = b;
        b = t;
      }
      return { numerator: String(x[0] / a), denominator: String(x[1] / a) };
    };
    const sublog =
      c.distance.distanceLowerBound > 1 &&
      BigInt(n) < BigInt(k) * BigInt(c.distance.distanceLowerBound);
    const metrics = {
      physicalInputs: n,
      logicalOutputs: k,
      inputTypeClasses: c.distribution.code.inputTypeClasses.length,
      distanceLowerBound: c.distance.distanceLowerBound,
      distanceUpperBound: c.distance.distanceUpperBound,
      acceptance: c.distribution.acceptance,
      conditionalAverageLogicalError: c.distribution.conditionalAverageLogicalError,
      expectedRawStatesPerOutput: normalized(raw),
      sublogarithmicExponentEstablished: sublog,
    };
    const rejections = [
      ...(metrics.distanceLowerBound < r.minimumZDistance ? ['Z-distance-lower-bound'] : []),
      ...(acc === null || acc[0] === 0n || acc[0] * min[1] < min[0] * acc[1]
        ? ['acceptance-cap']
        : []),
      ...(err === null || err[0] * maxError[1] > maxError[0] * err[1]
        ? ['conditional-average-logical-error-cap']
        : []),
      ...(raw === null || raw[0] * maxRaw[1] > maxRaw[0] * raw[1]
        ? ['expected-raw-states-cap']
        : []),
      ...(metrics.inputTypeClasses > r.maximumInputTypeClasses ? ['input-type-class-cap'] : []),
      ...(r.requireSublogarithmicExponent && !sublog ? ['sublogarithmic-exponent-proof'] : []),
    ];
    const admitted = rejections.length === 0,
      artifactDigest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            c.distribution.digest,
            c.distance,
            distributionReplay,
            distanceReplay,
            metrics,
            rejections,
          ]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-weighted-prime-qudit-resource-planning') ||
      !Object.is(p.scope, 'verified-weighted-prime-qudit-single-round-ideal-Z-resource-planning') ||
      JSON.stringify([
        c.admitted,
        c.distributionReplay,
        c.distanceReplay,
        c.metrics,
        c.rejections,
        c.artifactDigest,
        c.hardwareExecuted,
        c.circuitFaultToleranceEstablished,
        c.inputTypeConversionCostIncluded,
      ]) !==
        JSON.stringify([
          admitted,
          distributionReplay,
          distanceReplay,
          metrics,
          rejections,
          artifactDigest,
          false,
          false,
          false,
        ])
    )
      return mismatch('Weighted resource admission, exact cost, proof scope or digest differs');
    return {
      status: 'verified-weighted-prime-qudit-resource-planning' as const,
      certificate: {
        admitted,
        metrics,
        rejections,
        artifactDigest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
