import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  CategoricalShotConfidenceBoxRequest,
  CategoricalShotEndpointBracket,
  certifyCategoricalShotConfidenceBox,
} from './categorical-shot-confidence-box.js';
export type CategoricalShotConfidenceBoxReport = ReturnType<
  typeof certifyCategoricalShotConfidenceBox
>;
/** Recount every original shot, directly sum both adjacent exact binomial
 * tails, independently enforce simultaneous family and replay term caps. */
export function verifyCategoricalShotConfidenceBox(
  input: CategoricalShotConfidenceBoxRequest,
  claimed: CategoricalShotConfidenceBoxReport,
  maximumReplayTerms: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.outcomes.length,
    N = r.shots.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !r.modelId ||
    !Object.is(r.assumption, 'fixed-iid-categorical-outcome-shots') ||
    !safe(n, 2, 32) ||
    !safe(N, 1, 2048) ||
    !safe(r.gridBits, 8, 19) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maximumWork, 1, 5000000) ||
    !safe(maximumReplayTerms, 1, 1000000) ||
    new Set(r.outcomes).size !== n ||
    r.outcomes.some((x) => !x) ||
    new Set(r.shots.map((s) => s.id)).size !== N ||
    r.shots.some((s) => !s.id || !r.outcomes.includes(s.outcomeId))
  )
    throw new RangeError('Invalid categorical replay shot population');
  const alpha = parseExactProbabilityFraction(
      r.alphaPerEndpoint.numerator,
      r.alphaPerEndpoint.denominator,
      r.maxIntegerBits,
    ),
    family = parseExactProbabilityFraction(
      r.maximumFamilyAlpha.numerator,
      r.maximumFamilyAlpha.denominator,
      r.maxIntegerBits,
    );
  if (
    alpha.p <= 0n ||
    alpha.p >= alpha.q ||
    family.p <= 0n ||
    family.p >= family.q ||
    BigInt(2 * n) * alpha.p * family.q > family.p * alpha.q
  )
    throw new RangeError('Invalid categorical replay family allocation');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    D = 1n << BigInt(r.gridBits),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r.modelId,
          r.outcomes,
          r.shots,
          r.assumption,
          r.alphaPerEndpoint,
          r.maximumFamilyAlpha,
          r.gridBits,
        ]),
      )
      .digest('hex');
  if (
    !Object.is(p.status, 'certified-categorical-shot-confidence-box') ||
    !Object.is(
      p.scope,
      'simultaneous-outward-categorical-marginals-conditional-on-fixed-iid-shots',
    ) ||
    !Object.is(c.hardwareExecuted, false) ||
    c.modelDigest !== digest ||
    c.shots !== N ||
    c.endpointCount !== 2 * n ||
    c.rows.length !== n
  )
    return mismatch('categorical confidence source or endpoint population differs');
  let work = N,
    terms = 0;
  const counts = r.outcomes.map((id) => r.shots.filter((s) => s.outcomeId === id).length);
  const requiredTerms = counts.reduce(
    (s, x) => s + (x > 0 ? 2 * (N + 1) : 0) + (N - x > 0 ? 2 * (N + 1) : 0),
    0,
  );
  if (requiredTerms > maximumReplayTerms)
    return {
      status: 'independent-categorical-shot-confidence-term-cap-withheld' as const,
      certificate: null,
    };
  const denom = D ** BigInt(N);
  const tail = (x: number, q: bigint) => {
    let choose = 1n,
      sum = 0n;
    for (let j = 0; j <= N; j++) {
      terms++;
      if (j >= x) sum += choose * q ** BigInt(j) * (D - q) ** BigInt(N - j);
      if (j < N) choose = (choose * BigInt(N - j)) / BigInt(j + 1);
    }
    return sum;
  };
  const wire = (s: string) =>
    typeof s === 'string' && s.length <= r.maxIntegerBits + 1 && /^(0|[1-9][0-9]*)$/.test(s)
      ? BigInt(s)
      : null;
  const endpoint = (x: number, b: CategoricalShotEndpointBracket) => {
    const required =
      x === 0 ? 0 : (r.gridBits + 2) * (Math.min(x, N - x + 1) + 2) + (x < N - x + 1 ? 0 : x);
    const intermediateBits =
      N * r.gridBits +
      Math.max(alpha.q.toString(2).length, r.gridBits + Math.ceil(Math.log2(N + 1)) + 2) +
      2;
    if (
      work >= r.maximumWork ||
      b.requiredWork !== required ||
      work + required > r.maximumWork ||
      intermediateBits > r.maxIntegerBits
    )
      return false;
    work += required;
    if (x === 0)
      return (
        b.lower === '0' &&
        b.adjacentUpper === '0' &&
        b.denominator === String(D) &&
        b.lowerTailNumerator === null &&
        b.upperTailNumerator === null &&
        b.tailDenominator === null
      );
    const lo = wire(b.lower),
      hi = wire(b.adjacentUpper);
    if (
      lo === null ||
      hi === null ||
      hi > D ||
      hi - lo !== 1n ||
      b.denominator !== String(D) ||
      b.tailDenominator !== String(denom)
    )
      return false;
    const a = tail(x, lo),
      z = tail(x, hi);
    return (
      b.lowerTailNumerator === String(a) &&
      b.upperTailNumerator === String(z) &&
      a * alpha.q <= denom * alpha.p &&
      z * alpha.q > denom * alpha.p
    );
  };
  const outcomes = [];
  for (const [i, id] of r.outcomes.entries()) {
    const row = c.rows[i]!,
      count = counts[i]!;
    if (
      row.id !== id ||
      row.count !== count ||
      !endpoint(count, row.lowerBracket) ||
      !endpoint(N - count, row.complementBracket) ||
      row.lowerNumerator !== Number(row.lowerBracket.lower) ||
      row.upperNumerator !== Number(D) - Number(row.complementBracket.lower)
    )
      return mismatch('independent exact binomial endpoint differs');
    outcomes.push({ id, lowerNumerator: row.lowerNumerator, upperNumerator: row.upperNumerator });
  }
  const box = { denominator: Number(D), outcomes };
  if (
    terms !== requiredTerms ||
    work !== c.work ||
    JSON.stringify(c.box) !== JSON.stringify(box) ||
    outcomes.reduce((a, b) => a + b.lowerNumerator, 0) > Number(D) ||
    outcomes.reduce((a, b) => a + b.upperNumerator, 0) < Number(D)
  )
    return mismatch('categorical confidence box, simultaneous work or simplex differs');
  return {
    status: 'verified-categorical-shot-confidence-box' as const,
    certificate: {
      modelDigest: digest,
      box,
      shots: N,
      endpointCount: 2 * n,
      replayTerms: terms,
      hardwareExecuted: false as const,
    },
  };
}
