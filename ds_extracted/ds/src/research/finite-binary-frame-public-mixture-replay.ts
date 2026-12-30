import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { verifyFiniteBinaryFrameEncoderSearch } from './finite-binary-frame-encoder-search-replay.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import type {
  optimizeFiniteBinaryFramePublicMixture,
  FiniteBinaryFramePublicMixtureRequest,
} from './finite-binary-frame-public-mixture.js';
export type FiniteBinaryFramePublicMixtureReport = ReturnType<
  typeof optimizeFiniteBinaryFramePublicMixture
>;
/** Independent lower-convex-envelope certificate: reconstruct all finite
 * curve breakpoints, check each claimed hull vertex and increasing slopes,
 * then prove every breakpoint lies above its bracket's supporting line.
 * Verify the exact randomized coverage and selective-risk result. */
export function verifyFiniteBinaryFramePublicMixture(
  input: FiniteBinaryFramePublicMixtureRequest,
  claimed: FiniteBinaryFramePublicMixtureReport,
  maxSubsetBranches: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-complete-curve-breakpoint-and-supporting-line-public-mixture-replay' as const;
  if (!Number.isSafeInteger(r.maxCurvePoints) || r.maxCurvePoints < 1 || r.maxCurvePoints > 200_000)
    throw new RangeError('Invalid public mixture replay bounds');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    det = verifyFiniteBinaryFrameEncoderSearch(
      r,
      {
        status: 'certified-deterministic-one-way-encoder-menu-minimum',
        scope:
          'exact-complete-finite-deterministic-one-way-encoder-partition-search-not-random-mixtures',
        certificate: c.deterministicSearch,
      },
      maxSubsetBranches,
    );
  if (det.certificate === null)
    return { status: 'deterministic-census-replay-withheld' as const, scope, certificate: null };
  const bits = r.law.maxIntegerBits,
    D = BigInt(r.law.denominator),
    alpha = parseExactProbabilityFraction(r.coverage.numerator, r.coverage.denominator, bits);
  type Point = { accepted: bigint; wrong: bigint; encoderIndex: number; acceptedCellCount: number };
  const points: Point[] = [],
    byKey = new Set<string>(),
    key = (p: Point) => `${p.accepted}:${p.wrong}:${p.encoderIndex}:${p.acceptedCellCount}`,
    add = (p: Point) => {
      if (points.length === r.maxCurvePoints) return false;
      points.push(p);
      byKey.add(key(p));
      return true;
    };
  for (const [i, row] of c.deterministicSearch.rows.entries()) {
    const req = {
        law: r.law,
        bitBudget: r.bitBudget,
        coverage: r.coverage,
        encoder: r.law.senderRecords.map((sender, j) => ({ sender, message: row.messages[j]! })),
      },
      z = evaluateFiniteSelectiveBinaryFrameDecoder(req);
    if (verifyFiniteSelectiveBinaryFrameDecoder(req, z).certificate === null)
      return { status: 'curve-encoder-replay-withheld' as const, scope, certificate: null };
    const cells = [...z.certificate.rows].sort((a, b) => {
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
      const x = BigInt(cell.zeroMass),
        y = BigInt(cell.oneMass);
      accepted += x + y;
      wrong += x < y ? x : y;
      if (!add({ accepted, wrong, encoderIndex: i, acceptedCellCount: j + 1 }))
        return { status: 'curve-point-budget-exhausted' as const, scope, certificate: null };
    }
  }
  const parsePoint = (x: (typeof c.lowerHull)[number]): Point => ({
      accepted: BigInt(x.acceptedMassNumerator),
      wrong: BigInt(x.wrongMassNumerator),
      encoderIndex: x.encoderIndex,
      acceptedCellCount: x.acceptedCellCount,
    }),
    hull = c.lowerHull.map(parsePoint);
  if (
    points.length !== c.curvePoints ||
    c.denominator !== D.toString() ||
    hull.length < 2 ||
    hull[0]!.accepted !== 0n ||
    hull.at(-1)!.accepted !== D ||
    hull.some((x, i) => !byKey.has(key(x)) || (i > 0 && x.accepted <= hull[i - 1]!.accepted))
  )
    return mismatch('hull vertex population or coverage axis differs');
  for (let i = 2; i < hull.length; i++) {
    const A = hull[i - 2]!,
      B = hull[i - 1]!,
      C = hull[i]!;
    if (
      (B.wrong - A.wrong) * (C.accepted - B.accepted) >=
      (C.wrong - B.wrong) * (B.accepted - A.accepted)
    )
      return mismatch('hull slopes are not strictly increasing');
  }
  function upperIndex(num: bigint, den: bigint) {
    let lo = 1,
      hi = hull.length - 1;
    while (lo < hi) {
      const m = Math.floor((lo + hi) / 2);
      if (hull[m]!.accepted * den < num) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  for (const x of points) {
    const hi = upperIndex(x.accepted, 1n),
      A = hull[hi - 1]!,
      B = hull[hi]!;
    if (
      (x.wrong - A.wrong) * (B.accepted - A.accepted) <
      (B.wrong - A.wrong) * (x.accepted - A.accepted)
    )
      return mismatch('reported hull lies above a feasible deterministic curve point');
  }
  const target = D * alpha.p,
    hi = upperIndex(target, alpha.q),
    L = hull[hi - 1]!,
    R = hull[hi]!,
    span = (R.accepted - L.accepted) * alpha.q,
    w = exactProbability(target - L.accepted * alpha.q, span, bits),
    err = exactProbability(L.wrong * (w.q - w.p) + R.wrong * w.p, D * w.q, bits),
    risk = exactProbability(err.p * alpha.q, err.q * alpha.p, bits),
    dr = parseExactProbabilityFraction(
      det.certificate.selectedRisk.numerator,
      det.certificate.selectedRisk.denominator,
      bits,
    ),
    strict = risk.p * dr.q < dr.p * risk.q,
    digest = createHash('sha256')
      .update(JSON.stringify([c.deterministicSearch.modelDigest, c.lowerHull, r.coverage]))
      .digest('hex');
  if (
    c.modelDigest !== digest ||
    JSON.stringify(c.leftPolicy) !== JSON.stringify(c.lowerHull[hi - 1]) ||
    JSON.stringify(c.rightPolicy) !== JSON.stringify(c.lowerHull[hi]) ||
    JSON.stringify([
      c.rightPolicyProbability,
      c.coverage,
      c.wrongAcceptedMass,
      c.selectiveRisk,
      c.deterministicMinimumRisk,
      c.strictPublicMixtureImprovement,
      c.optimalOverFiniteOneWayPublicCoinMixtures,
      c.interactiveProtocolOptimalityEstablished,
      c.asymptoticRateExponentEstablished,
    ]) !==
      JSON.stringify([
        serializeExactProbability(w),
        serializeExactProbability(alpha),
        serializeExactProbability(err),
        serializeExactProbability(risk),
        det.certificate.selectedRisk,
        strict,
        true,
        false,
        false,
      ])
  )
    return mismatch('public mixture risk or exact coverage differs');
  return {
    status: 'verified-complete-finite-public-coin-mixture-optimum' as const,
    scope,
    certificate: {
      modelDigest: digest,
      curvePoints: points.length,
      hullVertices: hull.length,
      selectiveRisk: c.selectiveRisk,
      completeSupportingLineCertificateVerified: true as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
