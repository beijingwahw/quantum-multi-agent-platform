import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  AffineEncodingWalshObstructionRequest,
  certifyAffineEncodingWalshObstruction,
} from './affine-encoding-walsh-obstruction.js';
export type AffineEncodingWalshObstructionReport = ReturnType<
  typeof certifyAffineEncodingWalshObstruction
>;
/** Direct character summation rather than the fast butterfly transform. */
export function verifyAffineEncodingWalshObstruction(
  input: AffineEncodingWalshObstructionRequest,
  proof: AffineEncodingWalshObstructionReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(proof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const safe = (v: number, min: number, max: number) =>
      Number.isSafeInteger(v) && v >= min && v <= max;
    if (
      !safe(r.inputBits, 1, 12) ||
      !safe(r.maximumEncodingDegree, 0, r.inputBits) ||
      !safe(r.maxWork, 1, 10000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original Walsh domain or independent work limit invalid');
    const n = 2 ** r.inputBits,
      d = r.targets[0]?.length ?? 0;
    if (r.targets.length !== n || !safe(d, 1, 32) || r.targets.some((row) => row.length !== d))
      return mismatch('Original target table incomplete');
    const work = n * d * (2 * r.inputBits + 8),
      independentWork = 2 * n * n * d + 8 * n * d;
    if (
      p.requiredWork !== work ||
      !Object.is(
        p.scope,
        'uniform-complex-field-vector-MSE-under-declared-Walsh-degree-affine-encoding',
      )
    )
      return mismatch('Original deterministic work or scope differs');
    if (work > r.maxWork) {
      if (p.status !== 'work-budget-exhausted' || !Object.is(p.certificate, null))
        return mismatch('Original Walsh work refusal differs');
      return { status: 'verified-original-Walsh-work-withheld' as const, certificate: null };
    }
    if (independentWork > maxIndependentWork)
      return {
        status: 'independent-Walsh-work-withheld' as const,
        independentWork,
        certificate: null,
      };
    if (
      p.status !== 'certified-affine-encoding-Walsh-obstruction' ||
      Object.is(p.certificate, null)
    )
      return mismatch('Original Walsh proof withheld');
    const a = boundedComplexRational(r.maxRationalBits),
      target = r.targets.map((row) => row.map(a.pc));
    const weight = (m: number) => {
      let count = 0;
      for (let bit = 0; bit < r.inputBits; bit++) count += (m >> bit) & 1;
      return count;
    };
    const sign = (m: number, x: number) => (weight(m & x) % 2 === 0 ? 1n : -1n);
    const degrees = Array.from({ length: n }, (_, m) => weight(m));
    const coefficients = degrees.map((_, m) =>
      Array.from({ length: d }, (_, j) =>
        a.cscale(
          target.reduce((sum, row, x) => a.cadd(sum, a.cscale(row[j]!, sign(m, x))), a.zero),
          1n,
          BigInt(n),
        ),
      ),
    );
    const powers = Array.from({ length: r.inputBits + 1 }, (_, k) =>
      coefficients.reduce(
        (sum, row, m) => (degrees[m] === k ? a.add(sum, a.normV(row)) : sum),
        a.f(0n),
      ),
    );
    const tail = powers.slice(r.maximumEncodingDegree + 1).reduce(a.add, a.f(0n));
    const projection = target.map((_, x) =>
      Array.from({ length: d }, (_, j) =>
        coefficients.reduce(
          (sum, row, m) =>
            degrees[m]! <= r.maximumEncodingDegree
              ? a.cadd(sum, a.cscale(row[j]!, sign(m, x)))
              : sum,
          a.zero,
        ),
      ),
    );
    const errors = projection.map((row, x) =>
      a.normV(row.map((v, j) => a.cadd(v, a.cscale(target[x]![j]!, -1n)))),
    );
    const mean = a.scale(errors.reduce(a.add, a.f(0n)), 1n, BigInt(n)),
      max = errors.reduce((m, v) => (a.sub(v, m).n > 0n ? v : m), a.f(0n));
    if (a.sub(mean, tail).n !== 0n)
      return mismatch('Independent Parseval projection identity differs');
    const c = p.certificate,
      expected = [
        coefficients.map((row) => row.map(a.serialize)),
        powers.map(serializeSignedRational),
        serializeSignedRational(tail),
        serializeSignedRational(tail),
        projection.map((row) => row.map(a.serialize)),
        serializeSignedRational(max),
        tail.n === 0n,
        false,
        false,
      ];
    if (
      JSON.stringify([
        c.coefficients,
        c.powerByDegree,
        c.minimumUniformMeanSquaredError,
        c.minimumWorstCaseSquaredErrorLowerBound,
        c.degreeRestrictedProjection,
        c.projectionWorstCaseSquaredError,
        c.exactTargetInDegreeClass,
        c.physicalNetworkRealizabilityEstablished,
        c.quantumStateErrorBoundEstablished,
      ]) !== JSON.stringify(expected)
    )
      return mismatch('Original exact Walsh spectral projection or obstruction differs');
    return {
      status: 'verified-affine-encoding-Walsh-obstruction' as const,
      independentWork,
      certificate: {
        minimumUniformMeanSquaredError: serializeSignedRational(tail),
        minimumWorstCaseSquaredErrorLowerBound: serializeSignedRational(tail),
        exactTargetInDegreeClass: tail.n === 0n,
        quantumStateErrorBoundEstablished: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
