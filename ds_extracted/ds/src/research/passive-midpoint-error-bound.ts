import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyPassiveMidpointLoss,
  type PassiveMidpointLossRequest,
} from './passive-midpoint-loss-ledger.js';

export interface PassiveMidpointErrorRequest {
  readonly trajectory: PassiveMidpointLossRequest;
  readonly tolerance: { readonly numerator: number; readonly denominator: number };
}

/** A piecewise-constant generator reference: no unknown continuous-time
 * variation is inferred from midpoint data. For dissipative X=-ΔM,
 * ||exp(X)-(I-X/2)^-1(I+X/2)||≤(1/6+1/4)||X||³. Both
 * endpoints are contractions, so a telescoped global bound needs no e^T. */
export function boundPassiveMidpointError(r: PassiveMidpointErrorRequest) {
  const { trajectory } = r;
  if (
    !Number.isSafeInteger(r.tolerance.numerator) ||
    r.tolerance.numerator < 0 ||
    !Number.isSafeInteger(r.tolerance.denominator) ||
    r.tolerance.denominator <= 0
  )
    throw new RangeError('Invalid passive midpoint error tolerance');
  const proof = certifyPassiveMidpointLoss(trajectory);
  if (proof.status !== 'exact-discrete-passivity')
    return { status: proof.status, proof, bound: null };
  const a = boundedComplexRational(trajectory.maxRationalBits),
    zero = a.f(0n),
    two = a.f(2n);
  const abs = (v: SignedRational) => a.f(v.n < 0n ? -v.n : v.n, v.d);
  const cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - x.d * y.n;
  const maximum = (xs: readonly SignedRational[]) =>
    xs.reduce((m, x) => (cmp(m, x) < 0n ? x : m), zero);
  const capped = (x: SignedRational) => (cmp(x, two) > 0n ? two : x);
  // Entrywise |Re|+|Im| dominates the modulus without irrational rounding.
  const magnitude = (x: ReturnType<typeof a.pc>) => a.add(abs(x.re), abs(x.im));
  const rowSum = (row: readonly SignedRational[]) => row.reduce((sum, x) => a.add(sum, x), zero);
  let total = zero;
  const steps = trajectory.steps.map((step) => {
    const h = step.hamiltonian.map((row) => row.map((v) => magnitude(a.pc(v))));
    const c = step.lossFactor.map((row) => row.map((v) => magnitude(a.pc(v))));
    const hBound = maximum(h.map(rowSum)),
      cRow = maximum(c.map(rowSum)),
      cColumn = maximum(trajectory.initial.map((_, i) => rowSum(c.map((row) => row[i]!))));
    // H is Hermitian; its 1 and infinity norms coincide. ||C||²≤||C||_1 ||C||_∞.
    const generatorBound = a.add(hBound, a.mul(cRow, cColumn)),
      scaled = a.scale(
        generatorBound,
        BigInt(step.duration.numerator),
        BigInt(step.duration.denominator),
      );
    const local = capped(a.scale(a.mul(a.mul(scaled, scaled), scaled), 5n, 12n));
    total = capped(a.add(total, local));
    return {
      generatorNormUpper: serializeSignedRational(generatorBound),
      localOperatorErrorUpper: serializeSignedRational(local),
      prefixOperatorErrorUpper: serializeSignedRational(total),
    };
  });
  const tolerance = a.f(BigInt(r.tolerance.numerator), BigInt(r.tolerance.denominator));
  return {
    status:
      cmp(total, tolerance) <= 0n
        ? ('certified-within-tolerance' as const)
        : ('bound-exceeds-tolerance' as const),
    proof,
    bound: { steps, operatorErrorUpper: serializeSignedRational(total) },
    scope: 'piecewise-constant-declared-generators-not-smooth-time-variation-or-hardware' as const,
  };
}
