import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  verifyChargeConservingDilationChannelSnapshot,
  type ChargeConservingDilationChannelSnapshotReport,
} from './charge-conserving-dilation-channel-snapshot-replay.js';
import type { ChargeConservingDilationChannelSnapshotRequest } from './charge-conserving-dilation-channel-snapshot.js';
export interface ChargeDilationTimeLocalGeneratorRequest {
  readonly snapshot: ChargeConservingDilationChannelSnapshotRequest;
  readonly snapshotProof: ChargeConservingDilationChannelSnapshotReport;
  /** Declared instantaneous joint unitary derivative, environment fixed. */
  readonly jointUnitaryDerivative: ReadonlyArray<readonly GaussianRationalInput[]>;
}
/** Exact local generator L=dot(Lambda) Lambda^{-1} of a declared
 * differentiable unitary snapshot. First verify the unitary tangent
 * condition, derive the reduced derivative and invert the reduced
 * superoperator. Singular snapshots withhold rather than fake inverse. */
export function certifyChargeDilationTimeLocalGenerator(
  input: ChargeDilationTimeLocalGeneratorRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-charge-dilation-time-local-generator-snapshot' as const,
    m = r.snapshot,
    d = m.systemCharges.length,
    e = m.environmentCharges.length,
    N = d * e,
    A = boundedComplexRational(m.maxIntegerBits);
  if (
    r.jointUnitaryDerivative.length !== N ||
    r.jointUnitaryDerivative.some((row) => row.length !== N)
  )
    throw new RangeError('Invalid joint derivative shape');
  const v = verifyChargeConservingDilationChannelSnapshot(m, r.snapshotProof),
    c = r.snapshotProof.certificate;
  if (!v.certificate || !c)
    return {
      status: 'charge-dilation-local-generator-snapshot-withheld' as const,
      scope,
      certificate: null,
    };
  const nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    sub = (a: GaussianRational, b: GaussianRational) => A.cadd(a, A.cscale(b, -1n)),
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d,
    div = (a: GaussianRational, b: GaussianRational) => {
      const n = A.norm(b),
        v = A.cmul(a, A.conj(b)),
        inv = A.f(n.d, n.n);
      return { re: A.mul(v.re, inv), im: A.mul(v.im, inv) };
    };
  try {
    const U = m.jointUnitary.map((row) => row.map(A.pc)),
      W = r.jointUnitaryDerivative.map((row) => row.map(A.pc)),
      rho = m.environmentInitialState.map((row) => row.map(A.pc)),
      charges = m.systemCharges.flatMap((q) => m.environmentCharges.map((z) => q + z));
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const x = U.reduce(
          (s, row, k) =>
            A.cadd(
              s,
              A.cadd(A.cmul(A.conj(row[i]!), W[k]![j]!), A.cmul(A.conj(W[k]![i]!), row[j]!)),
            ),
          A.zero,
        );
        if (nz(x))
          return {
            status: 'charge-dilation-invalid-unitary-tangent' as const,
            scope,
            certificate: null,
          };
      }
    const Q = d * d,
      derivative = Array.from({ length: Q }, (_, l) => {
        const j = Math.floor(l / d),
          k = l % d;
        return Array.from({ length: d }, (_, a) =>
          Array.from({ length: d }, (_, b) => {
            let value = A.zero;
            for (let x = 0; x < e; x++)
              for (let f = 0; f < e; f++)
                for (let g = 0; g < e; g++) {
                  const left = a * e + x,
                    right = b * e + x,
                    jf = j * e + f,
                    kg = k * e + g,
                    term = A.cadd(
                      A.cmul(W[left]![jf]!, A.conj(U[right]![kg]!)),
                      A.cmul(U[left]![jf]!, A.conj(W[right]![kg]!)),
                    );
                  value = A.cadd(value, A.cmul(rho[f]![g]!, term));
                }
            return value;
          }),
        );
      });
    const channels = c.reducedChannelImages.map((row) => row.map((x) => x.map(A.pc))),
      Lambda = Array.from({ length: Q }, (_, i) =>
        Array.from({ length: Q }, (_, j) => channels[j]![Math.floor(i / d)]![i % d]!),
      ),
      dot = Array.from({ length: Q }, (_, i) =>
        Array.from({ length: Q }, (_, j) => derivative[j]![Math.floor(i / d)]![i % d]!),
      ),
      aug = Lambda.map((row, i) => [
        ...row,
        ...Array.from({ length: Q }, (_, j) => (i === j ? A.one : A.zero)),
      ]);
    for (let j = 0; j < Q; j++) {
      const pivot = aug.findIndex((row, i) => i >= j && nz(row[j]!));
      if (pivot < 0)
        return {
          status: 'charge-dilation-reduced-channel-singular-withheld' as const,
          scope,
          certificate: null,
        };
      [aug[j], aug[pivot]] = [aug[pivot]!, aug[j]!];
      const v = aug[j]![j]!;
      aug[j] = aug[j]!.map((a) => div(a, v));
      for (let i = 0; i < Q; i++)
        if (i !== j && nz(aug[i]![j]!)) {
          const factor = aug[i]![j]!;
          aug[i] = aug[i]!.map((x, k) => sub(x, A.cmul(factor, aug[j]![k]!)));
        }
    }
    const inverse = aug.map((row) => row.slice(Q)),
      mul = (a: GaussianRational[][], b: GaussianRational[][]) =>
        a.map((row) =>
          Array.from({ length: Q }, (_, j) =>
            row.reduce((s, x, k) => A.cadd(s, A.cmul(x, b[k]![j]!)), A.zero),
          ),
        ),
      L = mul(dot, inverse),
      reconstructed = mul(L, Lambda);
    if (reconstructed.some((row, i) => row.some((x, j) => !eq(x, dot[i]![j]!))))
      throw new Error('Exact local generator inverse invariant');
    const images = Array.from({ length: Q }, (_, j) =>
        Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) => L[a * d + b]![j]!)),
      ),
      derivativeChargeViolations = W.flatMap((row, i) =>
        row.flatMap((x, j) => (nz(x) && charges[i] !== charges[j] ? [[i, j]] : [])),
      );
    return {
      status: 'certified-charge-dilation-time-local-generator' as const,
      scope,
      certificate: {
        generatorImages: images.map((x) => x.map((row) => row.map(A.serialize))),
        reducedDerivativeImages: derivative.map((x) => x.map((row) => row.map(A.serialize))),
        inverseReducedSuperoperator: inverse.map((row) => row.map(A.serialize)),
        jointUnitaryTangentEstablished: true as const,
        jointDerivativeChargeViolations: derivativeChargeViolations,
        independentSnapshotReplay: v,
        fullPhysicalEvolutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-dilation-local-generator-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
