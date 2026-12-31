import { createHash } from 'node:crypto';
export interface FiniteLinkRetryDebitSurvivalRequest {
  readonly independentSuccessNumerator: number;
  readonly independentSuccessDenominator: number;
  readonly sessionsPerTrial: number;
  readonly attemptsPerSessionCap: number;
  readonly trials: number;
  readonly maximumIntegerBits: number;
  readonly maximumConvolutionWork: number;
}
type Row = { issuedAttempts: number; survivors: number; weight: bigint };
const key = (d: number, s: number) => d + ':' + s;
/** Exact finite independent link-opening law. A trial aborts at the first
 * exhausted opening. A common denominator includes unissued hypothetical
 * draws only for counting, never as actual issued attempts. */
export function evaluateFiniteLinkRetryDebitSurvivalLaw(
  input: FiniteLinkRetryDebitSurvivalRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-independent-reset-capped-link-openings-joint-issued-attempt-survivor-law' as const;
  const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !bounded(r.independentSuccessDenominator, 1, 1000000) ||
    !bounded(r.independentSuccessNumerator, 0, r.independentSuccessDenominator) ||
    !bounded(r.sessionsPerTrial, 1, 8) ||
    !bounded(r.attemptsPerSessionCap, 1, 16) ||
    !bounded(r.trials, 1, 64) ||
    !bounded(r.maximumIntegerBits, 1, 65536) ||
    !bounded(r.maximumConvolutionWork, 1, 10000000)
  )
    throw new RangeError('Invalid finite independent link law bounds');
  const a = BigInt(r.independentSuccessNumerator),
    b = BigInt(r.independentSuccessDenominator),
    f = b - a,
    m = r.attemptsPerSessionCap,
    k = r.sessionsPerTrial,
    n = r.trials,
    trialCap = m * k,
    reservation = n * trialCap;
  const upperBits = reservation * Math.log2(Number(b)) + 1;
  if (upperBits > r.maximumIntegerBits + 1)
    return { status: 'link-law-integer-budget-withheld' as const, scope, certificate: null };
  const denominator = b ** BigInt(reservation);
  if (denominator.toString(2).length > r.maximumIntegerBits)
    return { status: 'link-law-integer-budget-withheld' as const, scope, certificate: null };
  const push = (map: Map<string, Row>, d: number, s: number, w: bigint) => {
    if (w === 0n) return;
    const q = key(d, s),
      old = map.get(q);
    map.set(q, { issuedAttempts: d, survivors: s, weight: (old?.weight ?? 0n) + w });
  };
  const trial = new Map<string, Row>();
  let active = new Map<number, bigint>([[0, 1n]]);
  let work = 0;
  for (let j = 0; j < k; j++) {
    const next = new Map<number, bigint>();
    for (const [d, w] of active) {
      if (++work > r.maximumConvolutionWork)
        return { status: 'link-law-work-withheld' as const, scope, certificate: null };
      push(trial, d + m, 0, w * f ** BigInt(m) * b ** BigInt(trialCap - d - m));
      for (let h = 1; h <= m; h++) {
        if (++work > r.maximumConvolutionWork)
          return { status: 'link-law-work-withheld' as const, scope, certificate: null };
        const weight = w * f ** BigInt(h - 1) * a;
        if (weight === 0n) continue;
        if (j === k - 1) push(trial, d + h, 1, weight * b ** BigInt(trialCap - d - h));
        else next.set(d + h, (next.get(d + h) ?? 0n) + weight);
      }
    }
    active = next;
  }
  let law = new Map<string, Row>();
  push(law, 0, 0, 1n);
  for (let j = 0; j < n; j++) {
    const next = new Map<string, Row>();
    for (const x of law.values())
      for (const y of trial.values()) {
        if (++work > r.maximumConvolutionWork)
          return { status: 'link-law-work-withheld' as const, scope, certificate: null };
        push(
          next,
          x.issuedAttempts + y.issuedAttempts,
          x.survivors + y.survivors,
          x.weight * y.weight,
        );
      }
    law = next;
  }
  const rows = [...law.values()].sort(
    (x, y) => x.issuedAttempts - y.issuedAttempts || x.survivors - y.survivors,
  );
  if (rows.reduce((x, y) => x + y.weight, 0n) !== denominator)
    throw new Error('Link law probability mass mismatch');
  const payload = {
    maximumReservation: reservation,
    commonDenominator: String(denominator),
    jointRows: rows.map((x) => ({ ...x, weight: String(x.weight) })),
    expectedIssuedAttemptsNumerator: String(
      rows.reduce((x, y) => x + BigInt(y.issuedAttempts) * y.weight, 0n),
    ),
    expectedSurvivorsNumerator: String(
      rows.reduce((x, y) => x + BigInt(y.survivors) * y.weight, 0n),
    ),
    noSurvivorNumerator: String(rows.reduce((x, y) => x + (y.survivors === 0 ? y.weight : 0n), 0n)),
    work,
    actualIssuedAttemptsDistinctFromReservation: true as const,
    stationaryIndependentDeclaredLawOnly: true as const,
  };
  return {
    status: 'certified-exact-link-retry-debit-survival-law' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
