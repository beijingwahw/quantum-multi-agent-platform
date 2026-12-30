import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyCzzdModularRegularityReference } from './czzd-modular-regularity-reference.js';
import { verifyCzzdModularRegularityReference } from './czzd-modular-reference-replay.js';
import { verifyCzzdSignedCayleyProjection } from './czzd-signed-cayley-projection-replay.js';
import type {
  projectCzzdModularSignedCayleyToSU8,
  CzzdModularSignedCayleyProjectionRequest,
} from './czzd-modular-signed-cayley-projection.js';
export type CzzdModularCayleyProjectionReport = ReturnType<
  typeof projectCzzdModularSignedCayleyToSU8
>;
/** Verify each transmitted grid rounding directly by its nearest-integer
 * inequalities, each centered correction and both field embeddings, then
 * replay the combined signed Cayley system and exact displacement. */
export function verifyCzzdModularCayleyProjection(
  input: CzzdModularSignedCayleyProjectionRequest,
  claimed: CzzdModularCayleyProjectionReport,
  maxReferenceTransitions: number,
  maxProjectionTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    scope =
      'independent-grid-rounding-modular-reference-and-combined-Cayley-projection-replay' as const;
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
    throw new RangeError('Invalid modular Cayley replay bounds');
  const mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    reference = certifyCzzdModularRegularityReference(),
    ref = reference.certificate,
    rr = verifyCzzdModularRegularityReference(reference, maxReferenceTransitions);
  if (rr.certificate === null)
    return { status: 'modular-reference-replay-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    S = 1n << BigInt(r.fractionalGridBits),
    prime = BigInt(ref.prime),
    root = BigInt(ref.imaginaryRoot),
    mod = (x: bigint) => ((x % prime) + prime) % prime,
    abs = (x: bigint) => (x < 0n ? -x : x);
  function inverse(x: bigint) {
    let z = 1n,
      e = prime - 2n;
    if (mod(x) === 0n) throw new Error('Noninvertible projected denominator');
    for (; e > 0n; e >>= 1n) {
      if (e & 1n) z = mod(z * x);
      x = mod(x * x);
    }
    return z;
  }
  const residue = (x: SignedRational) => mod(x.n * inverse(x.d)),
    R = r.approximation.map((row) => row.map(a.pc));
  if (
    c.gridDenominator !== S.toString() ||
    c.adjustments.length !== 64 ||
    c.residueCorrectedApproximation.length !== 8 ||
    c.residueCorrectedApproximation.some((row) => row.length !== 8)
  )
    return mismatch('transmitted grid shape');
  function asInteger(z: number | string) {
    const x = typeof z === 'string' ? z : String(z);
    if (x.length > Math.ceil(r.maxRationalBits / 3) + 2 || !/^(0|-?[1-9][0-9]*)$/.test(x))
      throw new RangeError('Malformed bounded grid integer');
    return BigInt(x);
  }
  function nearestCertified(q: bigint, x: SignedRational) {
    const err = q * x.d - x.n * S,
      t = 2n * abs(err);
    return t < x.d || (t === x.d && err >= 0n);
  }
  let max = 0n,
    gridE = a.f(0n);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const A = c.adjustments[i * 8 + j]!,
        C = c.residueCorrectedApproximation[i]![j]!,
        x = R[i]![j]!;
      if (A.row !== i || A.column !== j || C.denominator !== S.toString())
        return mismatch('grid coordinate identity');
      const re = asInteger(C.realNumerator),
        im = asInteger(C.imaginaryNumerator),
        dr = asInteger(A.realDelta),
        di = asInteger(A.imaginaryDelta);
      if (
        abs(dr) > 504n ||
        abs(di) > 504n ||
        !nearestCertified(re - dr, x.re) ||
        !nearestCertified(im - di, x.im)
      )
        return mismatch('centered adjustment or nearest grid witness invalid');
      for (const d of [dr, di]) if (abs(d) > max) max = abs(d);
      const z = a.pc(C),
        rr = residue(z.re),
        ii = residue(z.im);
      if (
        mod(rr + root * ii) !== BigInt(ref.plusResidue[i]![j]!) ||
        mod(rr - root * ii) !== BigInt(ref.minusResidue[i]![j]!)
      )
        return mismatch('grid residue pair invalid');
      gridE = a.add(gridE, a.norm({ re: a.sub(z.re, x.re), im: a.sub(z.im, x.im) }));
    }
  const projected = verifyCzzdSignedCayleyProjection(
    { approximation: c.residueCorrectedApproximation, maxRationalBits: r.maxRationalBits },
    c.projection,
    maxProjectionTransitions,
  );
  if (projected.certificate === null)
    return { status: 'signed-projection-replay-withheld' as const, scope, certificate: null };
  const P = c.projection.certificate.matrix.map((row) => row.map(a.pc));
  let E = a.f(0n);
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++) {
      const x = P[i]![j]!,
        y = R[i]![j]!,
        re = residue(x.re),
        im = residue(x.im);
      if (
        mod(re + root * im) !== BigInt(ref.plusResidue[i]![j]!) ||
        mod(re - root * im) !== BigInt(ref.minusResidue[i]![j]!)
      )
        return mismatch('projected residue differs');
      E = a.add(E, a.norm({ re: a.sub(x.re, y.re), im: a.sub(x.im, y.im) }));
    }
  const digest = createHash('sha256')
      .update(JSON.stringify([r, ref.modelDigest]))
      .digest('hex'),
    fields = [
      digest,
      ref.modelDigest,
      max.toString(),
      projected.certificate.projectedMatrixDigest,
      serializeSignedRational(gridE),
      serializeSignedRational(E),
      true,
      true,
      false,
      false,
      false,
    ],
    transmitted = [
      c.modelDigest,
      c.referenceDigest,
      c.maxCenteredAdjustment,
      c.projectedMatrixDigest,
      c.gridFrobeniusSquaredToInput,
      c.projectedFrobeniusSquaredToInput,
      c.allPrescribedPairedResiduesRetained,
      c.allSignedModularInversesEstablished,
      c.basisCubicRegularityEstablished,
      c.externalTargetDistanceEstablished,
      c.universalParameterSynthesisEstablished,
    ];
  if (JSON.stringify(fields) !== JSON.stringify(transmitted))
    return mismatch('transmitted modular projection summary differs');
  return {
    status: 'verified-exact-modular-Cayley-projection' as const,
    scope,
    certificate: {
      modelDigest: digest,
      projectedMatrixDigest: projected.certificate.projectedMatrixDigest,
      referenceTransitions: rr.certificate.determinantTransitions,
      projectionTransitions: projected.certificate.determinantTransitions,
      basisCubicRegularityEstablished: false as const,
      externalTargetDistanceEstablished: false as const,
    },
  };
}
