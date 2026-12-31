import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyFinitePassiveFockCumulantObstruction } from '../../research/finite-passive-fock-cumulant-obstruction-replay.js';
import type {
  PassiveFockEncodingObstructionMenuRequest,
  screenPassiveFockEncodingObstructionMenu,
} from './passive-fock-encoding-obstruction-menu.js';
export type PassiveFockEncodingObstructionMenuReport = ReturnType<
  typeof screenPassiveFockEncodingObstructionMenu
>;
export function verifyPassiveFockEncodingObstructionMenu(
  input: PassiveFockEncodingObstructionMenuRequest,
  claimed: PassiveFockEncodingObstructionMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    q = p.certificate,
    c = r.common,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (Object.is(q, null)) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.candidates.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 64) ||
      q.proofs.length !== n ||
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
      return mismatch('Original full Fock screening population or work caps differ');
    const a = boundedComplexRational(c.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      meanCap = f(r.maximumMeanTraceDistance),
      worstCap = f(r.maximumWorstInputTraceDistance);
    if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
      return mismatch('Original trace cap outside unit interval');
    const rows = [];
    for (const [i, x] of r.candidates.entries()) {
      const evidence = q.proofs[i]!;
      if (evidence.id !== x.id) return mismatch('Original Fock candidate proof identity differs');
      const request = {
          ...c,
          bits: x.bits,
          auxiliary: x.auxiliary,
          modeUnitary: x.modeUnitary,
          signalOutputMode: x.signalOutputMode,
        },
        replay = verifyFinitePassiveFockCumulantObstruction(
          request,
          evidence.proof,
          r.maximumIndependentNetworkWorkPerCandidate,
        );
      if (JSON.stringify(replay) !== JSON.stringify(evidence.replay))
        return mismatch('Original Fock lower-bound replay differs');
      if (!replay.certificate) {
        rows.push({
          id: x.id,
          classification: 'proof-withheld',
          meanTraceDistanceLowerBound: null,
          worstInputTraceDistanceLowerBound: null,
          verifiedUpperBound: null,
        });
        continue;
      }
      const e = replay.certificate,
        face = f(e.networkIndependentWorstFaceMeanTraceDistanceLowerBound),
        globalFace = a.scale(face, 4n, BigInt(2 ** x.bits.length));
      const max = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) =>
        a.sub(x, y).n >= 0n ? x : y;
      const mean = max(f(e.meanTraceDistanceLowerBound), globalFace),
        worst = max(f(e.worstInputTraceDistanceLowerBound), face);
      rows.push({
        id: x.id,
        classification:
          a.sub(mean, meanCap).n > 0n || a.sub(worst, worstCap).n > 0n
            ? 'certified-excluded-by-lower-bound'
            : 'not-excluded-by-tested-lower-bounds',
        meanTraceDistanceLowerBound: serializeSignedRational(mean),
        worstInputTraceDistanceLowerBound: serializeSignedRational(worst),
        verifiedUpperBound: null,
      });
    }
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, q.proofs, rows]))
      .digest('hex');
    if (
      !Object.is(p.status, 'screened-declared-passive-Fock-encoding-obstructions') ||
      !Object.is(p.scope, 'finite-passive-Fock-lower-bound-only-encoding-menu-screen') ||
      JSON.stringify([
        q.rows,
        q.artifactDigest,
        q.admissionEstablished,
        q.actualTraceDistanceUpperBoundEstablished,
        q.hardwareExecuted,
      ]) !== JSON.stringify([rows, artifactDigest, false, false, false])
    )
      return mismatch('Original lower-bound-only screening rows, digest or scope differs');
    return {
      status: 'verified-passive-Fock-encoding-obstruction-menu' as const,
      certificate: {
        rows,
        artifactDigest,
        admissionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
