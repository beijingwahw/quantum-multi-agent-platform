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
export interface AbstractCssBayesianHiddenScenarioDecoderRequest {
  readonly scenarioTable: AbstractCssScenarioTableBundleRequest;
  readonly declaredPrior: ReadonlyArray<{
    readonly scenarioId: string;
    readonly probability: Fraction;
  }>;
}
/** Exact Bayesian mixed noise scenario decoder from declared priors; a
 * single detector policy sees no scenario label. Compare with an oracle
 * given that label, while keeping every scenario's unexamined tail. */
export function certifyAbstractCssBayesianHiddenScenarioDecoder(
  input: AbstractCssBayesianHiddenScenarioDecoderRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-repeated-CSS-hidden-scenario-Bayesian-MAP-information-value-envelope' as const,
    S = r.scenarioTable.scenarios.length;
  if (
    r.declaredPrior.length !== S ||
    new Set(r.declaredPrior.map((x) => x.scenarioId)).size !== S ||
    r.scenarioTable.scenarios.some((s, i) => r.declaredPrior[i]?.scenarioId !== s.id)
  )
    throw new RangeError('Original declared priors must follow exact scenario order');
  const a = boundedComplexRational(r.scenarioTable.common.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    priors = r.declaredPrior.map((x) => f(x.probability)),
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  if (
    priors.some((x) => x.n < 0n || x.n > x.d) ||
    cmp(
      priors.reduce((s, v) => a.add(s, v), zero),
      one,
    ) !== 0n
  )
    throw new RangeError('Original declared scenario priors must normalize');
  const table = compileAbstractCssScenarioTableBundle(r.scenarioTable),
    tableReplay = verifyAbstractCssScenarioTableBundle(r.scenarioTable, table);
  if (!table.certificate || !tableReplay.certificate)
    return {
      status: 'Bayesian-hidden-scenario-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const q = table.certificate,
    tables = q.proofs.map(
      (x) =>
        new Map(
          x.decoder.certificate!.rows.map((row) => [
            row.detector,
            new Map(row.cosets.map((c) => [c.coset, f(c.mass)])),
          ]),
        ),
    );
  let accepted = zero,
    hiddenCorrect = zero,
    oracleCorrect = zero;
  for (const [i, p] of q.proofs.entries())
    oracleCorrect = a.add(
      oracleCorrect,
      a.mul(priors[i]!, f(p.decoder.certificate!.truncatedMapCorrectMass)),
    );
  const rows = q.records.flatMap((row) => {
    const mixed = row.cosets
      .map((coset) => ({
        coset,
        mass: tables.reduce(
          (sum, t, i) => a.add(sum, a.mul(priors[i]!, t.get(row.detector)?.get(coset) ?? zero)),
          zero,
        ),
      }))
      .filter((x) => x.mass.n !== 0n);
    if (!mixed.length) return [];
    const best = mixed.reduce((b, v) => (cmp(v.mass, b.mass) > 0n ? v : b)),
      total = mixed.reduce((s, v) => a.add(s, v.mass), zero);
    hiddenCorrect = a.add(hiddenCorrect, best.mass);
    accepted = a.add(accepted, total);
    return [
      {
        detector: row.detector,
        cosets: mixed.map((x) => ({ coset: x.coset, mass: serializeSignedRational(x.mass) })),
        selectedCoset: best.coset,
        selectedMass: serializeSignedRational(best.mass),
        totalMass: serializeSignedRational(total),
      },
    ];
  });
  const tail = q.proofs.reduce(
    (sum, t, i) => a.add(sum, a.mul(priors[i]!, f(t.decoder.certificate!.unexaminedTailMass))),
    zero,
  );
  if (
    cmp(a.add(accepted, tail), one) !== 0n ||
    cmp(hiddenCorrect, oracleCorrect) > 0n ||
    cmp(oracleCorrect, accepted) > 0n
  )
    throw new Error('Original mixed scenario probability mass invalid');
  const hiddenLower = a.sub(accepted, hiddenCorrect),
    hiddenUpper = a.sub(one, hiddenCorrect),
    awareLower = a.sub(accepted, oracleCorrect),
    awareUpper = a.sub(one, oracleCorrect),
    diffLower = a.sub(hiddenLower, awareUpper),
    diffUpper = a.sub(hiddenUpper, awareLower),
    max0 = (x: SignedRational) => (x.n < 0n ? zero : x);
  const certificate = {
    table,
    tableReplay,
    rows,
    declaredPrior: r.declaredPrior.map((x, i) => ({
      scenarioId: x.scenarioId,
      probability: serializeSignedRational(priors[i]!),
    })),
    weightedEnumeratedMass: serializeSignedRational(accepted),
    weightedUnexaminedTail: serializeSignedRational(tail),
    hiddenScenarioBayesianFailureLower: serializeSignedRational(hiddenLower),
    hiddenScenarioBayesianFailureUpper: serializeSignedRational(hiddenUpper),
    scenarioAwareOracleFailureLower: serializeSignedRational(awareLower),
    scenarioAwareOracleFailureUpper: serializeSignedRational(awareUpper),
    scenarioInformationValueLower: serializeSignedRational(max0(diffLower)),
    scenarioInformationValueUpper: serializeSignedRational(max0(diffUpper)),
    declaredPriorOnly: true as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-Bayesian-hidden-scenario-CSS-decoder-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
