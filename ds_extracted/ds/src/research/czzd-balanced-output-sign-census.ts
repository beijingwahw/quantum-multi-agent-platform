import { createHash } from 'node:crypto';
import { certifyCzzdPositiveSignRemainder } from './czzd-positive-sign-remainder.js';
import { verifyCzzdPositiveSignRemainder } from './czzd-positive-sign-remainder-replay.js';
import { certifyCzzdSturmTarskiQuery } from './czzd-exact-sturm-tarski-query.js';
import { verifyCzzdSingleRootTarskiQuery } from './czzd-single-root-sign-replay.js';
import { reduceCzzdSymmetryPolynomialsModuloCubic } from './czzd-symmetry-polynomial-reduction.js';
import { verifyCzzdSymmetryPolynomialReduction } from './czzd-symmetry-polynomial-reduction-replay.js';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyCzzdRationalBalancedCubic,
  type CzzdRationalBalancedCubicRequest,
} from './czzd-rational-balanced-cubic.js';
import { constructCzzdRationalOutputSymmetryPolynomials } from './czzd-rational-output-symmetry-polynomials.js';
import { verifyCzzdRationalOutputSymmetryPolynomials } from './czzd-rational-output-symmetry-polynomials-replay.js';
import { isolateCzzdRationalProjectiveCubicRoots } from './czzd-rational-projective-cubic-roots.js';
import { verifyCzzdRationalProjectiveCubicRoots } from './czzd-rational-projective-cubic-roots-replay.js';
import { certifyCzzdRationalOutputSymmetrySign } from './czzd-rational-output-symmetry-sign.js';
export interface CzzdBalancedOutputSignCensusRequest {
  readonly cubic: CzzdRationalBalancedCubicRequest;
  readonly maxPolynomialProducts: number;
  readonly maxPointReplayEvaluations: number;
  readonly maxReductionSteps: number;
  readonly maxSignReplayRefinements: number;
  readonly initialIntervalBits: number;
  readonly maximumIntervalBits: number;
  readonly maxRefinements: number;
  readonly maxBisectionsPerCensus: number;
  readonly sqrtPrecisionBits: number;
  readonly maxRootRationalBits: number;
}
/** Concrete C.15 sign product at one declared output axis. Construct and
 * independently replay actual symmetry polynomials and complete real roots;
 * refine rational root brackets until their unsquared sign is definite.
 * Unresolved, infinite-chart, repeated or degenerate inputs withhold a sign
 * product rather than assigning a convenient sign. */
