import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyFinitePassiveFockSignalFidelity } from '../../research/finite-passive-fock-signal-fidelity-replay.js';
import type {
  PassiveFockPureSignalFidelityMenuRequest,
  selectPassiveFockPureSignalFidelityMenu,
} from './passive-fock-pure-signal-fidelity-menu.js';
export type PassiveFockPureSignalFidelityMenuReport = ReturnType<
  typeof selectPassiveFockPureSignalFidelityMenu
>;
export function verifyPassiveFockPureSignalFidelityMenu(
  input: PassiveFockPureSignalFidelityMenuRequest,
  claimed: PassiveFockPureSignalFidelityMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    q = p.certificate,
    c = r.common,
    m = c.model,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (Object.is(q, null)) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      n = r.candidates.length;
    if (
      !safe(n, 1, 32) ||
      q.proofs.length !== n ||
      new Set(r.candidates.map((x) => x.id)).size !== n ||
      r.candidates.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          !safe(x.declaredPreparationTicks, 0, Number.MAX_SAFE_INTEGER),
      ) ||
      !safe(r.maximumPreparationTicks, 0, Number.MAX_SAFE_INTEGER) ||
      !safe(r.maximumIndependentExpansionWorkPerCandidate, 1, 10000000) ||
      !safe(r.maximumAggregateDeclaredWork, 1, 100000000000) ||
      !safe(m.maximumSourceWork, 1, 100000000) ||
      !safe(m.maximumAggregateIndependentSourceWork, 1, 1000000000) ||
      !safe(m.maximumNetworkWork, 1, 10000000) ||
      !safe(c.maximumIndependentCumulantNetworkWork, 1, 10000000) ||
      !safe(c.maximumExpansionWork, 1, 10000000) ||
      n *
        (m.maximumSourceWork +
          m.maximumAggregateIndependentSourceWork +
          m.maximumNetworkWork +
          c.maximumIndependentCumulantNetworkWork +
          c.maximumExpansionWork +
          r.maximumIndependentExpansionWorkPerCandidate) >
        r.maximumAggregateDeclaredWork
    )
      return mismatch('Original complete finite-model candidate caps or manifest invalid');
    const a = boundedComplexRational(m.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      meanCap = f(c.maximumMeanTraceDistance),
      worstCap = f(c.maximumWorstInputTraceDistance);
    if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
      return mismatch('Original trace-distance caps invalid');
    const rows = [];
    for (const [i, x] of r.candidates.entries()) {
      const evidence = q.proofs[i]!;
      if (evidence.id !== x.id) return mismatch('Original candidate identity mismatch');
      if (x.declaredPreparationTicks > r.maximumPreparationTicks) {
        if (!Object.is(evidence.proof, null) || !Object.is(evidence.replay, null))
          return mismatch('Original preparation-cap rejection has unexpected evidence');
        rows.push({
          id: x.id,
          declaredPreparationTicks: x.declaredPreparationTicks,
          classification: 'declared-preparation-cap-exceeded',
          meanTraceDistanceUpperBoundSquared: null,
          worstTraceDistanceUpperBoundSquared: null,
        });
        continue;
      }
      if (evidence.proof === null || Object.is(evidence.replay, null))
        return mismatch('Original non-cost-rejected candidate misses fidelity evidence');
      const request = {
          ...c,
          model: {
            ...m,
            bits: x.bits,
            auxiliary: x.auxiliary,
            modeUnitary: x.modeUnitary,
            signalOutputMode: x.signalOutputMode,
          },
        },
        replay = verifyFinitePassiveFockSignalFidelity(
          request,
          evidence.proof,
          r.maximumIndependentExpansionWorkPerCandidate,
        );
      if (JSON.stringify(replay) !== JSON.stringify(evidence.replay))
        return mismatch('Original finite-model fidelity replay mismatch');
      if (!replay.certificate) {
        rows.push({
          id: x.id,
          declaredPreparationTicks: x.declaredPreparationTicks,
          classification: 'independent-ideal-fidelity-proof-withheld',
          meanTraceDistanceUpperBoundSquared: null,
          worstTraceDistanceUpperBoundSquared: null,
        });
        continue;
      }
      const mean = f(replay.certificate.meanTraceDistanceUpperBoundSquared),
        worst = f(replay.certificate.worstTraceDistanceUpperBoundSquared);
      const classification =
        a.sub(mean, a.mul(meanCap, meanCap)).n <= 0n &&
        a.sub(worst, a.mul(worstCap, worstCap)).n <= 0n
          ? 'verified-ideal-model-upper-caps-met'
          : a.sub(mean, meanCap).n > 0n || a.sub(worst, worstCap).n > 0n
            ? 'certified-ideal-model-lower-cap-violated'
            : 'not-established-by-finite-upper-bound';
      rows.push({
        id: x.id,
        declaredPreparationTicks: x.declaredPreparationTicks,
        classification,
        meanTraceDistanceUpperBoundSquared: serializeSignedRational(mean),
        worstTraceDistanceUpperBoundSquared: serializeSignedRational(worst),
      });
    }
    const selectedId =
      rows
        .map((row, i) => ({ row, i }))
        .filter((x) => x.row.classification === 'verified-ideal-model-upper-caps-met')
        .sort(
          (a, b) => a.row.declaredPreparationTicks - b.row.declaredPreparationTicks || a.i - b.i,
        )[0]?.row.id ?? null;
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, q.proofs, rows, selectedId]))
      .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-passive-Fock-pure-signal-fidelity-menu') ||
      !Object.is(p.scope, 'finite-ideal-passive-Fock-pure-signal-upper-cap-verified-menu') ||
      JSON.stringify([
        q.rows,
        q.selectedId,
        q.artifactDigest,
        q.minimumDeclaredCostAmongUpperCertifiedCandidatesEstablished,
        q.globalFeasibilityOrMinimumEstablished,
        q.hardwareExecuted,
      ]) !== JSON.stringify([rows, selectedId, artifactDigest, selectedId !== null, false, false])
    )
      return mismatch('Original upper-certified-only finite menu ranking or scope differs');
    return {
      status: 'verified-passive-Fock-pure-signal-fidelity-menu-replay' as const,
      certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
