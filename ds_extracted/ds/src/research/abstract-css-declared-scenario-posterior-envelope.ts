import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  compileAbstractCssScenarioTableBundle,
  type AbstractCssScenarioTableBundleRequest,
} from './abstract-css-scenario-table-bundle.js';
import { verifyAbstractCssScenarioTableBundle } from './abstract-css-scenario-table-bundle-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface AbstractCssDeclaredScenarioPosteriorEnvelopeRequest {
  readonly scenarioTable: AbstractCssScenarioTableBundleRequest;
  readonly declaredPrior: ReadonlyArray<{
    readonly scenarioId: string;
    readonly probability: Fraction;
  }>;
  /** Independent declared observation shots conditional on one common
   * hidden scenario. These are user/model inputs, not acquired hardware data. */
  readonly detectorRecords: readonly string[];
  readonly maximumObservations: number;
}
/** Conservative likelihood and posterior interval from authenticated
 * truncated detector tables. Every unseen probability tail may add to an
 * observed detector, never silently assumed absent. */
export function certifyAbstractCssDeclaredScenarioPosteriorEnvelope(
  input: AbstractCssDeclaredScenarioPosteriorEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-CSS-scenario-posterior-from-independent-observation-likelihood-envelopes' as const,
    S = r.scenarioTable.scenarios.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumObservations, 1, 64) ||
    !safe(r.detectorRecords.length, 1, r.maximumObservations) ||
    r.declaredPrior.length !== S ||
    new Set(r.declaredPrior.map((x) => x.scenarioId)).size !== S ||
    r.scenarioTable.scenarios.some((x, i) => r.declaredPrior[i]?.scenarioId !== x.id)
  )
    throw new RangeError('Invalid original declared observation or scenario prior identity');
  const a = boundedComplexRational(r.scenarioTable.common.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    priors = r.declaredPrior.map((x) => f(x.probability));
  if (
    priors.some((p) => p.n < 0n || p.n > p.d) ||
    cmp(
      priors.reduce((s, v) => a.add(s, v), zero),
      one,
    ) !== 0n
  )
    throw new RangeError('Original declared observation priors must normalize');
  const table = compileAbstractCssScenarioTableBundle(r.scenarioTable),
    tableReplay = verifyAbstractCssScenarioTableBundle(r.scenarioTable, table);
  if (!table.certificate || !tableReplay.certificate)
    return {
      status: 'declared-scenario-posterior-table-withheld' as const,
      scope,
      certificate: null,
    };
  const q = table.certificate,
    first = q.proofs[0]!.decoder.certificate!,
    width = first.syndromeDetectorBitCount + first.heraldedLocationIds.length;
  if (
    r.detectorRecords.some((v) => typeof v !== 'string' || v.length !== width || !/^[01]+$/.test(v))
  )
    throw new RangeError('Original complete declared detector observation width invalid');
  const counts = new Map<string, number>();
  for (const record of r.detectorRecords) counts.set(record, (counts.get(record) ?? 0) + 1);
  const observed = [...counts.entries()].sort((x, y) => x[0].localeCompare(y[0])),
    power = (v: SignedRational, n: number) => {
      let result = one;
      for (let i = 0; i < n; i++) result = a.mul(result, v);
      return result;
    },
    likelihoods = q.proofs.map((p, i) => {
      const d = p.decoder.certificate!,
        byDetector = new Map(d.rows.map((row) => [row.detector, f(row.totalMass)])),
        tail = f(d.unexaminedTailMass);
      let lo = one,
        hi = one;
      for (const [detector, count] of observed) {
        const known = byDetector.get(detector) ?? zero,
          optimistic = a.add(known, tail),
          upper = cmp(optimistic, one) > 0n ? one : optimistic;
        lo = a.mul(lo, power(known, count));
        hi = a.mul(hi, power(upper, count));
      }
      return {
        id: p.id,
        lo,
        hi,
        weightedLo: a.mul(priors[i]!, lo),
        weightedHi: a.mul(priors[i]!, hi),
      };
    }),
    evidenceLower = likelihoods.reduce((s, v) => a.add(s, v.weightedLo), zero),
    evidenceUpper = likelihoods.reduce((s, v) => a.add(s, v.weightedHi), zero);
  if (evidenceUpper.n === 0n)
    return {
      status: 'declared-observation-impossible-under-original-scenario-envelope' as const,
      scope,
      certificate: null,
    };
  const ratio = (x: SignedRational, y: SignedRational) => a.f(x.n * y.d, x.d * y.n);
  const rows = likelihoods.map((x, i) => {
    const othersUpper = likelihoods.reduce(
        (s, v, j) => (j === i ? s : a.add(s, v.weightedHi)),
        zero,
      ),
      othersLower = likelihoods.reduce((s, v, j) => (j === i ? s : a.add(s, v.weightedLo)), zero),
      lowerDen = a.add(x.weightedLo, othersUpper),
      upperDen = a.add(x.weightedHi, othersLower),
      lower = lowerDen.n === 0n ? zero : ratio(x.weightedLo, lowerDen),
      upper =
        x.weightedHi.n === 0n ? zero : upperDen.n === 0n ? one : ratio(x.weightedHi, upperDen);
    return {
      scenarioId: x.id,
      prior: serializeSignedRational(priors[i]!),
      likelihoodLower: serializeSignedRational(x.lo),
      likelihoodUpper: serializeSignedRational(x.hi),
      posteriorLower: serializeSignedRational(lower),
      posteriorUpper: serializeSignedRational(upper),
    };
  });
  const certificate = {
    table,
    tableReplay,
    observationCounts: observed.map(([record, count]) => ({ record, count })),
    evidenceLower: serializeSignedRational(evidenceLower),
    evidenceUpper: serializeSignedRational(evidenceUpper),
    rows,
    conditionalIndependentObservationModelDeclared: true as const,
    actualHardwareNoiseCalibrationEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-CSS-scenario-posterior-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
