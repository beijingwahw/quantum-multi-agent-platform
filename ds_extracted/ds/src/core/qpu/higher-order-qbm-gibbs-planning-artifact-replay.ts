import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyHigherOrderGibbsResource } from '../../research/higher-order-gibbs-resource-replay.js';
import { verifyHigherOrderQbmClampingDenseAudit } from '../../research/higher-order-qbm-clamping-dense-audit-replay.js';
import type {
  HigherOrderQbmGibbsPlanningArtifactRequest,
  compileHigherOrderQbmGibbsPlanningArtifact,
} from './higher-order-qbm-gibbs-planning-artifact.js';
export type HigherOrderQbmGibbsPlanningArtifactReport = ReturnType<
  typeof compileHigherOrderQbmGibbsPlanningArtifact
>;
/** Independent cap admission from replayed exact Gibbs resource ledgers
 * for the audited full and label-projected Hamiltonians. */
export function verifyHigherOrderQbmGibbsPlanningArtifact(
  input: HigherOrderQbmGibbsPlanningArtifactRequest,
  claimed: HigherOrderQbmGibbsPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    bits = r.denseRequest.model.maximumIntegerBits,
    A = boundedComplexRational(bits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: { n: bigint; d: bigint }, b: { n: bigint; d: bigint }) => a.n * b.d - b.n * a.d;
  if (
    [r.maximumIdealWidth, r.maximumModeledSignalQueries].some(
      (x) => !Number.isSafeInteger(x) || x < 0,
    )
  )
    throw new RangeError('Invalid QBM Gibbs replay caps');
  const beta = f(r.inverseTemperature),
    minimum = f(r.minimumSuccessProbability),
    distance = f(r.maximumNormalizedTraceDistance),
    epsilon = f(r.tolerance);
  if (
    beta.n < 0n ||
    minimum.n < 0n ||
    minimum.n > minimum.d ||
    distance.n < 0n ||
    distance.n > distance.d ||
    epsilon.n <= 0n ||
    epsilon.n > epsilon.d
  )
    throw new RangeError('Invalid QBM Gibbs replay probability caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyHigherOrderQbmClampingDenseAudit(r.denseRequest, r.denseProof),
    source = r.denseRequest.compilation.certificate;
  if (!v.certificate || !source) return mismatch('audited QBM Hamiltonian proof withheld');
  const request = (x: typeof source.full) => ({
    qubits: x.systemQubits,
    terms: [
      { pauli: 'I'.repeat(x.systemQubits), coefficient: x.identityOffset },
      ...x.nonidentityTerms.map((t) => ({ pauli: t.word, coefficient: t.coefficient })),
    ],
    inverseTemperature: r.inverseTemperature,
    tolerance: r.tolerance,
    maxPoissonOrder: r.maxPoissonOrder,
    maxPolynomialDegree: r.maxPolynomialDegree,
    maxIntegerBits: bits,
  });
  if ((source.projected.systemQubits === 0) !== (c.projectedLedger === null))
    return mismatch('scalar projected resource absent or fabricated');
  const full = verifyHigherOrderGibbsResource(request(source.full), c.fullLedger),
    projected = c.projectedLedger
      ? verifyHigherOrderGibbsResource(request(source.projected), c.projectedLedger)
      : null;
  if (!full.certificate || (projected && !projected.certificate))
    return mismatch('Gibbs resource replay withheld');
  const metrics = (q: typeof full | null) => {
    if (q === null)
      return {
        idealWidth: 0,
        modeledSignalQueries: 0,
        successProbabilityLower: serializeSignedRational(A.f(1n)),
        normalizedTraceDistanceUpper: serializeSignedRational(A.f(0n)),
        certified: true,
      };
    const x = q.certificate;
    return {
      idealWidth: x.resources.idealWidth,
      modeledSignalQueries: x.resources.modeledSignalQueries,
      successProbabilityLower: x.successProbabilityLower,
      normalizedTraceDistanceUpper: x.normalizedTraceDistanceUpper,
      certified: x.polynomialCertified,
    };
  };
  const fullMetrics = metrics(full),
    projectedMetrics = metrics(projected),
    failures: string[] = [];
  for (const [id, x] of [
    ['full', fullMetrics],
    ['projected', projectedMetrics],
  ] as const) {
    const flags = [
      ['polynomial-certificate', !x.certified],
      ['width', x.idealWidth > r.maximumIdealWidth],
      [
        'queries',
        x.modeledSignalQueries === null || x.modeledSignalQueries > r.maximumModeledSignalQueries,
      ],
      [
        'success-lower-bound',
        x.successProbabilityLower === null || cmp(f(x.successProbabilityLower), minimum) < 0n,
      ],
      [
        'trace-distance-upper-bound',
        x.normalizedTraceDistanceUpper === null ||
          cmp(f(x.normalizedTraceDistanceUpper), distance) > 0n,
      ],
    ] as const;
    for (const [name, failed] of flags) if (failed) failures.push(id + '-' + name);
  }
  const admitted = failures.length === 0,
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          c.fullLedger,
          c.projectedLedger,
          fullMetrics,
          projectedMetrics,
          failures,
          v.certificate,
          full,
          projected,
        ]),
      )
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-higher-order-QBM-Gibbs-planning') ||
    !Object.is(p.scope, 'verified-higher-order-QBM-Gibbs-preparation-planning') ||
    JSON.stringify([
      c.admitted,
      c.failures,
      c.fullMetrics,
      c.projectedMetrics,
      c.independentDenseReplay,
      c.independentFullGibbsReplay,
      c.independentProjectedGibbsReplay,
      c.artifactDigest,
      c.zeroHiddenSystemUsesTrivialScalarPreparation,
      c.exactNoncommutingLossGradientEstablished,
      c.physicalGateSynthesisEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        admitted,
        failures,
        fullMetrics,
        projectedMetrics,
        v,
        full,
        projected,
        artifactDigest,
        projected === null,
        false,
        false,
        false,
      ])
  )
    return mismatch('Gibbs phase admission or request digest differs');
  return {
    status: 'verified-higher-order-QBM-Gibbs-planning' as const,
    certificate: {
      admitted,
      failures,
      fullMetrics,
      projectedMetrics,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
