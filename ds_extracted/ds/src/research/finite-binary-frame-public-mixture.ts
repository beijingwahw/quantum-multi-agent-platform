import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import {
  searchFiniteBinaryFrameEncoders,
  type FiniteBinaryFrameEncoderSearchRequest,
} from './finite-binary-frame-encoder-search.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
export interface FiniteBinaryFramePublicMixtureRequest extends FiniteBinaryFrameEncoderSearchRequest {
  readonly maxCurvePoints: number;
}
/** Build the exact lower convex hull of all finite deterministic encoder
 * selective Bayes curve breakpoints. A public coin independent of faults
 * chooses an encoder/acceptance policy; exact coverage is achieved by a
 * mixture of at most two hull vertices. No extra message bits for the public
 * seed are charged in this explicitly declared observation model. */
export function optimizeFiniteBinaryFramePublicMixture(
  input: FiniteBinaryFramePublicMixtureRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-finite-one-way-public-randomized-encoder-mixture-selective-risk-convex-hull' as const;
  if (!Number.isSafeInteger(r.maxCurvePoints) || r.maxCurvePoints < 1 || r.maxCurvePoints > 200_000)
    throw new RangeError('Invalid public-mixture curve budget');
  const selected = searchFiniteBinaryFrameEncoders(r);
  if (selected.certificate === null)
    return { status: 'deterministic-encoder-census-withheld' as const, scope, certificate: null };
  const c = selected.certificate,
    bits = r.law.maxIntegerBits,
    alpha = parseExactProbabilityFraction(r.coverage.numerator, r.coverage.denominator, bits),
    D = BigInt(r.law.denominator);
  type Point = { accepted: bigint; wrong: bigint; encoderIndex: number; acceptedCellCount: number };
  const points: Point[] = [];
  const add = (x: Point) => {
    if (points.length === r.maxCurvePoints) return false;
    points.push(x);
    return true;
  };
  for (const [i, row] of c.rows.entries()) {
    const req = {
        law: r.law,
        bitBudget: r.bitBudget,
        coverage: r.coverage,
        encoder: r.law.senderRecords.map((sender, j) => ({ sender, message: row.messages[j]! })),
      },
      p = evaluateFiniteSelectiveBinaryFrameDecoder(req);
    if (verifyFiniteSelectiveBinaryFrameDecoder(req, p).certificate === null)
      return { status: 'curve-encoder-replay-withheld' as const, scope, certificate: null };
    const cells = [...p.certificate.rows].sort((a, b) => {
      const x =
        BigInt(a.posteriorError.numerator) * BigInt(b.posteriorError.denominator) -
        BigInt(b.posteriorError.numerator) * BigInt(a.posteriorError.denominator);
      return x < 0n
        ? -1
        : x > 0n
          ? 1
          : a.message - b.message ||
            r.law.receiverRecords.indexOf(a.receiver) - r.law.receiverRecords.indexOf(b.receiver);
    });
    let accepted = 0n,
      wrong = 0n;
    if (!add({ accepted, wrong, encoderIndex: i, acceptedCellCount: 0 }))
      return { status: 'curve-point-budget-exhausted' as const, scope, certificate: null };
    for (const [j, cell] of cells.entries()) {
      const m0 = BigInt(cell.zeroMass),
        m1 = BigInt(cell.oneMass);
      accepted += m0 + m1;
      wrong += m0 < m1 ? m0 : m1;
      if (!add({ accepted, wrong, encoderIndex: i, acceptedCellCount: j + 1 }))
        return { status: 'curve-point-budget-exhausted' as const, scope, certificate: null };
    }
    if (accepted !== D) throw new Error('Fixed encoder curve misses normalized law mass');
  }
  const sorted = [...points].sort((a, b) =>
      a.accepted < b.accepted
        ? -1
        : a.accepted > b.accepted
          ? 1
          : a.wrong < b.wrong
            ? -1
            : a.wrong > b.wrong
              ? 1
              : a.encoderIndex - b.encoderIndex || a.acceptedCellCount - b.acceptedCellCount,
    ),
    hull: Point[] = [];
  for (const x of sorted) {
    if (hull.at(-1)?.accepted === x.accepted) continue;
    while (hull.length >= 2) {
      const a = hull.at(-2)!,
        b = hull.at(-1)!;
      if (
        (b.wrong - a.wrong) * (x.accepted - b.accepted) <
        (x.wrong - b.wrong) * (b.accepted - a.accepted)
      )
        break;
      hull.pop();
    }
    hull.push(x);
  }
  if (hull[0]?.accepted !== 0n || hull.at(-1)?.accepted !== D)
    throw new Error('Public convex hull coverage endpoints invalid');
  const target = D * alpha.p;
  let hi = 1;
  while (hull[hi]!.accepted * alpha.q < target) hi++;
  const L = hull[hi - 1]!,
    R = hull[hi]!,
    span = (R.accepted - L.accepted) * alpha.q,
    wn = target - L.accepted * alpha.q,
    w = exactProbability(wn, span, bits),
    err = exactProbability(L.wrong * (w.q - w.p) + R.wrong * w.p, D * w.q, bits),
    risk = exactProbability(err.p * alpha.q, err.q * alpha.p, bits),
    det = parseExactProbabilityFraction(c.selectedRisk.numerator, c.selectedRisk.denominator, bits);
  if (risk.p * det.q > det.p * risk.q)
    throw new Error('Public mixture cannot be worse than deterministic minimum');
  const serialize = (x: Point) => ({
      acceptedMassNumerator: x.accepted.toString(),
      wrongMassNumerator: x.wrong.toString(),
      encoderIndex: x.encoderIndex,
      acceptedCellCount: x.acceptedCellCount,
    }),
    vertices = hull.map(serialize);
  return {
    status: 'certified-optimal-finite-public-coin-mixture' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, vertices, r.coverage]))
        .digest('hex'),
      deterministicSearch: c,
      curvePoints: points.length,
      lowerHull: vertices,
      denominator: D.toString(),
      leftPolicy: serialize(L),
      rightPolicy: serialize(R),
      rightPolicyProbability: serializeExactProbability(w),
      coverage: serializeExactProbability(alpha),
      wrongAcceptedMass: serializeExactProbability(err),
      selectiveRisk: serializeExactProbability(risk),
      deterministicMinimumRisk: c.selectedRisk,
      strictPublicMixtureImprovement: risk.p * det.q < det.p * risk.q,
      optimalOverFiniteOneWayPublicCoinMixtures: true as const,
      interactiveProtocolOptimalityEstablished: false as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
