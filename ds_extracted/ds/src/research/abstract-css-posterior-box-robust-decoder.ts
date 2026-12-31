import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyAbstractCssDeclaredScenarioPosteriorEnvelope,
  type AbstractCssDeclaredScenarioPosteriorEnvelopeRequest,
} from './abstract-css-declared-scenario-posterior-envelope.js';
import { verifyAbstractCssDeclaredScenarioPosteriorEnvelope } from './abstract-css-declared-scenario-posterior-envelope-replay.js';
export interface AbstractCssPosteriorBoxRobustDecoderRequest {
  readonly posterior: AbstractCssDeclaredScenarioPosteriorEnvelopeRequest;
  readonly maximumPolicyWork: number;
}
type Choice = { detector: string; coset: string };
type Fraction = ReturnType<typeof serializeSignedRational>;
type Selected = {
  policy: Choice[];
  knownCorrectByScenario: Fraction[];
  worstKnownCorrect: Fraction;
  worstKnownPrior: Fraction[];
};
/** Exact robust deterministic recovery over the relaxed bounded-simplex
 * posterior box, containing every posterior consistent with likelihood
 * intervals. No claim that all box vertices are physically feasible. */
export function optimizeAbstractCssPosteriorBoxRobustDecoder(
  input: AbstractCssPosteriorBoxRobustDecoderRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-CSS-posterior-box-robust-deterministic-detector-policy-envelope' as const;
  if (
    !Number.isSafeInteger(r.maximumPolicyWork) ||
    r.maximumPolicyWork < 1 ||
    r.maximumPolicyWork > 100000000
  )
    throw new RangeError('Invalid posterior box policy work cap');
  const posterior = certifyAbstractCssDeclaredScenarioPosteriorEnvelope(r.posterior),
    posteriorReplay = verifyAbstractCssDeclaredScenarioPosteriorEnvelope(r.posterior, posterior);
  if (!posterior.certificate?.table.certificate || !posteriorReplay.certificate)
    return {
      status: 'posterior-box-original-declared-posterior-withheld' as const,
      scope,
      certificate: null,
    };
  const p = posterior.certificate,
    q = p.table.certificate,
    S = p.rows.length,
    records = q.records,
    policyCount = records.reduce((s, row) => s * BigInt(row.cosets.length), 1n),
    work = policyCount * BigInt(records.length * S + S * S * 4 + S * (1 << (S - 1)) * S * 2 + 20);
  if (work > BigInt(r.maximumPolicyWork))
    return { status: 'posterior-box-policy-work-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.posterior.scenarioTable.common.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    lower = p.rows.map((x) => f(x.posteriorLower)),
    upper = p.rows.map((x) => f(x.posteriorUpper));
  if (
    lower.some((v, i) => v.n < 0n || cmp(v, upper[i]!) > 0n || cmp(upper[i]!, one) > 0n) ||
    cmp(
      lower.reduce((s, v) => a.add(s, v), zero),
      one,
    ) > 0n ||
    cmp(
      upper.reduce((s, v) => a.add(s, v), zero),
      one,
    ) < 0n
  )
    throw new Error('Original posterior box has no feasible probability simplex');
  const tables = q.proofs.map(
      (x) =>
        new Map(
          x.decoder.certificate!.rows.map((row) => [
            row.detector,
            new Map(row.cosets.map((c) => [c.coset, f(c.mass)])),
          ]),
        ),
    ),
    tails = q.proofs.map((x) => f(x.decoder.certificate!.unexaminedTailMass));
  const worst = (values: SignedRational[]) => {
    const weights = [...lower],
      order = values
        .map((v, i) => ({ v, i }))
        .sort((x, y) => {
          const d = cmp(x.v, y.v);
          return d < 0n ? -1 : d > 0n ? 1 : x.i - y.i;
        });
    let remain = a.sub(
      one,
      lower.reduce((s, v) => a.add(s, v), zero),
    );
    for (const { i } of order) {
      const room = a.sub(upper[i]!, lower[i]!),
        take = cmp(room, remain) < 0n ? room : remain;
      weights[i] = a.add(weights[i]!, take);
      remain = a.sub(remain, take);
    }
    if (remain.n !== 0n) throw new Error('Original posterior box fill did not normalize');
    return { weights, value: values.reduce((s, v, i) => a.add(s, a.mul(v, weights[i]!)), zero) };
  };
  let best: Selected | null = null,
    bestKnown: SignedRational | null = null,
    bestOptimistic = zero,
    examined = 0;
  const visit = (i: number, policy: Choice[], sums: SignedRational[]) => {
    if (i < records.length) {
      const row = records[i]!;
      for (const coset of row.cosets)
        visit(
          i + 1,
          [...policy, { detector: row.detector, coset }],
          sums.map((v, j) => a.add(v, tables[j]!.get(row.detector)?.get(coset) ?? zero)),
        );
      return;
    }
    examined++;
    const lo = worst(sums),
      hi = worst(sums.map((v, j) => a.add(v, tails[j]!)));
    if (cmp(hi.value, bestOptimistic) > 0n) bestOptimistic = hi.value;
    if (!bestKnown || cmp(lo.value, bestKnown) > 0n) {
      bestKnown = lo.value;
      best = {
        policy,
        knownCorrectByScenario: sums.map(serializeSignedRational),
        worstKnownCorrect: serializeSignedRational(lo.value),
        worstKnownPrior: lo.weights.map(serializeSignedRational),
      };
    }
  };
  visit(
    0,
    [],
    Array.from({ length: S }, () => zero),
  );
  const selected = best as Selected | null;
  if (!selected || BigInt(examined) !== policyCount)
    throw new Error('Original posterior-box policy census incomplete');
  const certificate = {
    posterior,
    posteriorReplay,
    selected,
    policyCount: String(policyCount),
    requiredPolicyWork: String(work),
    policiesExamined: examined,
    optimalRelaxedPosteriorBoxWorstFailureLower: serializeSignedRational(
      a.sub(one, bestOptimistic),
    ),
    optimalRelaxedPosteriorBoxWorstFailureUpper: serializeSignedRational(
      a.sub(one, f(selected.worstKnownCorrect)),
    ),
    posteriorBoxRelaxationOnly: true as const,
    actualHardwareNoiseCalibrationEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-posterior-box-robust-CSS-decoder-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
