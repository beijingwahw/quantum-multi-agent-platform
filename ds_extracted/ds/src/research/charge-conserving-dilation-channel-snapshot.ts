import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface ChargeConservingDilationChannelSnapshotRequest {
  readonly systemCharges: readonly number[];
  readonly environmentCharges: readonly number[];
  readonly jointUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly environmentInitialState: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxIntegerBits: number;
}
/** Exact finite reduced-channel snapshot from a declared unitary and
 * trace-one PSD environment state. Verify charge conservation and the
 * induced matrix-unit covariance directly. The supplied unitary is not
 * assumed to be exp(-itH) for another declared Hamiltonian. */
export function certifyChargeConservingDilationChannelSnapshot(
  input: ChargeConservingDilationChannelSnapshotRequest,
) {
  const r = structuredClone(input),
    d = r.systemCharges.length,
    e = r.environmentCharges.length,
    N = d * e,
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'finite-charge-dilation-reduced-channel-snapshot' as const,
    valid = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1000000;
  if (
    d < 2 ||
    d > 4 ||
    e < 1 ||
    e > 4 ||
    r.systemCharges.some((x) => !valid(x)) ||
    r.environmentCharges.some((x) => !valid(x)) ||
    r.jointUnitary.length !== N ||
    r.jointUnitary.some((row) => row.length !== N) ||
    r.environmentInitialState.length !== e ||
    r.environmentInitialState.some((row) => row.length !== e)
  )
    throw new RangeError('Invalid bounded finite channel dilation');
  const nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d;
  try {
    const U = r.jointUnitary.map((row) => row.map(A.pc)),
      rho = r.environmentInitialState.map((row) => row.map(A.pc));
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const col = U.reduce((s, row) => A.cadd(s, A.cmul(A.conj(row[i]!), row[j]!)), A.zero);
        if (!eq(col, i === j ? A.one : A.zero))
          throw new RangeError('Joint dilation must be exactly unitary');
      }
    if (
      !eq(
        rho.reduce((s, row, i) => A.cadd(s, row[i]!), A.zero),
        A.one,
      ) ||
      rho.some((row, i) => row.some((x, j) => !eq(x, A.conj(rho[j]![i]!))))
    )
      throw new RangeError('Invalid environment density trace or Hermiticity');
    let M = rho.map((row) => [...row]);
    while (M.length) {
      if (M.some((row, i) => row[i]!.re.n < 0n))
        throw new RangeError('Environment density is not PSD');
      const k = M.findIndex((row, i) => row[i]!.re.n > 0n);
      if (k < 0) {
        if (M.some((row) => row.some(nz))) throw new RangeError('Environment density is not PSD');
        break;
      }
      const pivot = M[k]![k]!.re,
        rest = Array.from({ length: M.length }, (_, i) => i).filter((i) => i !== k);
      M = rest.map((i) =>
        rest.map((j) =>
          A.cadd(M[i]![j]!, A.cscale(A.cmul(M[i]![k]!, M[k]![j]!), -pivot.d, pivot.n)),
        ),
      );
    }
    const charges = r.systemCharges.flatMap((x) => r.environmentCharges.map((y) => x + y)),
      jointViolations = U.flatMap((row, i) =>
        row.flatMap((x, j) => (nz(x) && charges[i] !== charges[j] ? [[i, j]] : [])),
      ),
      environmentViolations = rho.flatMap((row, i) =>
        row.flatMap((x, j) =>
          nz(x) && r.environmentCharges[i] !== r.environmentCharges[j] ? [[i, j]] : [],
        ),
      );
    const images = Array.from({ length: d * d }, (_, input) => {
      const j = Math.floor(input / d),
        k = input % d;
      return Array.from({ length: d }, (_, a) =>
        Array.from({ length: d }, (_, b) => {
          let value = A.zero;
          for (let x = 0; x < e; x++)
            for (let f = 0; f < e; f++)
              for (let g = 0; g < e; g++)
                value = A.cadd(
                  value,
                  A.cmul(
                    A.cmul(U[a * e + x]![j * e + f]!, rho[f]![g]!),
                    A.conj(U[b * e + x]![k * e + g]!),
                  ),
                );
          return value;
        }),
      );
    });
    const violations = [];
    for (const [l, m] of images.entries()) {
      const j = Math.floor(l / d),
        k = l % d;
      if (
        !eq(
          m.reduce((s, row, a) => A.cadd(s, row[a]!), A.zero),
          j === k ? A.one : A.zero,
        ) ||
        m.some((row, a) => row.some((x, b) => !eq(x, A.conj(images[k * d + j]![b]![a]!))))
      )
        throw new Error('Reduced-channel trace/Hermiticity invariant');
      for (let a = 0; a < d; a++)
        for (let b = 0; b < d; b++)
          if (
            nz(m[a]![b]!) &&
            r.systemCharges[j]! - r.systemCharges[k]! !== r.systemCharges[a]! - r.systemCharges[b]!
          )
            violations.push({ input: [j, k], output: [a, b] });
    }
    const sufficient = jointViolations.length === 0 && environmentViolations.length === 0,
      channelCovariant = violations.length === 0;
    if (sufficient && !channelCovariant)
      throw new Error('Microscopic reduced covariance theorem invariant');
    return {
      status: 'certified-charge-dilation-channel-snapshot' as const,
      scope,
      certificate: {
        reducedChannelImages: images.map((m) => m.map((row) => row.map(A.serialize))),
        jointUnitaryChargeViolations: jointViolations,
        environmentChargeViolations: environmentViolations,
        reducedChannelChargeViolations: violations,
        microscopicSufficientConditionEstablished: sufficient,
        reducedChannelChargeCovariant: channelCovariant,
        snapshotCptpFromDeclaredDilation: true as const,
        linkedToSpecificHamiltonianEvolution: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-dilation-channel-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
