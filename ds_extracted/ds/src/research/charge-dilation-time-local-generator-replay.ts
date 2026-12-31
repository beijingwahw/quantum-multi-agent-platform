import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import { verifyChargeConservingDilationChannelSnapshot } from './charge-conserving-dilation-channel-snapshot-replay.js';
import type {
  ChargeDilationTimeLocalGeneratorRequest,
  certifyChargeDilationTimeLocalGenerator,
} from './charge-dilation-time-local-generator.js';
export type ChargeDilationTimeLocalGeneratorReport = ReturnType<
  typeof certifyChargeDilationTimeLocalGenerator
>;
/** Independently reconstruct the reduced derivative from environment
 * blocks, verify the right unitary tangent relation, both inverse
 * identities, and L Lambda = dot Lambda. No inverse producer invoked. */
export function verifyChargeDilationTimeLocalGenerator(
  input: ChargeDilationTimeLocalGeneratorRequest,
  claimed: ChargeDilationTimeLocalGeneratorReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.snapshot,
    d = m.systemCharges.length,
    e = m.environmentCharges.length,
    N = d * e,
    Q = d * d,
    A = boundedComplexRational(m.maxIntegerBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    r.jointUnitaryDerivative.length !== N ||
    r.jointUnitaryDerivative.some((row) => row.length !== N)
  )
    throw new RangeError('Invalid joint derivative shape');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    source = r.snapshotProof.certificate,
    v = verifyChargeConservingDilationChannelSnapshot(m, r.snapshotProof);
  if (!v.certificate || !source) return mismatch('snapshot proof withheld');
  const nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d;
  try {
    const U = m.jointUnitary.map((row) => row.map(A.pc)),
      W = r.jointUnitaryDerivative.map((row) => row.map(A.pc)),
      rho = m.environmentInitialState.map((row) => row.map(A.pc));
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = U[i]!.reduce(
          (s, u, k) =>
            A.cadd(s, A.cadd(A.cmul(W[i]![k]!, A.conj(U[j]![k]!)), A.cmul(u, A.conj(W[j]![k]!)))),
          A.zero,
        );
        if (nz(x)) return mismatch('joint right tangent relation differs');
      }
    const dot = Array.from({ length: Q }, () => Array.from({ length: Q }, () => A.zero));
    for (let x = 0; x < e; x++)
      for (let f = 0; f < e; f++)
        for (let g = 0; g < e; g++) {
          const coeff = rho[f]![g]!;
          for (let j = 0; j < d; j++)
            for (let k = 0; k < d; k++)
              for (let a = 0; a < d; a++)
                for (let b = 0; b < d; b++) {
                  const left = a * e + x,
                    right = b * e + x,
                    jf = j * e + f,
                    kg = k * e + g;
                  const first = A.cmul(A.cmul(W[left]![jf]!, coeff), A.conj(U[right]![kg]!)),
                    second = A.cmul(A.cmul(U[left]![jf]!, coeff), A.conj(W[right]![kg]!));
                  dot[a * d + b]![j * d + k] = A.cadd(
                    dot[a * d + b]![j * d + k]!,
                    A.cadd(first, second),
                  );
                }
        }
    const parseImages = (images: typeof c.generatorImages) => {
        if (
          images.length !== Q ||
          images.some((M) => M.length !== d || M.some((row) => row.length !== d))
        )
          throw new RangeError('Invalid finite generator image shape');
        return Array.from({ length: Q }, (_, i) =>
          images.map((M) => A.pc(M[Math.floor(i / d)]![i % d]!)),
        );
      },
      Lambda = parseImages(source.reducedChannelImages),
      L = parseImages(c.generatorImages),
      claimedDerivative = parseImages(c.reducedDerivativeImages);
    if (
      c.inverseReducedSuperoperator.length !== Q ||
      c.inverseReducedSuperoperator.some((row) => row.length !== Q)
    )
      return mismatch('inverse dimensions differ');
    const inv = c.inverseReducedSuperoperator.map((row) => row.map(A.pc)),
      mul = (a: GaussianRational[][], b: GaussianRational[][]) =>
        a.map((row) =>
          Array.from({ length: Q }, (_, j) =>
            row.reduce((s, x, k) => A.cadd(s, A.cmul(x, b[k]![j]!)), A.zero),
          ),
        ),
      identity = (M: GaussianRational[][]) =>
        M.every((row, i) => row.every((x, j) => eq(x, i === j ? A.one : A.zero))),
      matEq = (a: GaussianRational[][], b: GaussianRational[][]) =>
        a.every((row, i) => row.every((x, j) => eq(x, b[i]![j]!)));
    if (
      !identity(mul(Lambda, inv)) ||
      !identity(mul(inv, Lambda)) ||
      !matEq(dot, claimedDerivative) ||
      !matEq(mul(L, Lambda), dot)
    )
      return mismatch('exact derivative, inverse or generator multiplication differs');
    const charges = m.systemCharges.flatMap((q) => m.environmentCharges.map((z) => q + z)),
      violations = [];
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++)
        if (nz(A.cscale(W[i]![j]!, BigInt(charges[i]! - charges[j]!)))) violations.push([i, j]);
    if (
      !Object.is(p.status, 'certified-charge-dilation-time-local-generator') ||
      !Object.is(p.scope, 'finite-charge-dilation-time-local-generator-snapshot') ||
      JSON.stringify([
        c.jointUnitaryTangentEstablished,
        c.jointDerivativeChargeViolations,
        c.independentSnapshotReplay,
        c.fullPhysicalEvolutionEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([true, violations, v, false, false])
    )
      return mismatch('local-generator scope or tangent evidence differs');
    return {
      status: 'verified-charge-dilation-time-local-generator' as const,
      certificate: {
        generatorImages: c.generatorImages,
        jointDerivativeChargeViolations: violations,
        fullPhysicalEvolutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-dilation-local-generator-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
