import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  ChargeConservingDilationCovarianceRequest,
  certifyChargeConservingDilationCovariance,
} from './charge-conserving-dilation-covariance.js';
export type ChargeConservingDilationCovarianceReport = ReturnType<
  typeof certifyChargeConservingDilationCovariance
>;
/** Independently prove environment positivity by every principal minor
 * and evaluate the explicit additive-charge commutator entries. Verify
 * only the sufficient microscopic covariance condition. */
export function verifyChargeConservingDilationCovariance(
  input: ChargeConservingDilationCovarianceRequest,
  claimed: ChargeConservingDilationCovarianceReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    ns = r.systemCharges.length,
    ne = r.environmentCharges.length,
    N = ns * ne,
    A = boundedComplexRational(r.maxIntegerBits),
    valid = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1000000,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    ns < 2 ||
    ns > 4 ||
    ne < 1 ||
    ne > 4 ||
    r.systemCharges.some((x) => !valid(x)) ||
    r.environmentCharges.some((x) => !valid(x)) ||
    r.jointHamiltonian.length !== N ||
    r.jointHamiltonian.some((row) => row.length !== N) ||
    r.environmentInitialState.length !== ne ||
    r.environmentInitialState.some((row) => row.length !== ne)
  )
    throw new RangeError('Invalid microscopic charge replay dimensions');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n;
  try {
    const H = r.jointHamiltonian.map((row) => row.map(A.pc)),
      rho = r.environmentInitialState.map((row) => row.map(A.pc));
    if (
      H.some((row, i) => row.some((x, j) => !eq(x, A.conj(H[j]![i]!)))) ||
      rho.some((row, i) => row.some((x, j) => !eq(x, A.conj(rho[j]![i]!)))) ||
      !eq(
        rho.reduce((s, row, i) => A.cadd(s, row[i]!), A.zero),
        A.one,
      )
    )
      return mismatch('joint H or environment density invariant differs');
    function determinant(m: GaussianRational[][]): GaussianRational {
      if (m.length === 0) return A.one;
      return m[0]!.reduce(
        (s, x, i) =>
          A.cadd(
            s,
            A.cscale(
              A.cmul(x, determinant(m.slice(1).map((row) => row.filter((_, j) => j !== i)))),
              i % 2 === 0 ? 1n : -1n,
            ),
          ),
        A.zero,
      );
    }
    for (let mask = 1; mask < 2 ** ne; mask++) {
      const indices = Array.from({ length: ne }, (_, i) => i).filter((i) =>
          Boolean(mask & (1 << i)),
        ),
        v = determinant(indices.map((i) => indices.map((j) => rho[i]![j]!)));
      if (v.im.n !== 0n || v.re.n < 0n)
        return mismatch('environment density principal minor negative or nonreal');
    }
    const total = Array.from(
        { length: N },
        (_, i) => r.systemCharges[Math.floor(i / ne)]! + r.environmentCharges[i % ne]!,
      ),
      joint = [],
      environment = [];
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++)
        if (nz(A.cscale(H[i]![j]!, BigInt(total[i]! - total[j]!)))) joint.push([i, j]);
    for (let i = 0; i < ne; i++)
      for (let j = 0; j < ne; j++)
        if (nz(A.cscale(rho[i]![j]!, BigInt(r.environmentCharges[i]! - r.environmentCharges[j]!))))
          environment.push([i, j]);
    const conserved = joint.length === 0,
      invariant = environment.length === 0,
      sufficient = conserved && invariant;
    if (
      !Object.is(p.status, 'certified-microscopic-additive-charge-covariance-condition') ||
      !Object.is(p.scope, 'finite-microscopic-additive-charge-covariance-sufficient-condition') ||
      JSON.stringify([
        c.jointTotalChargeEigenvalues,
        c.environmentStatePositiveSemidefinite,
        c.jointChargeConserved,
        c.environmentChargeInvariant,
        c.jointChargeViolations,
        c.environmentChargeViolations,
        c.reducedCovarianceSufficientConditionEstablished,
        c.initialProductStateRequired,
        c.converseInfeasibilityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          total,
          true,
          conserved,
          invariant,
          joint,
          environment,
          sufficient,
          true,
          false,
          false,
        ])
    )
      return mismatch('microscopic charge covariance evidence differs');
    return {
      status: 'verified-microscopic-additive-charge-covariance-condition' as const,
      certificate: {
        reducedCovarianceSufficientConditionEstablished: sufficient,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'microscopic-charge-dilation-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
