import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
import { projectCzzdSignedCayleyToSU8 } from './czzd-signed-cayley-projection.js';
export interface CzzdModularSignedCayleyProjectionRequest {
  readonly approximation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly fractionalGridBits: number;
  readonly maxRationalBits: number;
}
/** Proposition C.3 algebraic path: dyadic grid, centered prescribed residue
 * correction, signed Cayley projection, exact check of the retained paired
 * residues. The actual displacement to the provided matrix is computed;
 * unknown-target closeness and C.2 basis regularity are not inferred. */
export function projectCzzdModularSignedCayleyToSU8(
  input: CzzdModularSignedCayleyProjectionRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-prescribed-residue-rational-SU8-projection-with-measured-input-displacement' as const;
  if (
    r.approximation.length !== 8 ||
    r.approximation.some((x) => x.length !== 8) ||
    !Number.isSafeInteger(r.fractionalGridBits) ||
    r.fractionalGridBits < 1 ||
    r.fractionalGridBits > 1024 ||
    !Number.isSafeInteger(r.maxRationalBits) ||
    r.maxRationalBits < r.fractionalGridBits + 2 ||
    r.maxRationalBits > 4096
  )
    throw new RangeError('Invalid modular Cayley projection bounds');
  const a = boundedComplexRational(r.maxRationalBits),
    reference = certifyCzzdModularRegularityReference().certificate,
    prime = BigInt(reference.prime),
    root = BigInt(reference.imaginaryRoot),
    mod = (x: bigint) => ((x % prime) + prime) % prime;
  const power = (x: bigint, n: bigint) => {
      let z = 1n;
      for (; n > 0n; n >>= 1n) {
        if (n & 1n) z = mod(z * x);
        x = mod(x * x);
      }
      return z;
    },
    inv = (x: bigint) => {
      if (mod(x) === 0n)
        throw new Error('Projected denominator not invertible modulo reference prime');
      return power(x, prime - 2n);
    };
  const S = 1n << BigInt(r.fractionalGridBits),
    smod = mod(S),
    inv2 = inv(2n),
    invRoot = inv(2n * root),
    R = r.approximation.map((row) => row.map(a.pc));
  function nearest(x: SignedRational) {
    const n = x.n * S,
      d = x.d;
    let q = n / d,
      rem = n % d;
    if (rem < 0n) {
      q--;
      rem += d;
    }
    return 2n * rem >= d ? q + 1n : q;
  }
  const centered = (x: bigint, target: bigint) => {
    let d = mod(target - x);
    if (d > prime / 2n) d -= prime;
    return d;
  };
  let maxAdjustment = 0n;
  const adjustments: Array<{
    row: number;
    column: number;
    realDelta: string;
    imaginaryDelta: string;
  }> = [];
  const C = R.map((row, i) =>
    row.map((x, j) => {
      const plus = BigInt(reference.plusResidue[i]![j]!),
        minus = BigInt(reference.minusResidue[i]![j]!),
        targetRe = mod(smod * (plus + minus) * inv2),
        targetIm = mod(smod * (plus - minus) * invRoot),
        nr = nearest(x.re),
        ni = nearest(x.im),
        dr = centered(nr, targetRe),
        di = centered(ni, targetIm);
      for (const d of [dr, di]) {
        const v = d < 0n ? -d : d;
        if (v > maxAdjustment) maxAdjustment = v;
      }
      adjustments.push({
        row: i,
        column: j,
        realDelta: dr.toString(),
        imaginaryDelta: di.toString(),
      });
      return {
        realNumerator: (nr + dr).toString(),
        imaginaryNumerator: (ni + di).toString(),
        denominator: S.toString(),
      };
    }),
  );
  const projection = projectCzzdSignedCayleyToSU8({
      approximation: C,
      maxRationalBits: r.maxRationalBits,
    }),
    P = projection.certificate.matrix.map((row) => row.map(a.pc));
  let E = a.f(0n),
    gridE = a.f(0n);
  const residue = (x: SignedRational) => mod(x.n * inv(x.d));
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const x = P[i]![j]!,
        y = R[i]![j]!,
        c = a.pc(C[i]![j]!),
        re = residue(x.re),
        im = residue(x.im);
      if (
        mod(re + root * im) !== BigInt(reference.plusResidue[i]![j]!) ||
        mod(re - root * im) !== BigInt(reference.minusResidue[i]![j]!)
      )
        throw new Error('Projected SU8 did not preserve prescribed paired residues');
      E = a.add(E, a.norm({ re: a.sub(x.re, y.re), im: a.sub(x.im, y.im) }));
      gridE = a.add(gridE, a.norm({ re: a.sub(c.re, y.re), im: a.sub(c.im, y.im) }));
    }
  return {
    status: 'projected-exact-modular-rational-SU8' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, reference.modelDigest]))
        .digest('hex'),
      referenceDigest: reference.modelDigest,
      gridDenominator: S.toString(),
      maxCenteredAdjustment: maxAdjustment.toString(),
      adjustments,
      residueCorrectedApproximation: C,
      projection,
      projectedMatrixDigest: projection.certificate.projectedMatrixDigest,
      gridFrobeniusSquaredToInput: serializeSignedRational(gridE),
      projectedFrobeniusSquaredToInput: serializeSignedRational(E),
      allPrescribedPairedResiduesRetained: true as const,
      allSignedModularInversesEstablished: true as const,
      basisCubicRegularityEstablished: false as const,
      externalTargetDistanceEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
