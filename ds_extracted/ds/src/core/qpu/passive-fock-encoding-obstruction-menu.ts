import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyFinitePassiveFockCumulantObstruction,
  type FinitePassiveFockCumulantObstructionRequest,
} from '../../research/finite-passive-fock-cumulant-obstruction.js';
import { verifyFinitePassiveFockCumulantObstruction } from '../../research/finite-passive-fock-cumulant-obstruction-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface PassiveFockEncodingObstructionMenuRequest {
  readonly common: Omit<
    FinitePassiveFockCumulantObstructionRequest,
    'bits' | 'auxiliary' | 'modeUnitary' | 'signalOutputMode'
  >;
  readonly candidates: ReadonlyArray<
    Pick<
      FinitePassiveFockCumulantObstructionRequest,
      'bits' | 'auxiliary' | 'modeUnitary' | 'signalOutputMode'
    > & { readonly id: string }
  >;
  readonly maximumMeanTraceDistance: Fraction;
  readonly maximumWorstInputTraceDistance: Fraction;
  readonly maximumIndependentNetworkWorkPerCandidate: number;
  readonly maximumAggregateWork: number;
}
/** Lower-bound screening only: certify impossibility at a requested cap
 * when a valid lower bound exceeds it. A surviving candidate is not an
 * admission, feasibility result, upper error bound, or hardware plan. */
export function screenPassiveFockEncodingObstructionMenu(
  input: PassiveFockEncodingObstructionMenuRequest,
) {
  const r = structuredClone(input),
    c = r.common,
    scope = 'finite-passive-Fock-lower-bound-only-encoding-menu-screen' as const,
    n = r.candidates.length;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 64) ||
    new Set(r.candidates.map((x) => x.id)).size !== n ||
    r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    !safe(c.maximumSourceWork, 1, 100000000) ||
    !safe(c.maximumAggregateIndependentSourceWork, 1, 1000000000) ||
    !safe(c.maximumNetworkWork, 1, 10000000) ||
    !safe(r.maximumIndependentNetworkWorkPerCandidate, 1, 10000000) ||
    !safe(r.maximumAggregateWork, 1, 100000000000) ||
    n *
      (c.maximumSourceWork +
        c.maximumAggregateIndependentSourceWork +
        c.maximumNetworkWork +
        r.maximumIndependentNetworkWorkPerCandidate) >
      r.maximumAggregateWork
  )
    throw new RangeError('Invalid full passive Fock lower-bound screen work caps');
  const a = boundedComplexRational(c.maxRationalBits),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    meanCap = f(r.maximumMeanTraceDistance),
    worstCap = f(r.maximumWorstInputTraceDistance);
  if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
    throw new RangeError('Trace-distance caps must be within zero and one');
  const proofs = [],
    rows = [];
  for (const x of r.candidates) {
    const request = {
        ...c,
        bits: x.bits,
        auxiliary: x.auxiliary,
        modeUnitary: x.modeUnitary,
        signalOutputMode: x.signalOutputMode,
      },
      proof = certifyFinitePassiveFockCumulantObstruction(request),
      replay = verifyFinitePassiveFockCumulantObstruction(
        request,
        proof,
        r.maximumIndependentNetworkWorkPerCandidate,
      );
    proofs.push({ id: x.id, proof, replay });
    if (!replay.certificate) {
      rows.push({
        id: x.id,
        classification: 'proof-withheld' as const,
        meanTraceDistanceLowerBound: null,
        worstInputTraceDistanceLowerBound: null,
        verifiedUpperBound: null,
      });
      continue;
    }
    const e = replay.certificate,
      face = f(e.networkIndependentWorstFaceMeanTraceDistanceLowerBound),
      mean = f(e.meanTraceDistanceLowerBound),
      worst = f(e.worstInputTraceDistanceLowerBound),
      faceGlobal = a.scale(face, 4n, BigInt(2 ** x.bits.length));
    const commonMean = a.sub(mean, faceGlobal).n >= 0n ? mean : faceGlobal,
      commonWorst = a.sub(worst, face).n >= 0n ? worst : face;
    const excluded = a.sub(commonMean, meanCap).n > 0n || a.sub(commonWorst, worstCap).n > 0n;
    rows.push({
      id: x.id,
      classification: excluded
        ? ('certified-excluded-by-lower-bound' as const)
        : ('not-excluded-by-tested-lower-bounds' as const),
      meanTraceDistanceLowerBound: serializeSignedRational(commonMean),
      worstInputTraceDistanceLowerBound: serializeSignedRational(commonWorst),
      verifiedUpperBound: null,
    });
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, rows]))
    .digest('hex');
  return {
    status: 'screened-declared-passive-Fock-encoding-obstructions' as const,
    scope,
    certificate: {
      proofs,
      rows,
      artifactDigest,
      admissionEstablished: false as const,
      actualTraceDistanceUpperBoundEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
