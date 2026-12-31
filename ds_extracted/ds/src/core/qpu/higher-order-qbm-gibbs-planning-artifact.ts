import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  planHigherOrderGibbsResource,
  type HigherOrderGibbsResourceRequest,
} from '../../research/gibbs-chebyshev-certificate.js';
import { verifyHigherOrderGibbsResource } from '../../research/higher-order-gibbs-resource-replay.js';
import {
  verifyHigherOrderQbmClampingDenseAudit,
  type HigherOrderQbmClampingDenseAuditReport,
} from '../../research/higher-order-qbm-clamping-dense-audit-replay.js';
import type { HigherOrderQbmClampingDenseAuditRequest } from '../../research/higher-order-qbm-clamping-dense-audit.js';
export interface HigherOrderQbmGibbsPlanningArtifactRequest {
  readonly denseRequest: HigherOrderQbmClampingDenseAuditRequest;
  readonly denseProof: HigherOrderQbmClampingDenseAuditReport;
  readonly inverseTemperature: HigherOrderGibbsResourceRequest['inverseTemperature'];
  readonly tolerance: HigherOrderGibbsResourceRequest['tolerance'];
  readonly maxPoissonOrder: number;
  readonly maxPolynomialDegree: number;
  readonly maximumIdealWidth: number;
  readonly maximumModeledSignalQueries: number;
  readonly minimumSuccessProbability: HigherOrderGibbsResourceRequest['tolerance'];
  readonly maximumNormalizedTraceDistance: HigherOrderGibbsResourceRequest['tolerance'];
}
/** Integrate independently audited feature/label projection and existing
 * certified Gibbs polynomial resource ledger. Both unclamped and
 * label-projected preparations must meet declared width, query, success
 * and trace-distance budgets; resource figures exclude physical synthesis. */
export function compileHigherOrderQbmGibbsPlanningArtifact(
  input: HigherOrderQbmGibbsPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-higher-order-QBM-Gibbs-preparation-planning' as const,
    bits = r.denseRequest.model.maximumIntegerBits,
    A = boundedComplexRational(bits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: { n: bigint; d: bigint }, y: { n: bigint; d: bigint }) => x.n * y.d - y.n * x.d;
  if (
    [r.maximumIdealWidth, r.maximumModeledSignalQueries].some(
      (x) => !Number.isSafeInteger(x) || x < 0,
    )
  )
    throw new RangeError('Invalid bounded QBM Gibbs planning caps');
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
    throw new RangeError('Invalid QBM preparation probability/error caps');
  const v = verifyHigherOrderQbmClampingDenseAudit(r.denseRequest, r.denseProof),
    c = r.denseRequest.compilation.certificate;
  if (!v.certificate || !c)
    return {
      status: 'higher-order-QBM-Gibbs-dense-proof-withheld' as const,
      scope,
      certificate: null,
    };
  try {
    const requestFor = (report: typeof c.full): HigherOrderGibbsResourceRequest => {
      const terms = [
        { pauli: 'I'.repeat(report.systemQubits), coefficient: report.identityOffset },
        ...report.nonidentityTerms.map((x) => ({ pauli: x.word, coefficient: x.coefficient })),
      ];
      return {
        qubits: report.systemQubits,
        terms,
        inverseTemperature: r.inverseTemperature,
        tolerance: r.tolerance,
        maxPoissonOrder: r.maxPoissonOrder,
        maxPolynomialDegree: r.maxPolynomialDegree,
        maxIntegerBits: bits,
      };
    };
    for (const q of [c.full, c.projected])
      if (cmp(A.scale(A.mul(beta, f(q.shiftedPauliL1Normalization)), 1n, 2n), A.f(32n)) > 0)
        return {
          status: 'higher-order-QBM-Gibbs-tau-cap-withheld' as const,
          scope,
          certificate: null,
        };
    const fullRequest = requestFor(c.full),
      projectedRequest = requestFor(c.projected),
      full = planHigherOrderGibbsResource(fullRequest),
      projected =
        c.projected.systemQubits === 0 ? null : planHigherOrderGibbsResource(projectedRequest),
      fullReplay = verifyHigherOrderGibbsResource(fullRequest, full),
      projectedReplay = projected
        ? verifyHigherOrderGibbsResource(projectedRequest, projected)
        : null;
    if (!fullReplay.certificate || (projectedReplay && !projectedReplay.certificate))
      return {
        status: 'higher-order-QBM-Gibbs-resource-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const phase = (ledger: ReturnType<typeof planHigherOrderGibbsResource> | null) => {
      if (!ledger)
        return {
          idealWidth: 0,
          modeledSignalQueries: 0,
          successProbabilityLower: serializeSignedRational(A.f(1n)),
          normalizedTraceDistanceUpper: serializeSignedRational(A.f(0n)),
          certified: true,
        };
      return {
        idealWidth: ledger.resources.idealWidth,
        modeledSignalQueries: ledger.resources.modeledSignalQueries,
        successProbabilityLower: ledger.successProbabilityLower,
        normalizedTraceDistanceUpper: ledger.normalizedTraceDistanceUpper,
        certified: ledger.polynomial.status === 'certified',
      };
    };
    const fullMetrics = phase(full),
      projectedMetrics = phase(projected),
      failures: string[] = [];
    for (const [id, x] of [
      ['full', fullMetrics],
      ['projected', projectedMetrics],
    ] as const) {
      if (!x.certified) failures.push(id + '-polynomial-certificate');
      if (x.idealWidth > r.maximumIdealWidth) failures.push(id + '-width');
      if (x.modeledSignalQueries === null || x.modeledSignalQueries > r.maximumModeledSignalQueries)
        failures.push(id + '-queries');
      if (x.successProbabilityLower === null || cmp(f(x.successProbabilityLower), minimum) < 0n)
        failures.push(id + '-success-lower-bound');
      if (
        x.normalizedTraceDistanceUpper === null ||
        cmp(f(x.normalizedTraceDistanceUpper), distance) > 0n
      )
        failures.push(id + '-trace-distance-upper-bound');
    }
    const artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          full,
          projected,
          fullMetrics,
          projectedMetrics,
          failures,
          v.certificate,
          fullReplay,
          projectedReplay,
        ]),
      )
      .digest('hex');
    return {
      status: 'compiled-verified-higher-order-QBM-Gibbs-planning' as const,
      scope,
      certificate: {
        admitted: failures.length === 0,
        failures,
        fullLedger: full,
        projectedLedger: projected,
        fullMetrics,
        projectedMetrics,
        independentDenseReplay: v,
        independentFullGibbsReplay: fullReplay,
        independentProjectedGibbsReplay: projectedReplay,
        artifactDigest,
        zeroHiddenSystemUsesTrivialScalarPreparation: projected === null,
        exactNoncommutingLossGradientEstablished: false as const,
        physicalGateSynthesisEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-Gibbs-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
