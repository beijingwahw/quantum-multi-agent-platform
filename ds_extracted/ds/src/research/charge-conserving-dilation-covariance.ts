import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface ChargeConservingDilationCovarianceRequest {
  readonly systemCharges: readonly number[];
  readonly environmentCharges: readonly number[];
  /** Joint basis |systemIndex, environmentIndex>, environment fastest. */
  readonly jointHamiltonian: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly environmentInitialState: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxIntegerBits: number;
}
/** Exact microscopic sufficient condition for reduced U(1) covariance:
 * product initial system/environment, additive conserved charge for a
 * Hermitian joint Hamiltonian and a charge-invariant environment state.
 * The theorem is valid for the declared model, not measured hardware. */
export function certifyChargeConservingDilationCovariance(
  input: ChargeConservingDilationCovarianceRequest,
) {
  const r = structuredClone(input),
    ns = r.systemCharges.length,
    ne = r.environmentCharges.length,
    N = ns * ne,
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'finite-microscopic-additive-charge-covariance-sufficient-condition' as const,
    valid = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1000000;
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
    throw new RangeError('Invalid bounded microscopic charge dilation');
  const eq = (x: GaussianRational, y: GaussianRational) =>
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
      throw new RangeError(
        'Dilation requires Hermitian H and trace-one Hermitian environment state',
      );
    let R = rho.map((row) => [...row]),
      psd = true;
    while (R.length) {
      if (R.some((row, i) => row[i]!.re.n < 0n)) {
        psd = false;
        break;
      }
      const k = R.findIndex((row, i) => row[i]!.re.n > 0n);
      if (k < 0) {
        psd = !R.some((row) => row.some(nz));
        break;
      }
      const pivot = R[k]![k]!.re,
        remaining = Array.from({ length: R.length }, (_, i) => i).filter((i) => i !== k);
      R = remaining.map((i) =>
        remaining.map((j) =>
          A.cadd(R[i]![j]!, A.cscale(A.cmul(R[i]![k]!, R[k]![j]!), -pivot.d, pivot.n)),
        ),
      );
    }
    if (!psd) throw new RangeError('Initial environment state must be positive semidefinite');
    const totalCharges = r.systemCharges.flatMap((q) => r.environmentCharges.map((z) => q + z)),
      jointViolations = H.flatMap((row, i) =>
        row.flatMap((x, j) => (nz(x) && totalCharges[i] !== totalCharges[j] ? [[i, j]] : [])),
      ),
      environmentViolations = rho.flatMap((row, i) =>
        row.flatMap((x, j) =>
          nz(x) && r.environmentCharges[i] !== r.environmentCharges[j] ? [[i, j]] : [],
        ),
      );
    const conserved = jointViolations.length === 0,
      invariant = environmentViolations.length === 0;
    return {
      status: 'certified-microscopic-additive-charge-covariance-condition' as const,
      scope,
      certificate: {
        jointTotalChargeEigenvalues: totalCharges,
        environmentStatePositiveSemidefinite: true as const,
        jointChargeConserved: conserved,
        environmentChargeInvariant: invariant,
        jointChargeViolations: jointViolations,
        environmentChargeViolations: environmentViolations,
        reducedCovarianceSufficientConditionEstablished: conserved && invariant,
        initialProductStateRequired: true as const,
        converseInfeasibilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'microscopic-charge-dilation-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
