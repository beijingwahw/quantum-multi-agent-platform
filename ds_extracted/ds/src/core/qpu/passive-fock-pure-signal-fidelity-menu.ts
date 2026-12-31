import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyFinitePassiveFockSignalFidelity,
  type FinitePassiveFockSignalFidelityRequest,
} from '../../research/finite-passive-fock-signal-fidelity.js';
import { verifyFinitePassiveFockSignalFidelity } from '../../research/finite-passive-fock-signal-fidelity-replay.js';
import type { FinitePassiveFockCumulantObstructionRequest } from '../../research/finite-passive-fock-cumulant-obstruction.js';
export interface PassiveFockPureSignalFidelityMenuRequest {
  readonly common: Omit<FinitePassiveFockSignalFidelityRequest, 'model'> & {
    readonly model: Omit<
      FinitePassiveFockCumulantObstructionRequest,
      'bits' | 'auxiliary' | 'modeUnitary' | 'signalOutputMode'
    >;
  };
  readonly candidates: ReadonlyArray<
    Pick<
      FinitePassiveFockCumulantObstructionRequest,
      'bits' | 'auxiliary' | 'modeUnitary' | 'signalOutputMode'
    > & { readonly id: string; readonly declaredPreparationTicks: number }
  >;
  readonly maximumPreparationTicks: number;
  readonly maximumIndependentExpansionWorkPerCandidate: number;
  readonly maximumAggregateDeclaredWork: number;
}
/** Select only among candidates with independently certified finite-model
 * upper trace-distance caps. A failed upper bound is not an impossibility
 * proof unless the independently valid lower bound also exceeds a cap. */
export function selectPassiveFockPureSignalFidelityMenu(
  input: PassiveFockPureSignalFidelityMenuRequest,
) {
  const r = structuredClone(input),
    c = r.common,
    scope = 'finite-ideal-passive-Fock-pure-signal-upper-cap-verified-menu' as const,
    n = r.candidates.length;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    m = c.model;
  if (
    !safe(n, 1, 32) ||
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
    throw new RangeError('Invalid complete finite Fock fidelity menu aggregate budget');
  const a = boundedComplexRational(m.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    meanCap = f(c.maximumMeanTraceDistance),
    worstCap = f(c.maximumWorstInputTraceDistance);
  if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
    throw new RangeError('Original trace cap outside unit interval');
  const proofs = [],
    rows = [];
  let selectedId: string | null = null,
    bestTicks = Infinity;
  for (const x of r.candidates) {
    if (x.declaredPreparationTicks > r.maximumPreparationTicks) {
      proofs.push({ id: x.id, proof: null, replay: null });
      rows.push({
        id: x.id,
        declaredPreparationTicks: x.declaredPreparationTicks,
        classification: 'declared-preparation-cap-exceeded',
        meanTraceDistanceUpperBoundSquared: null,
        worstTraceDistanceUpperBoundSquared: null,
      });
      continue;
    }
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
      proof = certifyFinitePassiveFockSignalFidelity(request),
      replay = verifyFinitePassiveFockSignalFidelity(
        request,
        proof,
        r.maximumIndependentExpansionWorkPerCandidate,
      );
    proofs.push({ id: x.id, proof, replay });
    if (!replay.certificate || !proof.certificate) {
      rows.push({
        id: x.id,
        declaredPreparationTicks: x.declaredPreparationTicks,
        classification: 'independent-ideal-fidelity-proof-withheld',
        meanTraceDistanceUpperBoundSquared: null,
        worstTraceDistanceUpperBoundSquared: null,
      });
      continue;
    }
    const upper = replay.certificate,
      meanLower = f(upper.meanTraceDistanceUpperBoundSquared),
      worstLower = f(upper.worstTraceDistanceUpperBoundSquared);
    // In pure-target trace-distance inequalities, infidelity is both a
    // lower bound and the squared upper bound. Global mean follows by Jensen.
    const classification = upper.allDeclaredUpperCapsMet
      ? 'verified-ideal-model-upper-caps-met'
      : a.sub(meanLower, meanCap).n > 0n || a.sub(worstLower, worstCap).n > 0n
        ? 'certified-ideal-model-lower-cap-violated'
        : 'not-established-by-finite-upper-bound';
    rows.push({
      id: x.id,
      declaredPreparationTicks: x.declaredPreparationTicks,
      classification,
      meanTraceDistanceUpperBoundSquared: serializeSignedRational(meanLower),
      worstTraceDistanceUpperBoundSquared: serializeSignedRational(worstLower),
    });
    if (upper.allDeclaredUpperCapsMet && x.declaredPreparationTicks < bestTicks) {
      selectedId = x.id;
      bestTicks = x.declaredPreparationTicks;
    }
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, rows, selectedId]))
    .digest('hex');
  return {
    status: 'verified-declared-passive-Fock-pure-signal-fidelity-menu' as const,
    scope,
    certificate: {
      proofs,
      rows,
      selectedId,
      artifactDigest,
      minimumDeclaredCostAmongUpperCertifiedCandidatesEstablished: selectedId !== null,
      globalFeasibilityOrMinimumEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
