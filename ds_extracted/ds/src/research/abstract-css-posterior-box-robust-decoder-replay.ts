import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssDeclaredScenarioPosteriorEnvelope } from './abstract-css-declared-scenario-posterior-envelope-replay.js';
import type {
  AbstractCssPosteriorBoxRobustDecoderRequest,
  optimizeAbstractCssPosteriorBoxRobustDecoder,
} from './abstract-css-posterior-box-robust-decoder.js';
export type AbstractCssPosteriorBoxRobustDecoderReport = ReturnType<
  typeof optimizeAbstractCssPosteriorBoxRobustDecoder
>;
/** Independent bounded-simplex vertex enumeration (all but one coordinate
 * at an endpoint) and full mixed-radix detector policy census. */
export function verifyAbstractCssPosteriorBoxRobustDecoder(
  input: AbstractCssPosteriorBoxRobustDecoderRequest,
  claimed: AbstractCssPosteriorBoxRobustDecoderReport,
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
    if (
      !Number.isSafeInteger(r.maximumPolicyWork) ||
      r.maximumPolicyWork < 1 ||
      r.maximumPolicyWork > 100000000
    )
      return mismatch('Original posterior box policy work cap invalid');
    const posterior = verifyAbstractCssDeclaredScenarioPosteriorEnvelope(r.posterior, c.posterior),
      q = c.posterior.certificate.table.certificate;
    if (
      !posterior.certificate ||
      Object.is(q, null) ||
      Object.is(q, undefined) ||
      Object.is(c.posterior.certificate, null) ||
      Object.is(c.posterior.certificate, undefined) ||
      JSON.stringify(posterior) !== JSON.stringify(c.posteriorReplay)
    )
      return mismatch('Original declared posterior table replay differs');
    const rows = c.posterior.certificate.rows,
      S = rows.length,
      records = q.records,
      count = records.reduce((s, v) => s * BigInt(v.cosets.length), 1n),
      work = count * BigInt(records.length * S + S * S * 4 + S * (1 << (S - 1)) * S * 2 + 20);
    if (work > BigInt(r.maximumPolicyWork))
      return mismatch('Original bounded posterior box policy work exceeded');
    const a = boundedComplexRational(r.posterior.scenarioTable.common.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      lower = rows.map((x) => f(x.posteriorLower)),
      upper = rows.map((x) => f(x.posteriorUpper));
    if (
      lower.some((x, i) => x.n < 0n || cmp(x, upper[i]!) > 0n || cmp(upper[i]!, one) > 0n) ||
      cmp(
        lower.reduce((s, v) => a.add(s, v), zero),
        one,
      ) > 0n ||
      cmp(
        upper.reduce((s, v) => a.add(s, v), zero),
        one,
      ) < 0n
    )
      return mismatch('Original relaxed posterior box infeasible');
    const vertices: SignedRational[][] = [];
    for (let free = 0; free < S; free++)
      for (let mask = 0; mask < 2 ** (S - 1); mask++) {
        let bit = 0;
        const v = Array<SignedRational>(S).fill(zero);
        for (let j = 0; j < S; j++)
          if (j !== free) {
            v[j] = (mask & (1 << bit++)) !== 0 ? upper[j]! : lower[j]!;
          }
        v[free] = a.sub(
          one,
          v.reduce((s, x) => a.add(s, x), zero),
        );
        if (cmp(v[free]!, lower[free]!) >= 0n && cmp(v[free]!, upper[free]!) <= 0n)
          vertices.push(v);
      }
    if (!vertices.length) return mismatch('Original posterior box vertex population empty');
    const dot = (x: SignedRational[], w: SignedRational[]) =>
        x.reduce((s, v, j) => a.add(s, a.mul(v, w[j]!)), zero),
      minimum = (values: SignedRational[]) =>
        vertices.reduce((m, v) => {
          const x = dot(values, v);
          return cmp(x, m) < 0n ? x : m;
        }, one),
      tables = q.proofs.map((x) => x.decoder.certificate!.rows),
      tails = q.proofs.map((x) => f(x.decoder.certificate!.unexaminedTailMass)),
      lookup = records.map((row) =>
        row.cosets.map((coset) =>
          tables.map((t) => {
            const v = t
              .find((x) => x.detector === row.detector)
              ?.cosets.find((x) => x.coset === coset);
            return v ? f(v.mass) : zero;
          }),
        ),
      );
    let best: {
        policy: Array<{ detector: string; coset: string }>;
        known: SignedRational[];
        lo: SignedRational;
      } | null = null,
      optimistic = zero;
    for (let ordinal = 0n; ordinal < count; ordinal++) {
      let q = ordinal;
      const choices = Array<number>(records.length).fill(0);
      for (let i = records.length - 1; i >= 0; i--) {
        const radix = BigInt(records[i]!.cosets.length);
        choices[i] = Number(q % radix);
        q /= radix;
      }
      const known = Array.from({ length: S }, (_, j) =>
          choices.reduce((s, digit, i) => a.add(s, lookup[i]![digit]![j]!), zero),
        ),
        lo = minimum(known),
        hi = minimum(known.map((v, j) => a.add(v, tails[j]!)));
      if (cmp(hi, optimistic) > 0n) optimistic = hi;
      if (!best || cmp(lo, best.lo) > 0n)
        best = {
          policy: records.map((row, i) => ({
            detector: row.detector,
            coset: row.cosets[choices[i]!]!,
          })),
          known,
          lo,
        };
    }
    if (!best) return mismatch('Original posterior box policy population empty');
    const claimedWeights = c.selected.worstKnownPrior.map(f);
    if (
      claimedWeights.length !== S ||
      claimedWeights.some((v, i) => cmp(v, lower[i]!) < 0n || cmp(v, upper[i]!) > 0n) ||
      cmp(
        claimedWeights.reduce((s, v) => a.add(s, v), zero),
        one,
      ) !== 0n ||
      cmp(dot(best.known, claimedWeights), best.lo) !== 0n
    )
      return mismatch('Original worst prior witness not feasible and optimal');
    const selected = {
        policy: best.policy,
        knownCorrectByScenario: best.known.map(serializeSignedRational),
        worstKnownCorrect: serializeSignedRational(best.lo),
        worstKnownPrior: claimedWeights.map(serializeSignedRational),
      },
      expected = {
        posterior: c.posterior,
        posteriorReplay: posterior,
        selected,
        policyCount: String(count),
        requiredPolicyWork: String(work),
        policiesExamined: Number(count),
        optimalRelaxedPosteriorBoxWorstFailureLower: serializeSignedRational(
          a.sub(one, optimistic),
        ),
        optimalRelaxedPosteriorBoxWorstFailureUpper: serializeSignedRational(a.sub(one, best.lo)),
        posteriorBoxRelaxationOnly: true as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-posterior-box-robust-CSS-decoder-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-posterior-box-robust-deterministic-detector-policy-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original posterior-box robust policy or risk bounds differ');
    return {
      status: 'verified-declared-posterior-box-robust-CSS-decoder-envelope' as const,
      certificate: {
        artifactDigest: digest,
        selected,
        optimalRelaxedPosteriorBoxWorstFailureLower:
          expected.optimalRelaxedPosteriorBoxWorstFailureLower,
        optimalRelaxedPosteriorBoxWorstFailureUpper:
          expected.optimalRelaxedPosteriorBoxWorstFailureUpper,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
