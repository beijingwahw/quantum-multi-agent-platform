import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface ChargeCovariantCanonicalKossakowskiRequest {
  readonly dimension: number;
  /** Integer charge eigenvalues for the declared diagonal U(1) action. */
  readonly charges: readonly number[];
  /** Images of E_jk in row-major input order, as exact complex matrices. */
  readonly generatorImages: ReadonlyArray<ReadonlyArray<readonly GaussianRationalInput[]>>;
  readonly maxIntegerBits: number;
}
/** Recover canonical traceless Hamiltonian and projected-Choi
 * Kossakowski coefficients in a traceless matrix-unit/diagonal contrast
 * basis using its explicit dual. Charge-gap covariance is checked
 * exactly. Signed coefficients need not imply a physical full evolution. */
export function certifyChargeCovariantCanonicalKossakowski(
  input: ChargeCovariantCanonicalKossakowskiRequest,
) {
  const r = structuredClone(input),
    d = r.dimension,
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'finite-U1-charge-canonical-generator-Kossakowski' as const;
  if (
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d > 4 ||
    r.charges.length !== d ||
    r.charges.some((x) => !Number.isSafeInteger(x) || Math.abs(x) > 1000000) ||
    r.generatorImages.length !== d * d ||
    r.generatorImages.some((m) => m.length !== d || m.some((row) => row.length !== d))
  )
    throw new RangeError('Invalid finite charge-covariant generator');
  const nonzero = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    zero = () => Array.from({ length: d }, () => Array.from({ length: d }, () => A.zero));
  try {
    const L = r.generatorImages.map((m) => m.map((row) => row.map(A.pc))),
      gaps = r.charges;
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++) {
        const m = L[j * d + k]!,
          adj = L[k * d + j]!;
        if (
          nonzero(m.reduce((s, row, a) => A.cadd(s, row[a]!), A.zero)) ||
          m.some((row, a) => row.some((x, b) => !eq(x, A.conj(adj[b]![a]!))))
        )
          throw new RangeError('Generator must annihilate trace and preserve Hermiticity');
      }
    const basis: Array<{
      id: string;
      gap: number;
      F: GaussianRational[][];
      dual: GaussianRational[][];
    }> = [];
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++)
        if (i !== j) {
          const F = zero();
          F[i]![j] = A.one;
          basis.push({ id: 'E' + i + ':' + j, gap: gaps[i]! - gaps[j]!, F, dual: F });
        }
    for (let i = 0; i < d - 1; i++) {
      const F = zero(),
        dual = zero();
      F[i]![i] = A.one;
      F[d - 1]![d - 1] = A.cscale(A.one, -1n);
      for (let k = 0; k < d; k++)
        dual[k]![k] = { re: A.f(BigInt(k === i ? d - 1 : -1), BigInt(d)), im: A.f(0n) };
      basis.push({ id: 'D' + i, gap: 0, F, dual });
    }
    const H = zero();
    for (let a = 0; a < d; a++)
      for (let b = 0; b < d; b++) {
        let value = A.zero;
        for (let k = 0; k < d; k++)
          value = A.cadd(value, sub(L[k * d + a]![k]![b]!, L[b * d + k]![a]![k]!));
        H[a]![b] = A.cmul(value, { re: A.f(0n), im: A.f(-1n, BigInt(2 * d)) });
      }
    if (
      H.some((row, i) => row.some((x, j) => !eq(x, A.conj(H[j]![i]!)))) ||
      nonzero(H.reduce((s, row, i) => A.cadd(s, row[i]!), A.zero))
    )
      throw new Error('Canonical Hamiltonian invariant');
    const sparseDual = basis.map((x) =>
        x.dual.flatMap((row, i) =>
          row.flatMap((value, j) => (nonzero(value) ? [{ i, j, value }] : [])),
        ),
      ),
      C = sparseDual.map((left) =>
        sparseDual.map((right) => {
          let value = A.zero;
          for (const a of left)
            for (const b of right)
              value = A.cadd(
                value,
                A.cmul(A.cmul(A.conj(a.value), L[a.j * d + b.j]![a.i]![b.i]!), b.value),
              );
          return value;
        }),
      );
    if (C.some((row, i) => row.some((x, j) => !eq(x, A.conj(C[j]![i]!)))))
      throw new Error('Projected Choi Hermiticity invariant');
    const hViolations = H.flatMap((row, i) =>
        row.flatMap((x, j) => (nonzero(x) && gaps[i] !== gaps[j] ? [[i, j]] : [])),
      ),
      coefficientViolations = C.flatMap((row, i) =>
        row.flatMap((x, j) => (nonzero(x) && basis[i]!.gap !== basis[j]!.gap ? [[i, j]] : [])),
      ),
      covarianceViolations = [];
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++)
        for (let i = 0; i < d; i++)
          for (let a = 0; a < d; a++)
            if (nonzero(L[j * d + k]![i]![a]!) && gaps[j]! - gaps[k]! !== gaps[i]! - gaps[a]!)
              covarianceViolations.push({ input: [j, k], output: [i, a] });
    // PSD is checked by a Schur complement in this nonorthogonal basis;
    // Sylvester inertia is invariant under its invertible basis change.
    let M = C.map((row) => [...row]),
      psd = true,
      positivePivots = 0;
    while (M.length) {
      const q = M.length;
      if (M.some((row, i) => row[i]!.re.n < 0n)) {
        psd = false;
        break;
      }
      const pivot = M.findIndex((row, i) => row[i]!.re.n > 0n);
      if (pivot < 0) {
        if (M.some((row) => row.some(nonzero))) psd = false;
        break;
      }
      positivePivots++;
      const a = M[pivot]![pivot]!.re,
        keep = Array.from({ length: q }, (_, i) => i).filter((i) => i !== pivot);
      M = keep.map((i) =>
        keep.map((j) => sub(M[i]![j]!, A.cscale(A.cmul(M[i]![pivot]!, M[pivot]![j]!), a.d, a.n))),
      );
    }
    const covariant = covarianceViolations.length === 0;
    if (covariant !== (hViolations.length === 0 && coefficientViolations.length === 0))
      throw new Error('U(1) canonical separate covariance invariant');
    return {
      status: 'certified-charge-covariant-canonical-Kossakowski' as const,
      scope,
      certificate: {
        canonicalHamiltonian: H.map((row) => row.map(A.serialize)),
        tracelessBasis: basis.map((x) => ({
          id: x.id,
          gap: x.gap,
          operator: x.F.map((row) => row.map(A.serialize)),
          dual: x.dual.map((row) => row.map(A.serialize)),
        })),
        kossakowskiCoefficients: C.map((row) => row.map(A.serialize)),
        chargeCovarianceEstablished: covariant,
        hamiltonianChargeViolations: hViolations,
        coefficientGapViolations: coefficientViolations,
        fullGeneratorChargeViolations: covarianceViolations,
        kossakowskiPositiveSemidefinite: psd,
        positivePivotCountBeforeStop: positivePivots,
        fullPhysicalEvolutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-canonical-Kossakowski-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
