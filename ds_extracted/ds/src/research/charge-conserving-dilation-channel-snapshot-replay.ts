import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  ChargeConservingDilationChannelSnapshotRequest,
  certifyChargeConservingDilationChannelSnapshot,
} from './charge-conserving-dilation-channel-snapshot.js';
export type ChargeConservingDilationChannelSnapshotReport = ReturnType<
  typeof certifyChargeConservingDilationChannelSnapshot
>;
/** Independently reconstruct the reduced channel via environment-indexed
 * system blocks of the joint unitary and the exact environment
 * coefficient matrix. Verify unitarity, all density principal minors,
 * matrix-unit images and charge covariance. */
export function verifyChargeConservingDilationChannelSnapshot(
  input: ChargeConservingDilationChannelSnapshotRequest,
  claimed: ChargeConservingDilationChannelSnapshotReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.systemCharges.length,
    e = r.environmentCharges.length,
    N = d * e,
    A = boundedComplexRational(r.maxIntegerBits),
    valid = (x: number) => Number.isSafeInteger(x) && Math.abs(x) <= 1000000,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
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
    throw new RangeError('Invalid bounded dilation replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d;
  try {
    const U = r.jointUnitary.map((row) => row.map(A.pc)),
      rho = r.environmentInitialState.map((row) => row.map(A.pc));
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = U[i]!.reduce((s, v, k) => A.cadd(s, A.cmul(v, A.conj(U[j]![k]!))), A.zero);
        if (!eq(x, i === j ? A.one : A.zero)) return mismatch('joint row unitarity differs');
      }
    if (
      !eq(
        rho.reduce((s, row, i) => A.cadd(s, row[i]!), A.zero),
        A.one,
      ) ||
      rho.some((row, i) => row.some((x, j) => !eq(x, A.conj(rho[j]![i]!))))
    )
      return mismatch('environment state trace/Hermiticity differs');
    function determinant(M: GaussianRational[][]): GaussianRational {
      if (M.length === 0) return A.one;
      return M[0]!.reduce(
        (s, x, i) =>
          A.cadd(
            s,
            A.cscale(
              A.cmul(x, determinant(M.slice(1).map((row) => row.filter((_, j) => j !== i)))),
              i % 2 === 0 ? 1n : -1n,
            ),
          ),
        A.zero,
      );
    }
    for (let mask = 1; mask < 2 ** e; mask++) {
      const set = Array.from({ length: e }, (_, i) => i).filter((i) => Boolean(mask & (1 << i))),
        x = determinant(set.map((i) => set.map((j) => rho[i]![j]!)));
      if (x.im.n !== 0n || x.re.n < 0n)
        return mismatch('environment state principal minor differs');
    }
    const blocks = Array.from({ length: e }, (_, x) =>
        Array.from({ length: e }, (_, f) =>
          Array.from({ length: d }, (_, a) =>
            Array.from({ length: d }, (_, j) => U[a * e + x]![j * e + f]!),
          ),
        ),
      ),
      images = Array.from({ length: d * d }, () =>
        Array.from({ length: d }, () => Array.from({ length: d }, () => A.zero)),
      );
    for (let x = 0; x < e; x++)
      for (let f = 0; f < e; f++)
        for (let g = 0; g < e; g++) {
          const scalar = rho[f]![g]!;
          if (!nz(scalar)) continue;
          const left = blocks[x]![f]!,
            right = blocks[x]![g]!;
          for (let j = 0; j < d; j++)
            for (let k = 0; k < d; k++)
              for (let a = 0; a < d; a++)
                for (let b = 0; b < d; b++)
                  images[j * d + k]![a]![b] = A.cadd(
                    images[j * d + k]![a]![b]!,
                    A.cmul(scalar, A.cmul(left[a]![j]!, A.conj(right[b]![k]!))),
                  );
        }
    const total = Array.from(
        { length: N },
        (_, i) => r.systemCharges[Math.floor(i / e)]! + r.environmentCharges[i % e]!,
      ),
      joint = [],
      env = [],
      violations = [];
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++)
        if (nz(A.cscale(U[i]![j]!, BigInt(total[i]! - total[j]!)))) joint.push([i, j]);
    for (let i = 0; i < e; i++)
      for (let j = 0; j < e; j++)
        if (nz(A.cscale(rho[i]![j]!, BigInt(r.environmentCharges[i]! - r.environmentCharges[j]!))))
          env.push([i, j]);
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++)
        for (let a = 0; a < d; a++)
          for (let b = 0; b < d; b++)
            if (
              nz(
                A.cscale(
                  images[j * d + k]![a]![b]!,
                  BigInt(
                    r.systemCharges[a]! -
                      r.systemCharges[b]! -
                      r.systemCharges[j]! +
                      r.systemCharges[k]!,
                  ),
                ),
              )
            )
              violations.push({ input: [j, k], output: [a, b] });
    const sufficient = joint.length === 0 && env.length === 0,
      covariant = violations.length === 0;
    if (sufficient && !covariant) return mismatch('microscopic covariance implication fails');
    if (
      !Object.is(p.status, 'certified-charge-dilation-channel-snapshot') ||
      !Object.is(p.scope, 'finite-charge-dilation-reduced-channel-snapshot') ||
      JSON.stringify([
        c.reducedChannelImages,
        c.jointUnitaryChargeViolations,
        c.environmentChargeViolations,
        c.reducedChannelChargeViolations,
        c.microscopicSufficientConditionEstablished,
        c.reducedChannelChargeCovariant,
        c.snapshotCptpFromDeclaredDilation,
        c.linkedToSpecificHamiltonianEvolution,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          images.map((m) => m.map((row) => row.map(A.serialize))),
          joint,
          env,
          violations,
          sufficient,
          covariant,
          true,
          false,
          false,
        ])
    )
      return mismatch('reduced channel matrix-unit images or covariance differs');
    return {
      status: 'verified-charge-dilation-channel-snapshot' as const,
      certificate: {
        reducedChannelChargeCovariant: covariant,
        snapshotCptpFromDeclaredDilation: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-dilation-channel-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
