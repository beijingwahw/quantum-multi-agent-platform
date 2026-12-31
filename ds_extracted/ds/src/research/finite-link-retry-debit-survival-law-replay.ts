import { createHash } from 'node:crypto';
import type {
  FiniteLinkRetryDebitSurvivalRequest,
  evaluateFiniteLinkRetryDebitSurvivalLaw,
} from './finite-link-retry-debit-survival-law.js';
type Result = ReturnType<typeof evaluateFiniteLinkRetryDebitSurvivalLaw>;
type State = { d: number; s: number; alive: boolean; success: boolean; weight: bigint };
/** Replays each fixed hypothetical Bernoulli opportunity, not the producer's
 * stopped-opening convolution. Skipped slots multiply weight by total mass
 * but never increment debit. */
export function verifyFiniteLinkRetryDebitSurvivalLaw(
  input: FiniteLinkRetryDebitSurvivalRequest,
  p: Result,
) {
  const fail = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  const r = structuredClone(input),
    c = p.certificate;
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
    if (
      !Object.is(p.status, 'certified-exact-link-retry-debit-survival-law') ||
      !Object.is(
        p.scope,
        'finite-independent-reset-capped-link-openings-joint-issued-attempt-survivor-law',
      ) ||
      !valid(r.independentSuccessDenominator, 1, 1000000) ||
      !valid(r.independentSuccessNumerator, 0, r.independentSuccessDenominator) ||
      !valid(r.sessionsPerTrial, 1, 8) ||
      !valid(r.attemptsPerSessionCap, 1, 16) ||
      !valid(r.trials, 1, 64) ||
      !valid(r.maximumIntegerBits, 1, 65536) ||
      !valid(r.maximumConvolutionWork, 1, 10000000) ||
      !valid(c.work, 1, r.maximumConvolutionWork)
    )
      return fail('scope or bounds');
    const reservation = r.trials * r.sessionsPerTrial * r.attemptsPerSessionCap,
      b = BigInt(r.independentSuccessDenominator),
      a = BigInt(r.independentSuccessNumerator),
      den = b ** BigInt(reservation);
    if (
      den.toString(2).length > r.maximumIntegerBits ||
      c.maximumReservation !== reservation ||
      c.commonDenominator !== String(den) ||
      !Object.is(c.actualIssuedAttemptsDistinctFromReservation, true) ||
      !Object.is(c.stationaryIndependentDeclaredLawOnly, true)
    )
      return fail('denominator or reservation mismatch');
    const step = (map: Map<string, State>, x: State) => {
      if (x.weight === 0n) return;
      const id = [x.d, x.s, +x.alive, +x.success].join(':');
      map.set(id, { ...x, weight: x.weight + (map.get(id)?.weight ?? 0n) });
    };
    let current = new Map<string, State>();
    step(current, { d: 0, s: 0, alive: true, success: false, weight: 1n });
    let visits = 0;
    for (let trial = 0; trial < r.trials; trial++) {
      for (let sess = 0; sess < r.sessionsPerTrial; sess++) {
        for (let slot = 0; slot < r.attemptsPerSessionCap; slot++) {
          const next = new Map<string, State>();
          for (const x of current.values()) {
            if (++visits > Math.min(20000000, r.maximumConvolutionWork * 16))
              return {
                status: 'independent-link-law-replay-work-withheld' as const,
                certificate: null,
              };
            if (!x.alive || x.success) step(next, { ...x, weight: x.weight * b });
            else {
              step(next, { ...x, d: x.d + 1, success: true, weight: x.weight * a });
              step(next, { ...x, d: x.d + 1, weight: x.weight * (b - a) });
            }
          }
          current = next;
        }
        const boundary = new Map<string, State>();
        for (const x of current.values())
          step(boundary, { ...x, alive: x.alive && x.success, success: false });
        current = boundary;
      }
      const boundary = new Map<string, State>();
      for (const x of current.values())
        step(boundary, { ...x, s: x.s + (x.alive ? 1 : 0), alive: true, success: false });
      current = boundary;
    }
    const rows = [...current.values()].sort((x, y) => x.d - y.d || x.s - y.s);
    const other = rows.map((x) => ({
      issuedAttempts: x.d,
      survivors: x.s,
      weight: String(x.weight),
    }));
    if (
      JSON.stringify(other) !== JSON.stringify(c.jointRows) ||
      rows.reduce((s, x) => s + x.weight, 0n) !== den ||
      String(rows.reduce((s, x) => s + BigInt(x.d) * x.weight, 0n)) !==
        c.expectedIssuedAttemptsNumerator ||
      String(rows.reduce((s, x) => s + BigInt(x.s) * x.weight, 0n)) !==
        c.expectedSurvivorsNumerator ||
      String(rows.reduce((s, x) => s + (x.s === 0 ? x.weight : 0n), 0n)) !== c.noSurvivorNumerator
    )
      return fail('joint debit and survivor mass or moment mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-link-retry-debit-survival-law' as const,
      certificate: {
        artifactDigest,
        verifiedRows: rows.length,
        independentLatentOpportunityReplay: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid replay');
  }
}
