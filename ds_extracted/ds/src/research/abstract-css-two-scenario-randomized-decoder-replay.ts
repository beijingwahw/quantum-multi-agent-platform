import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRobustScenarioDecoder } from './abstract-css-robust-scenario-decoder-replay.js';
import type {
  AbstractCssTwoScenarioRandomizedDecoderRequest,
  optimizeAbstractCssTwoScenarioRandomizedDecoder,
} from './abstract-css-two-scenario-randomized-decoder.js';
export type AbstractCssTwoScenarioRandomizedDecoderReport = ReturnType<
  typeof optimizeAbstractCssTwoScenarioRandomizedDecoder
>;
/** Independent dual envelope: minimize the largest policy value over
 * every intersection and endpoint of the two-scenario mixing parameter. */
export function verifyAbstractCssTwoScenarioRandomizedDecoder(
  input: AbstractCssTwoScenarioRandomizedDecoderRequest,
  claimed: AbstractCssTwoScenarioRandomizedDecoderReport,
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
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      r.robust.scenarios.length !== 2 ||
      !safe(r.maximumPolicies, 1, 512) ||
      !safe(r.maximumPairWork, 1, 100000000)
    )
      return mismatch('Original two-scenario randomized decoder caps invalid');
    const robust = verifyAbstractCssRobustScenarioDecoder(r.robust, c.robust);
    if (
      !robust.certificate ||
      Object.is(c.robust.certificate, null) ||
      JSON.stringify(robust) !== JSON.stringify(c.robustReplay)
    )
      return mismatch('Original robust decoder proof differs');
    const q = c.robust.certificate,
      records = q.records,
      count = BigInt(q.policyCount),
      work = 10n * count * count * count + count * BigInt(records.length * 4 + 20);
    if (count > BigInt(r.maximumPolicies) || work > BigInt(r.maximumPairWork) || count < 1n)
      return mismatch('Original randomized policy work cap exceeded');
    const a = boundedComplexRational(r.robust.common.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (v: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      div = (x: SignedRational, y: SignedRational) =>
        y.n > 0n ? a.f(x.n * y.d, x.d * y.n) : a.f(-x.n * y.d, -x.d * y.n);
    const tables = q.proofs.map((s) => s.decoder.certificate!.rows),
      value = (policy: ReadonlyArray<{ detector: string; coset: string }>) =>
        tables.map((t) =>
          policy.reduce((sum, b) => {
            const found = t
              .find((row) => row.detector === b.detector)
              ?.cosets.find((c) => c.coset === b.coset);
            return a.add(sum, found ? f(found.mass) : zero);
          }, zero),
        );
    const points: SignedRational[][] = [];
    for (let ordinal = 0n; ordinal < count; ordinal++) {
      let x = ordinal;
      const digits = Array<number>(records.length).fill(0);
      for (let i = records.length - 1; i >= 0; i--) {
        const n = BigInt(records[i]!.cosets.length);
        digits[i] = Number(x % n);
        x /= n;
      }
      if (x !== 0n) return mismatch('Original mixed radix policy count differs');
      points.push(
        value(
          records.map((row, i) => ({ detector: row.detector, coset: row.cosets[digits[i]!]! })),
        ),
      );
    }
    const dual = (values: SignedRational[][]) => {
      const evaluate = (lambda: SignedRational) =>
        values.reduce((hi, v) => {
          const w = a.add(a.mul(lambda, v[0]!), a.mul(a.sub(one, lambda), v[1]!));
          return cmp(w, hi) > 0n ? w : hi;
        }, zero);
      let best = evaluate(zero);
      const consider = (lambda: SignedRational) => {
        const v = evaluate(lambda);
        if (cmp(v, best) < 0n) best = v;
      };
      consider(one);
      for (let i = 0; i < values.length; i++)
        for (let j = i + 1; j < values.length; j++) {
          const x = values[i]!,
            y = values[j]!,
            den = a.sub(a.sub(x[0]!, x[1]!), a.sub(y[0]!, y[1]!));
          if (den.n === 0n) continue;
          const lambda = div(a.sub(y[1]!, x[1]!), den);
          if (lambda.n >= 0n && lambda.n <= lambda.d) consider(lambda);
        }
      return best;
    };
    const tails = q.unexaminedTailByScenario.map(f),
      lo = dual(points),
      hi = dual(points.map((v) => v.map((x, i) => a.add(x, tails[i]!))));
    const selected = c.selected,
      valid = (policy: typeof selected.policyA) =>
        policy.length === records.length &&
        policy.every(
          (b, i) => b.detector === records[i]!.detector && records[i]!.cosets.includes(b.coset),
        ),
      pa = f(selected.probabilityA),
      pb = f(selected.probabilityB);
    if (
      !valid(selected.policyA) ||
      !valid(selected.policyB) ||
      pa.n < 0n ||
      pb.n < 0n ||
      cmp(a.add(pa, pb), one) !== 0n
    )
      return mismatch('Original randomized detector policy or probability invalid');
    const va = value(selected.policyA),
      vb = value(selected.policyB),
      pointsByScenario = va.map((x, i) => a.add(a.mul(pa, x), a.mul(pb, vb[i]!))),
      worst =
        cmp(pointsByScenario[0]!, pointsByScenario[1]!) <= 0n
          ? pointsByScenario[0]!
          : pointsByScenario[1]!;
    if (cmp(worst, lo) !== 0n)
      return mismatch('Original claimed primal is not equal to independent dual optimum');
    const expected = {
        robust: c.robust,
        robustReplay: robust,
        policyCount: String(count),
        requiredPairWork: String(work),
        selected: {
          policyA: selected.policyA,
          policyB: selected.policyB,
          probabilityA: serializeSignedRational(pa),
          probabilityB: serializeSignedRational(pb),
          truncatedCorrectByScenario: pointsByScenario.map(serializeSignedRational),
          worstTruncatedCorrect: serializeSignedRational(lo),
        },
        optimalObliviousRandomizedWorstFailureLower: serializeSignedRational(a.sub(one, hi)),
        optimalObliviousRandomizedWorstFailureUpper: serializeSignedRational(a.sub(one, lo)),
        randomTicketPrivateFromScenario: true as const,
        scenarioAwareOracleExcluded: true as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(
        p.status,
        'certified-two-oblivious-scenario-randomized-CSS-detector-policy-envelope',
      ) ||
      !Object.is(
        p.scope,
        'finite-repeated-CSS-two-scenario-oblivious-randomized-detector-policy-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original randomized primal/dual robust probability or scope differs');
    return {
      status: 'verified-two-oblivious-scenario-randomized-CSS-detector-policy-envelope' as const,
      certificate: {
        artifactDigest: digest,
        selected: expected.selected,
        optimalObliviousRandomizedWorstFailureLower:
          expected.optimalObliviousRandomizedWorstFailureLower,
        optimalObliviousRandomizedWorstFailureUpper:
          expected.optimalObliviousRandomizedWorstFailureUpper,
        randomTicketPrivateFromScenario: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
