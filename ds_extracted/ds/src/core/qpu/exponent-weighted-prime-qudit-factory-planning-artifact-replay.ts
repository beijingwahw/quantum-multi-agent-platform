import { createHash } from 'node:crypto';
import { verifyExponentWeightedPrimeQuditFactoryStopping } from '../../research/exponent-weighted-prime-qudit-factory-stopping-replay.js';
import type {
  ExponentWeightedPrimeQuditFactoryPlanningArtifactRequest,
  compileExponentWeightedPrimeQuditFactoryPlanningArtifact,
} from './exponent-weighted-prime-qudit-factory-planning-artifact.js';
export type ExponentWeightedPrimeQuditFactoryPlanningArtifactReport = ReturnType<
  typeof compileExponentWeightedPrimeQuditFactoryPlanningArtifact
>;
export function verifyExponentWeightedPrimeQuditFactoryPlanningArtifact(
  input: ExponentWeightedPrimeQuditFactoryPlanningArtifactRequest,
  claimed: ExponentWeightedPrimeQuditFactoryPlanningArtifactReport,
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
    const bits = r.factory.maxIntegerBits,
      parse = (x: { numerator: string; denominator: string }) => {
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
          throw new Error('Invalid original factory resource fraction');
        const n = BigInt(x.numerator),
          d = BigInt(x.denominator);
        if (n.toString(2).length > bits || d.toString(2).length > bits)
          throw new Error('Original resource comparison integer cap exceeded');
        return [n, d] as const;
      };
    if (
      !Number.isSafeInteger(r.maxIndependentWorkPerCertificate) ||
      r.maxIndependentWorkPerCertificate < 1 ||
      r.maxIndependentWorkPerCertificate > 100000000
    )
      return mismatch('Invalid original per-certificate replay cap');
    const cap = parse(r.maximumExpectedRawInputStates),
      target = parse(r.factory.minimumJointProbability);
    if (target[0] === 0n || target[0] > target[1])
      return mismatch('Original factory goal probability must be positive');
    const baselineReplay = verifyExponentWeightedPrimeQuditFactoryStopping(
      r.factory,
      c.baseline,
      r.maxIndependentWorkPerCertificate,
    );
    if (
      !baselineReplay.certificate ||
      Object.is(c.baseline.certificate, null) ||
      JSON.stringify(baselineReplay) !== JSON.stringify(c.baselineReplay)
    )
      return mismatch('Original full-horizon proof withheld');
    let earliest: number | null = null;
    for (const x of c.baseline.certificate.byAttempt) {
      const v = x.cumulativeJointGoal === null ? null : parse(x.cumulativeJointGoal);
      if (v !== null && v[0] * target[1] >= target[0] * v[1]) {
        earliest = x.attempt;
        break;
      }
    }
    const rejections = [];
    let shortenedReplay: ReturnType<typeof verifyExponentWeightedPrimeQuditFactoryStopping> | null =
      null;
    if (earliest === null) {
      if (c.shortened !== null || c.shortenedReplay !== null)
        return mismatch('Unexpected shortened factory proof');
      rejections.push('minimum-joint-probability-not-established');
    } else {
      if (!c.shortened) return mismatch('Missing earliest original factory proof');
      shortenedReplay = verifyExponentWeightedPrimeQuditFactoryStopping(
        { ...r.factory, maximumAttempts: earliest },
        c.shortened,
        r.maxIndependentWorkPerCertificate,
      );
      if (
        !shortenedReplay.certificate ||
        Object.is(c.shortened.certificate, null) ||
        JSON.stringify(shortenedReplay) !== JSON.stringify(c.shortenedReplay)
      )
        return mismatch('Shortened original factory proof withheld');
      const cost =
        c.shortened.certificate.expectedRawInputStates === null
          ? null
          : parse(c.shortened.certificate.expectedRawInputStates);
      if (cost === null || cost[0] * cap[1] > cap[0] * cost[1])
        rejections.push('expected-raw-input-cap');
    }
    const admitted = rejections.length === 0,
      artifactDigest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            c.baseline,
            baselineReplay,
            c.shortened,
            shortenedReplay,
            earliest,
            rejections,
          ]),
        )
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-weighted-qudit-factory-planning') ||
      !Object.is(p.scope, 'verified-weighted-qudit-minimal-finite-factory-attempt-horizon') ||
      JSON.stringify([
        c.admitted,
        c.selectedMaximumAttempts,
        c.earliestCertifiedAttemptHorizon,
        c.rejections,
        c.artifactDigest,
        c.hardwareExecuted,
        c.modeledCorrectOutputsObservable,
      ]) !==
        JSON.stringify([
          admitted,
          admitted ? earliest : null,
          earliest,
          rejections,
          artifactDigest,
          false,
          false,
        ])
    )
      return mismatch('Original minimal factory horizon, raw cost, scope or digest mismatch');
    return {
      status: 'verified-weighted-qudit-factory-planning' as const,
      certificate: {
        admitted,
        selectedMaximumAttempts: admitted ? earliest : null,
        rejections,
        artifactDigest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