export function censusCzzdBalancedOutputSigns(input: CzzdBalancedOutputSignCensusRequest) {
  const r = structuredClone(input),
    scope =
      'exact-balanced-real-root-unsquared-output-symmetry-sign-product-at-one-output-axis' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.initialIntervalBits, 1, 512) ||
    !safe(r.maximumIntervalBits, r.initialIntervalBits, 512) ||
    !safe(r.maxRefinements, 1, 16) ||
    !safe(r.maxSignReplayRefinements, 1, 2048) ||
    !safe(r.maxBisectionsPerCensus, 1, 100_000) ||
    !safe(r.sqrtPrecisionBits, 1, 512) ||
    !safe(r.maxRootRationalBits, Math.max(r.maximumIntervalBits, r.sqrtPrecisionBits) + 2, 4096)
  )
    throw new RangeError('Invalid balanced output-sign census bounds');
  const b = certifyCzzdRationalBalancedCubic(r.cubic);
  if (b.certificate === null || b.status !== 'certified-rational-balanced-cubic')
    return { status: 'balanced-cubic-degenerate-or-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRootRationalBits),
    coeff = b.certificate.coefficients.map(
      (x) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator })
          .re,
    ),
    leading = coeff[3]!;
  if (leading.n === 0n)
    return {
      status: 'projective-infinity-line-requires-separate-chart' as const,
      scope,
      certificate: null,
    };
  const normalized = coeff.map((x) =>
      serializeSignedRational(
        leading.n > 0n ? a.scale(x, leading.d, leading.n) : a.scale(x, -leading.d, -leading.n),
      ),
    ),
    polyReq = { cubic: r.cubic, maxPolynomialProducts: r.maxPolynomialProducts },
    poly = constructCzzdRationalOutputSymmetryPolynomials(polyReq);
  if (poly.certificate === null)
    return { status: 'symmetry-polynomials-withheld' as const, scope, certificate: null };
  const pr = verifyCzzdRationalOutputSymmetryPolynomials(
    polyReq,
    poly,
    r.maxPointReplayEvaluations,
  );
  if (pr.certificate === null)
    return { status: 'symmetry-polynomial-replay-withheld' as const, scope, certificate: null };
  if (poly.certificate.balancedCubicDigest !== b.certificate.modelDigest)
    throw new Error('Balanced cubic and symmetry polynomial identity mismatch');
  const reductionRequest = {
    balancedCubic: normalized,
    ...poly.certificate.polynomials,
    maxReductionSteps: r.maxReductionSteps,
    maxRationalBits: r.maxRootRationalBits,
  };
  function positiveReduction(name: 'q' | 'p0' | 'p1' | 'zStar') {
    const req = {
        balancedCubic: normalized,
        queryPolynomial: poly.certificate!.polynomials[name],
        maxSteps: Math.min(100, r.maxReductionSteps),
        maxRationalBits: r.maxRootRationalBits,
      },
      proof = certifyCzzdPositiveSignRemainder(req);
    if (proof.certificate === null) return null;
    const replay = verifyCzzdPositiveSignRemainder(req, proof);
    if (replay.certificate === null) return null;
    return {
      proof,
      replay,
      query: proof.certificate.signRemainder.map((numerator) => ({ numerator, denominator: '1' })),
      steps: proof.certificate.steps.length,
    };
  }
  const positive = {
    q: positiveReduction('q'),
    p0: positiveReduction('p0'),
    p1: positiveReduction('p1'),
    zStar: positiveReduction('zStar'),
  };
  type Fraction = { numerator: string; denominator: string };
  type Queries = { q: Fraction[]; p0: Fraction[]; p1: Fraction[]; zStar: Fraction[] };
  const primitiveQueries: Queries | null =
    positive.q &&
    positive.p0 &&
    positive.p1 &&
    positive.zStar &&
    positive.q.steps + positive.p0.steps + positive.p1.steps + positive.zStar.steps <=
      r.maxReductionSteps
      ? {
          q: positive.q.query,
          p0: positive.p0.query,
          p1: positive.p1.query,
          zStar: positive.zStar.query,
        }
      : null;
  let rationalCache:
    | {
        proof: ReturnType<typeof reduceCzzdSymmetryPolynomialsModuloCubic>;
        replay: ReturnType<typeof verifyCzzdSymmetryPolynomialReduction>;
        queries: Queries;
      }
    | null
    | undefined;
  function exactReduction() {
    if (rationalCache !== undefined) return rationalCache;
    const proof = reduceCzzdSymmetryPolynomialsModuloCubic(reductionRequest);
    if (proof.certificate === null) return (rationalCache = null);
    const replay = verifyCzzdSymmetryPolynomialReduction(reductionRequest, proof);
    if (replay.certificate === null) return (rationalCache = null);
    const c = proof.certificate;
    return (rationalCache = {
      proof,
      replay,
      queries: {
        q: c.q.remainder,
        p0: c.p0.remainder,
        p1: c.p1.remainder,
        zStar: c.zStar.remainder,
      },
    });
  }
  const queryInputs = primitiveQueries ?? exactReduction()?.queries;
  if (queryInputs === undefined)
    return { status: 'symmetry-polynomial-reduction-withheld' as const, scope, certificate: null };
  let bits = r.initialIntervalBits;
  for (let attempt = 1; attempt <= r.maxRefinements; attempt++) {
    const rr = {
        homogeneousCoefficients: normalized,
        intervalPrecisionBits: bits,
        maxBisections: r.maxBisectionsPerCensus,
        maxRationalBits: r.maxRootRationalBits,
      },
      roots = isolateCzzdRationalProjectiveCubicRoots(rr);
    if (roots.certificate === null)
      return { status: 'root-census-withheld' as const, scope, certificate: null };
    if (
      roots.certificate.finiteRepeatedRootExists ||
      roots.certificate.infinityRootMultiplicity !== 0
    )
      return { status: 'non-simple-or-infinite-root-census' as const, scope, certificate: null };
    const replay = verifyCzzdRationalProjectiveCubicRoots(rr, roots);
    if (replay.certificate === null)
      return { status: 'root-replay-withheld' as const, scope, certificate: null };
    const result = roots.certificate.intervals.map((interval) => {
      const inputInterval = { left: interval.left, right: interval.right };
      // The exact algebraic query needs only the isolated root interval, not
      // a narrow numerical interval. It certifies the unsquared branch via
      // signs of q, p0, p1 and Z at that single root.
      try {
        const query = (queryPolynomial: Fraction[]) => {
          const req = {
              squareFreePolynomial: normalized,
              queryPolynomial,
              ...(primitiveQueries === null ? {} : { queryEncoding: 'primitive-integer' as const }),
              interval: inputInterval,
              maxRationalBits: r.maxRootRationalBits,
            },
            proof = certifyCzzdSturmTarskiQuery(req),
            independent = verifyCzzdSingleRootTarskiQuery(req, proof, r.maxSignReplayRefinements);
          return { proof, independent };
        };
        const q = query(queryInputs.q),
          p0 = query(queryInputs.p0),
          p1 = query(queryInputs.p1),
          z = query(queryInputs.zStar),
          qs = q.independent.certificate?.sign,
          x = p0.independent.certificate?.sign,
          y = p1.independent.certificate?.sign,
          w = z.independent.certificate?.sign;
        if (qs === 'positive' && x !== undefined && y !== undefined && w !== undefined) {
          const sign =
            x === 'zero'
              ? y
              : y === 'zero'
                ? x
                : x === y
                  ? x
                  : w === 'zero'
                    ? 'zero'
                    : x === w
                      ? 'positive'
                      : 'negative';
          return {
            sign,
            method: 'independently-replayed-exact-Sturm-Tarski-unsquared-branch' as const,
            raw: null,
            zStar: null,
            algebraicQueries: { q, p0, p1, z },
          };
        }
      } catch (e) {
        if (!(e instanceof RangeError && e.message.includes('integer budget exceeded'))) throw e;
      }
      const low = exactReduction();
      if (low === null)
        return {
          sign: 'unresolved' as const,
          method: 'numeric-remainder-withheld' as const,
          raw: null,
          zStar: null,
        };
      const raw = certifyCzzdRationalOutputSymmetrySign({
        q: low.queries.q,
        p0: low.queries.p0,
        p1: low.queries.p1,
        inputInterval,
        sqrtPrecisionBits: r.sqrtPrecisionBits,
        maxRationalBits: r.maxRootRationalBits,
      });
      if (raw.certificate === null)
        return {
          sign: 'unresolved' as const,
          method: 'q-not-certified' as const,
          raw,
          zStar: null,
        };
      if (raw.certificate.sign !== 'unresolved')
        return {
          sign: raw.certificate.sign,
          method: 'direct-unsquared-interval' as const,
          raw,
          zStar: null,
        };
      const signOf = (x: { lower: { numerator: string }; upper: { numerator: string } }) =>
          BigInt(x.lower.numerator) > 0n ? 1 : BigInt(x.upper.numerator) < 0n ? -1 : 0,
        p0 = signOf(raw.certificate.p0Interval),
        p1 = signOf(raw.certificate.p1Interval);
      if (p0 * p1 !== -1)
        return {
          sign: 'unresolved' as const,
          method: 'opposite-branches-not-certified' as const,
          raw,
          zStar: null,
        };
      const zStar = certifyCzzdRationalOutputSymmetrySign({
          q: [{ numerator: '1', denominator: '1' }],
          p0: low.queries.zStar,
          p1: [{ numerator: '0', denominator: '1' }],
          inputInterval,
          sqrtPrecisionBits: r.sqrtPrecisionBits,
          maxRationalBits: r.maxRootRationalBits,
        }),
        z = zStar.certificate?.sign;
      if (z === undefined || z === 'unresolved')
        return {
          sign: 'unresolved' as const,
          method: 'squared-remainder-sign-unresolved' as const,
          raw,
          zStar,
        };
      return {
        sign:
          z === 'zero'
            ? ('zero' as const)
            : p0 > 0 === (z === 'positive')
              ? ('positive' as const)
              : ('negative' as const),
        method: 'opposite-branch-exact-Z-sign' as const,
        raw,
        zStar,
      };
    });
    if (result.every((x) => x.sign !== 'unresolved')) {
      const signs = result.map((x) => x.sign),
        zero = signs.includes('zero'),
        product = zero ? 0 : signs.reduce((z, s) => (s === 'negative' ? -z : z), 1);
      return {
        status: zero
          ? ('zero-output-symmetry-bracket-certified' as const)
          : ('certified-balanced-output-sign-product' as const),
        scope,
        certificate: {
          modelDigest: createHash('sha256')
            .update(
              JSON.stringify([
                b.certificate.modelDigest,
                poly.certificate.modelDigest,
                roots.certificate.modelDigest,
                signs,
              ]),
            )
            .digest('hex'),
          targetDigest: b.certificate.targetDigest,
          cubic: b,
          symmetryPolynomials: poly,
          polynomialReplay: pr,
          positiveSignRemainderProofs: primitiveQueries === null ? null : positive,
          symmetryRemainderProof: rationalCache?.proof ?? null,
          symmetryRemainderReplay: rationalCache?.replay ?? null,
          rootIsolation: roots,
          rootReplay: replay,
          rootSignCertificates: result,
          signs,
          signProduct: product,
          intervalPrecisionBits: bits,
          refinementAttempts: attempt,
          allRealInputLinesAccountedFor: true as const,
          compatibleInputLineExistenceAtDeclaredAxis: zero,
          compatibleAxisCoordinatesRecovered: false as const,
          universalParameterSynthesisEstablished: false as const,
        },
      };
    }
    if (bits === r.maximumIntervalBits) break;
    bits = Math.min(r.maximumIntervalBits, Math.max(bits + 1, bits * 2));
  }
  return { status: 'symmetry-sign-refinement-withheld' as const, scope, certificate: null };
}
