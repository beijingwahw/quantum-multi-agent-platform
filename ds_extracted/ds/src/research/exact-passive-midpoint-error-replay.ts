import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactPassiveMidpointLedger } from './exact-passive-midpoint-ledger-replay.js';
import type { ExactPassiveMidpointLedgerRequest } from './exact-passive-midpoint-ledger.js';
import type { certifyPassiveMidpointPiecewiseError } from './exact-passive-midpoint-error.js';
export type ExactPassiveMidpointPiecewiseErrorReport = ReturnType<
  typeof certifyPassiveMidpointPiecewiseError
>;
/** Independently verify the original exact passive ledger and recompute
 * the rational generator norm upper bound and clipped local cubic
 * midpoint error theorem on each declared constant generator. */
export function verifyPassiveMidpointPiecewiseError(
  r: ExactPassiveMidpointLedgerRequest,
  e: ExactPassiveMidpointPiecewiseErrorReport,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  try {
    const d = r.steps[0]?.transport.length ?? 0;
    if (
      d < 1 ||
      d > 16 ||
      r.steps.length < 1 ||
      r.steps.length > 64 ||
      r.steps.some((s) => s.transport.length !== d) ||
      !Number.isSafeInteger(r.maxWork) ||
      r.maxWork < 1 ||
      r.maxWork > 10000000
    )
      return mismatch('Invalid original piecewise midpoint error dimensions or work');
    const ledgerWork = r.steps.reduce(
      (s, x) => s + 15 * d * d * d + 6 * x.dissipationFactor.length * d * d + 12 * d * d,
      2 * d * d * d,
    );
    const required =
      ledgerWork + r.steps.reduce((s, x) => s + x.dissipationFactor.length * d * d + 6 * d * d, 0);
    const scope = 'exact-rational-upper-bound-piecewise-constant-dissipative-evolution';
    if (!Object.is(e.scope, scope))
      return mismatch('Original piecewise midpoint theorem scope differs');
    if (required > r.maxWork) {
      if (
        e.status !== 'work-budget-exhausted' ||
        !Object.is(e.certificate, null) ||
        e.requiredWork !== (ledgerWork > r.maxWork ? ledgerWork : required)
      )
        return mismatch('Original piecewise error work refusal differs');
      return { status: 'verified-piecewise-error-work-withheld' as const, certificate: null };
    }
    if (e.status !== 'certified' || Object.is(e.certificate, null) || e.requiredWork !== required)
      return mismatch('Original piecewise error proof or work withheld');
    const c = e.certificate,
      ledger = verifyExactPassiveMidpointLedger(r, {
        status: 'certified',
        scope: 'exact-piecewise-midpoint-loss-ledger-not-continuous-simulation-or-query-advantage',
        requiredWork: ledgerWork,
        certificate: c.finiteMidpoint,
      });
    if (!ledger.certificate)
      return mismatch('Independent original chronological midpoint proof withheld');
    const a = boundedComplexRational(r.maxRationalBits),
      abs = (v: SignedRational) => (v.n < 0n ? a.neg(v) : v),
      max = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n >= 0n ? x : y),
      min = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n <= 0n ? x : y);
    let total = a.f(0n);
    const perStep = r.steps.map((s) => {
      const H = s.transport.map((row) => row.map(a.pc)),
        C = s.dissipationFactor.map((row) => row.map(a.pc)),
        rowTotals = Array<SignedRational>(d).fill(a.f(0n)),
        columnTotals = Array<SignedRational>(d).fill(a.f(0n));
      for (let i = 0; i < d; i++)
        for (let j = 0; j < d; j++) {
          let z = { re: H[i]![j]!.im, im: a.neg(H[i]![j]!.re) };
          for (const row of C) z = a.cadd(z, a.cscale(a.cmul(a.conj(row[i]!), row[j]!), -1n));
          const entry = a.add(abs(z.re), abs(z.im));
          rowTotals[i] = a.add(rowTotals[i]!, entry);
          columnTotals[j] = a.add(columnTotals[j]!, entry);
        }
      const norm = [...rowTotals, ...columnTotals].reduce(max, a.f(0n)),
        x = a.scale(norm, BigInt(s.stepNumerator), BigInt(s.stepDenominator)),
        error = min(a.f(2n), a.scale(a.mul(x, a.mul(x, x)), 5n, 12n));
      total = a.add(total, error);
      return {
        generatorNormUpper: serializeSignedRational(norm),
        localErrorUpper: serializeSignedRational(error),
      };
    });
    if (
      JSON.stringify(c.perStep) !== JSON.stringify(perStep) ||
      JSON.stringify(c.cumulativeOperatorNormErrorUpper) !==
        JSON.stringify(serializeSignedRational(min(a.f(2n), total))) ||
      !Object.is(
        c.comparison,
        'chronological product of exact constant-generator exponentials on declared steps',
      )
    )
      return mismatch('Original exact norm upper bound, cubic error or theorem scope differs');
    return {
      status: 'verified-passive-midpoint-piecewise-error' as const,
      certificate: {
        cumulativeOperatorNormErrorUpper: c.cumulativeOperatorNormErrorUpper,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
