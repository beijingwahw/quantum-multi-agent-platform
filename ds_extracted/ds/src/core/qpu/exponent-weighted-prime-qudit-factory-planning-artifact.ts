import { createHash } from 'node:crypto';
import {
  certifyExponentWeightedPrimeQuditFactoryStopping,
  type ExponentWeightedPrimeQuditFactoryStoppingRequest,
} from '../../research/exponent-weighted-prime-qudit-factory-stopping.js';
import { verifyExponentWeightedPrimeQuditFactoryStopping } from '../../research/exponent-weighted-prime-qudit-factory-stopping-replay.js';
export interface ExponentWeightedPrimeQuditFactoryPlanningArtifactRequest {
  readonly factory: ExponentWeightedPrimeQuditFactoryStoppingRequest;
  readonly maxIndependentWorkPerCertificate: number;
  readonly maximumExpectedRawInputStates: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Select the first original finite attempt horizon meeting the declared
 * joint modeled-correct-output probability, then independently verify
 * that shortened observable-stop policy and exact expected raw cap. */
export function compileExponentWeightedPrimeQuditFactoryPlanningArtifact(
  input: ExponentWeightedPrimeQuditFactoryPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-weighted-qudit-minimal-finite-factory-attempt-horizon' as const;
  const bits = r.factory.maxIntegerBits;
  const parse = (x: { numerator: string; denominator: string }) => {
    if (
      !Number.isSafeInteger(bits) ||
      bits < 1 ||
      bits > 32768 ||
      typeof x.numerator !== 'string' ||
      typeof x.denominator !== 'string' ||
      x.numerator.length > Math.ceil(bits / 3) + 2 ||
      x.denominator.length > Math.ceil(bits / 3) + 2 ||
      !/^(0|[1-9][0-9]*)$/.test(x.numerator) ||
      !/^[1-9][0-9]*$/.test(x.denominator)
    )
      throw new RangeError('Invalid exact factory planning resource fraction');
    const n = BigInt(x.numerator),
      d = BigInt(x.denominator);
    if (n.toString(2).length > bits || d.toString(2).length > bits)
      throw new RangeError('Factory resource comparison integer cap exceeded');
    return { n, d };
  };
  if (
    !Number.isSafeInteger(r.maxIndependentWorkPerCertificate) ||
    r.maxIndependentWorkPerCertificate < 1 ||
    r.maxIndependentWorkPerCertificate > 100000000
  )
    throw new RangeError('Invalid per-certificate factory replay cap');
  const cap = parse(r.maximumExpectedRawInputStates),
    target = parse(r.factory.minimumJointProbability);
  if (target.n === 0n || target.n > target.d)
    throw new RangeError('Factory planning requires positive joint goal probability');
  const baseline = certifyExponentWeightedPrimeQuditFactoryStopping(r.factory),
    baselineReplay = verifyExponentWeightedPrimeQuditFactoryStopping(
      r.factory,
      baseline,
      r.maxIndependentWorkPerCertificate,
    );
  if (!baseline.certificate || !baselineReplay.certificate)
    return {
      status: 'weighted-qudit-factory-planning-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const earliest = baseline.certificate.byAttempt.find((x) => {
    const v = x.cumulativeJointGoal ? parse(x.cumulativeJointGoal) : null;
    return v !== null && v.n * target.d >= target.n * v.d;
  });
  const selectedMaximumAttempts = earliest?.attempt ?? null;
  let shortened: ReturnType<typeof certifyExponentWeightedPrimeQuditFactoryStopping> | null = null,
    shortenedReplay: ReturnType<typeof verifyExponentWeightedPrimeQuditFactoryStopping> | null =
      null;
  const rejections = [];
  if (selectedMaximumAttempts === null)
    rejections.push('minimum-joint-probability-not-established');
  else {
    const request = { ...r.factory, maximumAttempts: selectedMaximumAttempts };
    shortened = certifyExponentWeightedPrimeQuditFactoryStopping(request);
    shortenedReplay = verifyExponentWeightedPrimeQuditFactoryStopping(
      request,
      shortened,
      r.maxIndependentWorkPerCertificate,
    );
    if (!shortened.certificate || !shortenedReplay.certificate)
      return {
        status: 'weighted-qudit-factory-shortened-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const v = shortened.certificate.expectedRawInputStates
      ? parse(shortened.certificate.expectedRawInputStates)
      : null;
    if (!v || v.n * cap.d > cap.n * v.d) rejections.push('expected-raw-input-cap');
  }
  const admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          baseline,
          baselineReplay,
          shortened,
          shortenedReplay,
          selectedMaximumAttempts,
          rejections,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-weighted-qudit-factory-planning' as const,
    scope,
    certificate: {
      admitted,
      selectedMaximumAttempts: admitted ? selectedMaximumAttempts : null,
      earliestCertifiedAttemptHorizon: selectedMaximumAttempts,
      rejections,
      baseline,
      baselineReplay,
      shortened,
      shortenedReplay,
      artifactDigest,
      hardwareExecuted: false as const,
      modeledCorrectOutputsObservable: false as const,
    },
  };
}
