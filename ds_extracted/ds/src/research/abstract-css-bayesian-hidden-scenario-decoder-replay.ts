import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssScenarioTableBundle } from './abstract-css-scenario-table-bundle-replay.js';
import type {
  AbstractCssBayesianHiddenScenarioDecoderRequest,
  certifyAbstractCssBayesianHiddenScenarioDecoder,
} from './abstract-css-bayesian-hidden-scenario-decoder.js';
export type AbstractCssBayesianHiddenScenarioDecoderReport = ReturnType<
  typeof certifyAbstractCssBayesianHiddenScenarioDecoder
>;
/** Independently aggregate weighted joint detector/coset masses directly
 * from each authenticated scenario table, then compare hidden vs given labels. */
export function verifyAbstractCssBayesianHiddenScenarioDecoder(
  input: AbstractCssBayesianHiddenScenarioDecoderRequest,
  claimed: AbstractCssBayesianHiddenScenarioDecoderReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const S = r.scenarioTable.scenarios.length;
    if (
      r.declaredPrior.length !== S ||
      new Set(r.declaredPrior.map((x) => x.scenarioId)).size !== S ||
      r.scenarioTable.scenarios.some((s, i) => r.declaredPrior[i]?.scenarioId !== s.id)
    )
      return mismatch('Original declared scenario prior identity differs');
    const a = boundedComplexRational(r.scenarioTable.common.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      priors = r.declaredPrior.map((x) => f(x.probability)),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    if (
      priors.some((x) => x.n < 0n || x.n > x.d) ||
      cmp(
        priors.reduce((s, v) => a.add(s, v), zero),
        one,
      ) !== 0n
    )
      return mismatch('Original declared priors not normalized');
    const table = verifyAbstractCssScenarioTableBundle(r.scenarioTable, c.table);
    if (
      !table.certificate ||
      Object.is(c.table.certificate, null) ||
      JSON.stringify(table) !== JSON.stringify(c.tableReplay)
    )
      return mismatch('Original independent scenario decoder table proof differs');
    const q = c.table.certificate,
      mixed = new Map<string, Map<string, SignedRational>>();
    let oracleCorrect = zero,
      known = zero,
      tail = zero;
    for (const [i, x] of q.proofs.entries()) {
      const d = x.decoder.certificate!,
        prior = priors[i]!;
      tail = a.add(tail, a.mul(prior, f(d.unexaminedTailMass)));
      for (const row of d.rows) {
        const group = mixed.get(row.detector) ?? new Map<string, SignedRational>();
        const own = row.cosets.map((v) => ({ coset: v.coset, mass: a.mul(prior, f(v.mass)) }));
        for (const v of own)
          if (v.mass.n !== 0n) group.set(v.coset, a.add(group.get(v.coset) ?? zero, v.mass));
        if (group.size) mixed.set(row.detector, group);
        const max = own.reduce((s, v) => (cmp(s, v.mass) >= 0n ? s : v.mass), zero);
        oracleCorrect = a.add(oracleCorrect, max);
        known = a.add(
          known,
          own.reduce((s, v) => a.add(s, v.mass), zero),
        );
      }
    }
    let hiddenCorrect = zero;
    const rows = [...mixed.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([detector, group]) => {
        const cosets = [...group.entries()].sort((a, b) =>
            a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
          ),
          best = cosets.reduce((x, y) => (cmp(x[1], y[1]) >= 0n ? x : y)),
          total = cosets.reduce((s, v) => a.add(s, v[1]), zero);
        hiddenCorrect = a.add(hiddenCorrect, best[1]);
        return {
          detector,
          cosets: cosets.map(([coset, mass]) => ({ coset, mass: serializeSignedRational(mass) })),
          selectedCoset: best[0],
          selectedMass: serializeSignedRational(best[1]),
          totalMass: serializeSignedRational(total),
        };
      });
    if (
      cmp(a.add(known, tail), one) !== 0n ||
      cmp(hiddenCorrect, oracleCorrect) > 0n ||
      cmp(oracleCorrect, known) > 0n
    )
      return mismatch('Original joint scenario probability normalization differs');
    const hiddenLower = a.sub(known, hiddenCorrect),
      hiddenUpper = a.sub(one, hiddenCorrect),
      awareLower = a.sub(known, oracleCorrect),
      awareUpper = a.sub(one, oracleCorrect),
      gap = a.sub(oracleCorrect, hiddenCorrect),
      gapLower = a.sub(gap, tail),
      gapUpper = a.add(gap, tail);
    const expected = {
        table: c.table,
        tableReplay: table,
        rows,
        declaredPrior: r.declaredPrior.map((x, i) => ({
          scenarioId: x.scenarioId,
          probability: serializeSignedRational(priors[i]!),
        })),
        weightedEnumeratedMass: serializeSignedRational(known),
        weightedUnexaminedTail: serializeSignedRational(tail),
        hiddenScenarioBayesianFailureLower: serializeSignedRational(hiddenLower),
        hiddenScenarioBayesianFailureUpper: serializeSignedRational(hiddenUpper),
        scenarioAwareOracleFailureLower: serializeSignedRational(awareLower),
        scenarioAwareOracleFailureUpper: serializeSignedRational(awareUpper),
        scenarioInformationValueLower: serializeSignedRational(gapLower.n < 0n ? zero : gapLower),
        scenarioInformationValueUpper: serializeSignedRational(gapUpper),
        declaredPriorOnly: true as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-Bayesian-hidden-scenario-CSS-decoder-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-repeated-CSS-hidden-scenario-Bayesian-MAP-information-value-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original hidden scenario mixture or information value interval differs');
    return {
      status: 'verified-declared-Bayesian-hidden-scenario-CSS-decoder-envelope' as const,
      certificate: {
        artifactDigest: digest,
        hiddenScenarioBayesianFailureLower: expected.hiddenScenarioBayesianFailureLower,
        hiddenScenarioBayesianFailureUpper: expected.hiddenScenarioBayesianFailureUpper,
        scenarioInformationValueLower: expected.scenarioInformationValueLower,
        scenarioInformationValueUpper: expected.scenarioInformationValueUpper,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
