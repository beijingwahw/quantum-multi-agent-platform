import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyExactPassiveMidpointLedger,
  type ExactPassiveMidpointLedgerRequest,
} from './exact-passive-midpoint-ledger.js';

/** A rational operator-norm upper bound against exact piecewise-constant
 * semigroup evolution, with the exact finite midpoint ledger as prerequisite.
 * No claim for interpolated/time-varying coefficients within a step. */
export function certifyPassiveMidpointPiecewiseError(r: ExactPassiveMidpointLedgerRequest) {
  const ledger = certifyExactPassiveMidpointLedger(r);
  const scope = 'exact-rational-upper-bound-piecewise-constant-dissipative-evolution' as const;
  if (ledger.certificate === null)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      requiredWork: ledger.requiredWork,
      certificate: null,
    };
  const d = r.steps[0]!.transport.length;
  const requiredWork =
    ledger.requiredWork +
    r.steps.reduce((sum, s) => sum + s.dissipationFactor.length * d * d + 6 * d * d, 0);
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits);
  const absolute = (v: SignedRational) => (v.n < 0n ? a.neg(v) : v);
  const max = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n < 0n ? y : x);
  const min = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n < 0n ? x : y);
  const absEntry = (v: ReturnType<typeof a.pc>) => a.add(absolute(v.re), absolute(v.im));
  let sum = a.f(0n);
  const perStep = r.steps.map((step) => {
    const H = step.transport.map((row) => row.map(a.pc)),
      C = step.dissipationFactor.map((row) => row.map(a.pc));
    const G = H.map((row, i) =>
      row.map((h, j) => {
        const loss = C.reduce((s, v) => a.cadd(s, a.cmul(a.conj(v[i]!), v[j]!)), a.zero);
        return a.cadd({ re: h.im, im: a.neg(h.re) }, a.cscale(loss, -1n));
      }),
    );
    const rows = G.map((row) => row.reduce((s, v) => a.add(s, absEntry(v)), a.f(0n)));
    const cols = Array.from({ length: d }, (_, j) =>
      G.reduce((s, row) => a.add(s, absEntry(row[j]!)), a.f(0n)),
    );
    const b = [...rows, ...cols].reduce(max, a.f(0n));
    const h = a.f(BigInt(step.stepNumerator), BigInt(step.stepDenominator));
    const x = a.mul(h, b);
    // Taylor remainder of exp ≤ (h||G||)^3/6 by contraction.
    // Cayley remainder ≤ (h||G||)^3/4 by resolvent contraction.
    const error = min(a.f(2n), a.scale(a.mul(a.mul(x, x), x), 5n, 12n));
    sum = a.add(sum, error);
    return {
      generatorNormUpper: serializeSignedRational(b),
      localErrorUpper: serializeSignedRational(error),
    };
  });
  return {
    status: 'certified' as const,
    scope,
    requiredWork,
    certificate: {
      finiteMidpoint: ledger.certificate,
      perStep,
      cumulativeOperatorNormErrorUpper: serializeSignedRational(min(a.f(2n), sum)),
      comparison:
        'chronological product of exact constant-generator exponentials on declared steps' as const,
    },
  };
}
