import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssScenarioTableBundle } from './abstract-css-scenario-table-bundle-replay.js';
import type {
  AbstractCssDeclaredScenarioPosteriorEnvelopeRequest,
  certifyAbstractCssDeclaredScenarioPosteriorEnvelope,
} from './abstract-css-declared-scenario-posterior-envelope.js';
export type AbstractCssDeclaredScenarioPosteriorEnvelopeReport = ReturnType<
  typeof certifyAbstractCssDeclaredScenarioPosteriorEnvelope
>;
/** Independent direct per-observation likelihood product and interval
 * normalization from original verified model tables. */
export function verifyAbstractCssDeclaredScenarioPosteriorEnvelope(
  input: AbstractCssDeclaredScenarioPosteriorEnvelopeRequest,
  claimed: AbstractCssDeclaredScenarioPosteriorEnvelopeReport,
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
    const S = r.scenarioTable.scenarios.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumObservations, 1, 64) ||
      !safe(r.detectorRecords.length, 1, r.maximumObservations) ||
      r.declaredPrior.length !== S ||
      new Set(r.declaredPrior.map((x) => x.scenarioId)).size !== S ||
      r.scenarioTable.scenarios.some((x, i) => r.declaredPrior[i]?.scenarioId !== x.id)
    )
      return mismatch('Original declared observation or prior scenario identity invalid');
    const a = boundedComplexRational(r.scenarioTable.common.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      priors = r.declaredPrior.map((x) => f(x.probability));
    if (
      priors.some((v) => v.n < 0n || v.n > v.d) ||
      cmp(
        priors.reduce((s, v) => a.add(s, v), zero),
        one,
      ) !== 0n
    )
      return mismatch('Original declared observation prior normalization differs');
    const table = verifyAbstractCssScenarioTableBundle(r.scenarioTable, c.table);
    if (
      !table.certificate ||
      Object.is(c.table.certificate, null) ||
      JSON.stringify(table) !== JSON.stringify(c.tableReplay)
    )
      return mismatch('Original verified scenario table differs');
    const q = c.table.certificate,
      first = q.proofs[0]!.decoder.certificate!,
      width = first.syndromeDetectorBitCount + first.heraldedLocationIds.length;
    if (
      r.detectorRecords.some(
        (v) => typeof v !== 'string' || v.length !== width || !/^[01]+$/.test(v),
      )
    )
      return mismatch('Original detector observation width invalid');
    const counts = [...new Set(r.detectorRecords)]
      .sort((x, y) => x.localeCompare(y))
      .map((record) => ({ record, count: r.detectorRecords.filter((v) => v === record).length }));
    const lower: SignedRational[] = [],
      upper: SignedRational[] = [],
      weightedLower: SignedRational[] = [],
      weightedUpper: SignedRational[] = [];
    for (const [i, x] of q.proofs.entries()) {
      const d = x.decoder.certificate!,
        tail = f(d.unexaminedTailMass);
      let l = one,
        u = one;
      for (const record of r.detectorRecords) {
        const found = d.rows.find((v) => v.detector === record),
          known = found ? f(found.totalMass) : zero,
          cap = a.add(known, tail);
        l = a.mul(l, known);
        u = a.mul(u, cmp(cap, one) > 0n ? one : cap);
      }
      lower.push(l);
      upper.push(u);
      weightedLower.push(a.mul(priors[i]!, l));
      weightedUpper.push(a.mul(priors[i]!, u));
    }
    const evidenceLower = weightedLower.reduce((s, v) => a.add(s, v), zero),
      evidenceUpper = weightedUpper.reduce((s, v) => a.add(s, v), zero);
    if (evidenceUpper.n === 0n)
      return mismatch('Original observation evidence impossible under declared scenario envelope');
    const ratio = (x: SignedRational, y: SignedRational) => a.f(x.n * y.d, x.d * y.n);
    const rows = r.scenarioTable.scenarios.map((scenario, i) => {
      const ownLo = weightedLower[i]!,
        ownHi = weightedUpper[i]!,
        denLo = a.add(ownLo, a.sub(evidenceUpper, ownHi)),
        denHi = a.add(ownHi, a.sub(evidenceLower, ownLo)),
        lo = denLo.n === 0n ? zero : ratio(ownLo, denLo),
        hi = ownHi.n === 0n ? zero : denHi.n === 0n ? one : ratio(ownHi, denHi);
      return {
        scenarioId: scenario.id,
        prior: serializeSignedRational(priors[i]!),
        likelihoodLower: serializeSignedRational(lower[i]!),
        likelihoodUpper: serializeSignedRational(upper[i]!),
        posteriorLower: serializeSignedRational(lo),
        posteriorUpper: serializeSignedRational(hi),
      };
    });
    const expected = {
        table: c.table,
        tableReplay: table,
        observationCounts: counts,
        evidenceLower: serializeSignedRational(evidenceLower),
        evidenceUpper: serializeSignedRational(evidenceUpper),
        rows,
        conditionalIndependentObservationModelDeclared: true as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-CSS-scenario-posterior-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-scenario-posterior-from-independent-observation-likelihood-envelopes',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original detector observation posterior envelope or calibration scope differs',
      );
    return {
      status: 'verified-declared-CSS-scenario-posterior-envelope' as const,
      certificate: {
        artifactDigest: digest,
        rows,
        evidenceLower: expected.evidenceLower,
        evidenceUpper: expected.evidenceUpper,
        actualHardwareNoiseCalibrationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
