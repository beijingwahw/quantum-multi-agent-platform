import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as sr,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface OpticalModeProjectionRequest {
  readonly contextId: string;
  readonly cells: ReadonlyArray<{
    readonly id: string;
    readonly written: GaussianRationalInput;
    readonly collectedMode: GaussianRationalInput;
    readonly localReturn0: GaussianRationalInput;
    readonly localReturn1: GaussianRationalInput;
  }>;
  /** One common phase mask for both atomic branches, plus explicit survival amplitude. */
  readonly compensation?: {
    readonly phaseByCell: ReadonlyArray<{
      readonly cellId: string;
      readonly phase: GaussianRationalInput;
    }>;
    readonly survivalAmplitude: GaussianRationalInput;
    readonly additionalDurationPicoseconds: number;
  };
  readonly maxIntegerBits: number;
}
/** Finite exact projection of the accepted local spin-wave branches onto a
 * declared collected mode, inspired by arXiv:2612.41082v1 Eq.28, 34–36.
 * A common unitary phase mask can reverse coherent mode mismatch, not
 * irreversible return loss or compensation scattering. */
export function evaluateOpticalModeProjection(r: OpticalModeProjectionRequest) {
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    r.cells.length === 0 ||
    r.cells.length > 256
  )
    throw new RangeError('Invalid optical projection context');
  const A = boundedComplexRational(r.maxIntegerBits),
    { pc, norm, normV, contraction, cmul, dot, one, scale, add, sub, mul, serialize } = A;
  const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const ids = new Set<string>(),
    cells = [...r.cells]
      .sort((a, b) => cmpId(a.id, b.id))
      .map((c) => {
        if (typeof c.id !== 'string' || c.id.length === 0 || c.id.length > 256 || ids.has(c.id))
          throw new RangeError('Duplicate or invalid optical cell');
        ids.add(c.id);
        const w = pc(c.written),
          out = pc(c.collectedMode),
          a = pc(c.localReturn0),
          b = pc(c.localReturn1);
        contraction(norm(a));
        contraction(norm(b));
        return { id: c.id, w, out, a, b };
      });
  const inputNorm = normV(cells.map((c) => c.w)),
    readoutNorm = normV(cells.map((c) => c.out));
  contraction(inputNorm);
  contraction(readoutNorm);
  const phases = new Map<string, ReturnType<typeof pc>>();
  let survival = one,
    additionalDurationPicoseconds = 0;
  if (r.compensation !== undefined) {
    const c = r.compensation;
    if (
      !Number.isSafeInteger(c.additionalDurationPicoseconds) ||
      c.additionalDurationPicoseconds < 0 ||
      c.phaseByCell.length !== cells.length
    )
      throw new RangeError('Invalid common optical phase mask');
    additionalDurationPicoseconds = c.additionalDurationPicoseconds;
    survival = pc(c.survivalAmplitude);
    if (survival.im.n !== 0n || survival.re.n < 0n)
      throw new RangeError('Optical survival amplitude must be nonnegative real');
    contraction(norm(survival));
    for (const phase of c.phaseByCell) {
      if (!ids.has(phase.cellId) || phases.has(phase.cellId))
        throw new RangeError('Invalid or duplicate optical mask cell');
      const v = pc(phase.phase),
        n = norm(v);
      if (n.n !== n.d) throw new RangeError('Optical compensation phase is not unit modulus');
      phases.set(phase.cellId, v);
    }
  }
  const out = cells.map((c) => c.out),
    x0 = cells.map((c) => cmul(c.w, c.a)),
    x1 = cells.map((c) => cmul(c.w, c.b)),
    survivalMass = norm(survival);
  const projection = (x: ReadonlyArray<ReturnType<typeof pc>>) => {
    const original = normV(x),
      after = x.map((v, i) => cmul(cmul(v, phases.get(cells[i]!.id) ?? one), survival)),
      post = normV(after),
      t = dot(out, after),
      q = norm(t),
      loss = sub(original, post),
      uncollected = sub(post, q);
    if (loss.n < 0n || uncollected.n < 0n)
      throw new Error('Optical projection violates contraction');
    return { t, original, post, q, loss, uncollected };
  };
  const a = projection(x0),
    b = projection(x1),
    qph = scale(add(a.q, b.q), 1n, 2n),
    overlap = dot(x0, x1),
    orthogonal = overlap.re.n === 0n && overlap.im.n === 0n;
  const max = a.original.n * b.original.d >= b.original.n * a.original.d ? a.original : b.original;
  const upper = orthogonal ? scale(mul(mul(max, readoutNorm), survivalMass), 1n, 2n) : null;
  if (upper !== null && qph.n * upper.d > upper.n * qph.d)
    throw new Error('Optical orthogonal branch Bessel bound violated');
  const branch = (x: typeof a) => ({
    collectedAmplitude: serialize(x.t),
    localReturnProbability: sr(x.original),
    postCompensationReturnProbability: sr(x.post),
    collectedProbability: sr(x.q),
    irreversibleCompensationLoss: sr(x.loss),
    orthogonalModeProbability: sr(x.uncollected),
  });
  return {
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          cells: cells.map((c) => [
            c.id,
            serialize(c.w),
            serialize(c.out),
            serialize(c.a),
            serialize(c.b),
            serialize(phases.get(c.id) ?? one),
          ]),
          survival: serialize(survival),
          additionalDurationPicoseconds,
        }),
      )
      .digest('hex'),
    writtenNormSquared: sr(inputNorm),
    collectedModeNormSquared: sr(readoutNorm),
    branch0: branch(a),
    branch1: branch(b),
    collectionProbability: sr(qph),
    commonMaskOrthogonalBranchBound: upper === null ? null : sr(upper),
    additionalDurationPicoseconds,
    evidenceOrigin: 'declared-model' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
