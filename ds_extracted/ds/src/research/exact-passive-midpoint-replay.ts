import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import type {
  ExactPassiveMidpointRequest,
  certifyExactPassiveMidpoint,
} from './exact-passive-midpoint.js';
export type ExactPassiveMidpointReport = ReturnType<typeof certifyExactPassiveMidpoint>;
/** Verify the original all-input midpoint map by exact component residuals,
 * not by repeating the producer's inverse elimination. Passivity gives
 * nonsingularity; the square left residual certifies the original map. */
export function verifyExactPassiveMidpoint(
  r: ExactPassiveMidpointRequest,
  e: ExactPassiveMidpointReport,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  try {
    const d = r.transport.length,
      k = r.dissipationFactor.length,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
    if (
      d < 1 ||
      d > 16 ||
      k > 32 ||
      r.transport.some((row) => row.length !== d) ||
      r.dissipationFactor.some((row) => row.length !== d) ||
      !safe(r.stepNumerator, 1, 1000000) ||
      !safe(r.stepDenominator, 1, 1000000) ||
      !safe(r.maxWork, 1, 10000000)
    )
      return mismatch('Invalid original exact midpoint shape or work');
    const work = 12 * d * d * d + 4 * k * d * d + 8 * d * d;
    if (
      e.requiredWork !== work ||
      !Object.is(
        e.scope,
        'exact-finite-midpoint-passivity-not-continuous-time-error-or-query-complexity',
      )
    )
      return mismatch('Original midpoint scope or deterministic work differs');
    if (work > r.maxWork) {
      if (e.status !== 'work-budget-exhausted' || !Object.is(e.certificate, null))
        return mismatch('Original exact midpoint work refusal differs');
      return { status: 'verified-midpoint-work-withheld' as const, certificate: null };
    }
    if (e.status !== 'certified' || Object.is(e.certificate, null))
      return mismatch('Original midpoint certificate withheld');
    const c = e.certificate,
      a = boundedComplexRational(r.maxRationalBits),
      parse = (m: ReadonlyArray<readonly GaussianRationalInput[]>, rows: number) => {
        if (m.length !== rows || m.some((row) => row.length !== d))
          throw new Error('Original midpoint evidence dimensions differ');
        return m.map((row) => row.map(a.pc));
      },
      H = parse(r.transport, d),
      C = parse(r.dissipationFactor, k),
      P = parse(c.propagator, d),
      M = parse(c.midpointMap, d),
      L = parse(c.lossMap, k),
      W = parse(c.lossGram, d);
    const eq = (x: GaussianRational, y: GaussianRational) =>
      a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
    const sum = (n: number, f: (i: number) => GaussianRational) => {
      let s = a.zero;
      for (let i = 0; i < n; i++) s = a.cadd(s, f(i));
      return s;
    };
    const step = a.f(BigInt(r.stepNumerator), BigInt(r.stepDenominator)),
      weight = a.f(2n * step.n, step.d);
    // Build original passive generator from H and C and check Hermiticity.
    const G = H.map((row, i) =>
      row.map((x, j) => {
        if (!eq(x, a.conj(H[j]![i]!))) throw new Error('Original transport not Hermitian');
        return a.cadd(
          { re: x.im, im: a.neg(x.re) },
          a.cscale(
            sum(k, (z) => a.cmul(a.conj(C[z]![i]!), C[z]![j]!)),
            -1n,
          ),
        );
      }),
    );
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) {
        const id = i === j ? a.one : a.zero;
        // M - h G M/2 = I and P = 2 M - I. Check also
        // the direct Cayley residual without any inverse algorithm.
        const gm = sum(d, (z) => a.cmul(G[i]![z]!, M[z]![j]!)),
          gp = sum(d, (z) => a.cmul(G[i]![z]!, P[z]![j]!));
        if (
          !eq(a.cadd(M[i]![j]!, a.cscale(gm, -step.n, 2n * step.d)), id) ||
          !eq(a.cscale(M[i]![j]!, 2n), a.cadd(P[i]![j]!, id)) ||
          !eq(
            a.cadd(P[i]![j]!, a.cscale(gp, -step.n, 2n * step.d)),
            a.cadd(id, a.cscale(G[i]![j]!, step.n, 2n * step.d)),
          )
        )
          throw new Error('Original exact Cayley residual differs');
        const gram = a.cscale(
          sum(k, (z) => a.cmul(a.conj(L[z]![i]!), L[z]![j]!)),
          weight.n,
          weight.d,
        );
        const conserved = a.cadd(
          W[i]![j]!,
          sum(d, (z) => a.cmul(a.conj(P[z]![i]!), P[z]![j]!)),
        );
        if (!eq(W[i]![j]!, gram) || !eq(conserved, id))
          throw new Error('Original midpoint loss Gram/passivity identity differs');
      }
    for (let i = 0; i < k; i++)
      for (let j = 0; j < d; j++)
        if (
          !eq(
            L[i]![j]!,
            sum(d, (z) => a.cmul(C[i]![z]!, M[z]![j]!)),
          )
        )
          throw new Error('Original midpoint loss map differs');
    if (
      JSON.stringify(c.lossWeight) !== JSON.stringify(serializeSignedRational(weight)) ||
      !Object.is(c.allInputPassivityVerified, true)
    )
      return mismatch('Original loss weight or passivity scope differs');
    return {
      status: 'verified-exact-passive-midpoint' as const,
      certificate: { allInputPassivityVerified: true as const, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
