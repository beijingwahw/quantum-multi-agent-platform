import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizeAbstractCssRobustScenarioDecoder,
  type AbstractCssRobustScenarioDecoderRequest,
} from './abstract-css-robust-scenario-decoder.js';
import { verifyAbstractCssRobustScenarioDecoder } from './abstract-css-robust-scenario-decoder-replay.js';
export interface AbstractCssTwoScenarioRandomizedDecoderRequest {
  readonly robust: AbstractCssRobustScenarioDecoderRequest;
  readonly maximumPolicies: number;
  readonly maximumPairWork: number;
}
type Point = { one: SignedRational; two: SignedRational };
/** Two declared scenarios choose before a private policy ticket is sampled.
 * A convex combination of at most two complete detector policies maximizes
 * the smaller known correct mass. Bound omitted mass with a separate game. */
export function optimizeAbstractCssTwoScenarioRandomizedDecoder(
  input: AbstractCssTwoScenarioRandomizedDecoderRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-repeated-CSS-two-scenario-oblivious-randomized-detector-policy-envelope' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    r.robust.scenarios.length !== 2 ||
    !safe(r.maximumPolicies, 1, 512) ||
    !safe(r.maximumPairWork, 1, 100000000)
  )
    throw new RangeError('Invalid two-scenario randomized decoder bounds');
  const robust = optimizeAbstractCssRobustScenarioDecoder(r.robust),
    robustReplay = verifyAbstractCssRobustScenarioDecoder(r.robust, robust);
  if (!robust.certificate || !robustReplay.certificate)
    return {
      status: 'two-scenario-original-robust-model-withheld' as const,
      scope,
      certificate: null,
    };
  const q = robust.certificate,
    count = BigInt(q.policyCount),
    work = 10n * count * count * count + count * BigInt(q.records.length * 4 + 20);
  if (count > BigInt(r.maximumPolicies) || work > BigInt(r.maximumPairWork))
    return {
      status: 'two-scenario-randomized-policy-work-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedComplexRational(r.robust.common.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (v: { numerator: string; denominator: string }) =>
      a.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y),
    div = (x: SignedRational, y: SignedRational) =>
      y.n > 0n ? a.f(x.n * y.d, x.d * y.n) : a.f(-x.n * y.d, -x.d * y.n);
  const maps = q.proofs.map(
      (s) =>
        new Map(
          s.decoder.certificate!.rows.map((row) => [
            row.detector,
            new Map(row.cosets.map((c) => [c.coset, f(c.mass)])),
          ]),
        ),
    ),
    policies: Array<{ choices: Array<{ detector: string; coset: string }>; point: Point }> = [];
  const visit = (i: number, choices: Array<{ detector: string; coset: string }>, point: Point) => {
    if (i === q.records.length) {
      policies.push({ choices, point });
      return;
    }
    const row = q.records[i]!;
    for (const coset of row.cosets)
      visit(i + 1, [...choices, { detector: row.detector, coset }], {
        one: a.add(point.one, maps[0]!.get(row.detector)?.get(coset) ?? zero),
        two: a.add(point.two, maps[1]!.get(row.detector)?.get(coset) ?? zero),
      });
  };
  visit(0, [], { one: zero, two: zero });
  if (BigInt(policies.length) !== count)
    throw new Error('Original complete detector policy population differs');
  const tails = q.unexaminedTailByScenario.map(f),
    solve = (points: Point[]) => {
      let choice = { i: 0, j: 0, p: one, value: zero, point: points[0]! };
      const consider = (i: number, j: number, p: SignedRational) => {
        const q = a.sub(one, p),
          x = points[i]!,
          y = points[j]!,
          point = {
            one: a.add(a.mul(p, x.one), a.mul(q, y.one)),
            two: a.add(a.mul(p, x.two), a.mul(q, y.two)),
          },
          value = min(point.one, point.two);
        if (cmp(value, choice.value) > 0n) choice = { i, j, p, value, point };
      };
      for (let i = 0; i < points.length; i++) consider(i, i, one);
      for (let i = 0; i < points.length; i++)
        for (let j = i + 1; j < points.length; j++) {
          const x = points[i]!,
            y = points[j]!,
            dx = a.sub(x.one, x.two),
            dy = a.sub(y.one, y.two),
            den = a.sub(dx, dy);
          if (den.n === 0n) continue;
          const p = div(a.neg(dy), den);
          if (p.n >= 0n && p.n <= p.d) consider(i, j, p);
        }
      return choice;
    };
  const points = policies.map((x) => x.point),
    lo = solve(points),
    hi = solve(points.map((p) => ({ one: a.add(p.one, tails[0]!), two: a.add(p.two, tails[1]!) })));
  const selected = {
    policyA: policies[lo.i]!.choices,
    policyB: policies[lo.j]!.choices,
    probabilityA: serializeSignedRational(lo.p),
    probabilityB: serializeSignedRational(a.sub(one, lo.p)),
    truncatedCorrectByScenario: [
      serializeSignedRational(lo.point.one),
      serializeSignedRational(lo.point.two),
    ],
    worstTruncatedCorrect: serializeSignedRational(lo.value),
  };
  const certificate = {
    robust,
    robustReplay,
    policyCount: String(count),
    requiredPairWork: String(work),
    selected,
    optimalObliviousRandomizedWorstFailureLower: serializeSignedRational(a.sub(one, hi.value)),
    optimalObliviousRandomizedWorstFailureUpper: serializeSignedRational(a.sub(one, lo.value)),
    randomTicketPrivateFromScenario: true as const,
    scenarioAwareOracleExcluded: true as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-two-oblivious-scenario-randomized-CSS-detector-policy-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
