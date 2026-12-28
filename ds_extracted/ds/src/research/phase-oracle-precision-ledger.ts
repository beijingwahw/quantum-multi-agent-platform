/** Exact worst-case hybrid-error ledger for a bounded adaptive phase-oracle program. */
import { createHash } from 'node:crypto';
export type PhaseOracleCallKind =
  | 'evolution'
  | 'inverse'
  | 'controlled-evolution'
  | 'controlled-inverse'
  | 'guide'
  | 'guide-inverse';
export interface PhaseOracleCallBudget {
  readonly kind: PhaseOracleCallKind;
  readonly count: number;
  /** Operator-norm error upper numerator per call on the common denominator. */
  readonly errorUnitsPerCall: number;
}
export interface PhaseOracleStage {
  readonly id: string;
  readonly calls: readonly PhaseOracleCallBudget[];
  readonly next: readonly string[];
}
export interface PhaseOraclePrecisionRequest {
  readonly contextId: string;
  readonly programDigest: string;
  readonly branchModel: 'classical-exclusive-paths';
  readonly entry: string;
  readonly errorDenominator: number;
  readonly maxErrorUnits: number;
  readonly maxQueries: number;
  readonly stages: readonly PhaseOracleStage[];
}
export interface PhaseOraclePrecisionReport {
  readonly status: 'within-budget' | 'query-budget' | 'precision-budget' | 'both-budgets';
  readonly contextId: string;
  readonly programDigest: string;
  readonly ledgerDigest: string;
  readonly worstCaseQueries: string;
  readonly worstCaseErrorUnits: string;
  readonly errorDenominator: string;
  readonly maxErrorUnits: string;
  readonly queryWitness: readonly string[];
  readonly precisionWitness: readonly string[];
}
/** The phase-oracle access convention in arXiv:2612.40272v1 §1 counts
 * exact controlled evolution/inverse calls. When replacing each oracle with
 * a certified approximate implementation, telescoping composition bounds
 * each fixed path unitary sequence's operator-norm error by the sum of per-call errors. A path ledger alone is not a proof of the error of a full adaptive measurement instrument or a postselected output. An expected
 * query count does not bound adaptive/restarted paths; the caller must
 * declare a finite acyclic envelope of classically exclusive paths (unroll
 * bounded retries). Do not substitute superposed quantum branch depths for
 * physically executed coherent-query counts. We compute
 * independent maximum query and error paths with exact common-denominator
 * integers, not an average or a physical hardware accuracy proof. */
export function evaluatePhaseOraclePrecision(
  request: PhaseOraclePrecisionRequest,
): PhaseOraclePrecisionReport {
  const { contextId, programDigest, entry, errorDenominator, maxErrorUnits, maxQueries, stages } =
    request;
  const branchModel: unknown = request.branchModel;
  const text = (v: string) => typeof v === 'string' && v.trim().length > 0;
  const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
  if (
    branchModel !== 'classical-exclusive-paths' ||
    !text(contextId) ||
    !text(programDigest) ||
    !text(entry) ||
    !safe(errorDenominator) ||
    errorDenominator === 0 ||
    !safe(maxErrorUnits) ||
    maxErrorUnits > errorDenominator ||
    !safe(maxQueries) ||
    stages.length < 1 ||
    stages.length > 4096
  )
    throw new RangeError('Invalid bounded phase-oracle precision context');
  const allowed = new Set<PhaseOracleCallKind>([
    'evolution',
    'inverse',
    'controlled-evolution',
    'controlled-inverse',
    'guide',
    'guide-inverse',
  ]);
  const byId = new Map<string, PhaseOracleStage>(),
    weights = new Map<string, { queries: bigint; error: bigint }>(),
    indegree = new Map<string, number>();
  let links = 0,
    callGroups = 0;
  for (const stage of stages) {
    if (
      !text(stage.id) ||
      byId.has(stage.id) ||
      stage.calls.length > 4096 ||
      new Set(stage.next).size !== stage.next.length ||
      Array.from(stage.next).some((v) => !text(v))
    )
      throw new RangeError('Invalid or duplicate phase-oracle stage');
    links += stage.next.length;
    callGroups += stage.calls.length;
    if (links > 100000 || callGroups > 100000)
      throw new RangeError('Phase-oracle stage edge/call group limit exceeded');
    let queries = 0n,
      error = 0n;
    for (const c of stage.calls) {
      if (
        !allowed.has(c.kind) ||
        !safe(c.count) ||
        !safe(c.errorUnitsPerCall) ||
        c.errorUnitsPerCall > errorDenominator
      )
        throw new RangeError('Invalid phase-oracle call/error units');
      queries += BigInt(c.count);
      error += BigInt(c.count) * BigInt(c.errorUnitsPerCall);
    }
    byId.set(stage.id, stage);
    weights.set(stage.id, { queries, error });
    indegree.set(stage.id, 0);
  }
  if (!byId.has(entry)) throw new RangeError('Unknown phase-oracle entry');
  for (const stage of stages)
    for (const id of stage.next) {
      if (!byId.has(id)) throw new RangeError('Unknown phase-oracle successor');
      indegree.set(id, indegree.get(id)! + 1);
    }
  // The entry must be the sole root; a remaining cycle or disconnected component
  // cannot silently vanish from a claimed worst-case proof.
  if (indegree.get(entry) !== 0 || [...indegree].some(([id, d]) => id !== entry && d === 0))
    throw new RangeError('Phase-oracle envelope must have one entry and no unreachable root');
  const ready = [entry],
    queryAt = new Map<string, bigint>([[entry, weights.get(entry)!.queries]]),
    errorAt = new Map<string, bigint>([[entry, weights.get(entry)!.error]]);
  const queryParent = new Map<string, string>(),
    errorParent = new Map<string, string>();
  let maxQ = -1n,
    maxE = -1n,
    lastQ = entry,
    lastE = entry;
  for (const id of ready) {
    const q = queryAt.get(id)!,
      e = errorAt.get(id)!;
    if (byId.get(id)!.next.length === 0) {
      if (q > maxQ) {
        maxQ = q;
        lastQ = id;
      }
      if (e > maxE) {
        maxE = e;
        lastE = id;
      }
    }
    for (const to of [...byId.get(id)!.next].sort()) {
      const w = weights.get(to)!,
        q2 = q + w.queries,
        e2 = e + w.error;
      if (!queryAt.has(to) || q2 > queryAt.get(to)!) {
        queryAt.set(to, q2);
        queryParent.set(to, id);
      }
      if (!errorAt.has(to) || e2 > errorAt.get(to)!) {
        errorAt.set(to, e2);
        errorParent.set(to, id);
      }
      const left = indegree.get(to)! - 1;
      indegree.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  if (ready.length !== stages.length)
    throw new RangeError('Phase-oracle envelope contains cycles or unreachable stages');
  function witness(last: string, parents: Map<string, string>): string[] {
    const path = [last];
    for (let p = parents.get(last); p !== undefined; p = parents.get(p)) path.push(p);
    return path.reverse();
  }
  const overQ = maxQ > BigInt(maxQueries),
    overE = maxE > BigInt(maxErrorUnits);
  const ledgerDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        programDigest,
        branchModel,
        entry,
        errorDenominator,
        maxErrorUnits,
        maxQueries,
        stages: [...stages]
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((s) => ({
            id: s.id,
            calls: s.calls.map((c) => ({
              kind: c.kind,
              count: c.count,
              errorUnitsPerCall: c.errorUnitsPerCall,
            })),
            next: [...s.next].sort(),
          })),
      }),
    )
    .digest('hex');
  return {
    contextId,
    programDigest,
    ledgerDigest,
    status:
      overQ && overE
        ? 'both-budgets'
        : overQ
          ? 'query-budget'
          : overE
            ? 'precision-budget'
            : 'within-budget',
    worstCaseQueries: maxQ.toString(),
    worstCaseErrorUnits: maxE.toString(),
    errorDenominator: String(errorDenominator),
    maxErrorUnits: String(maxErrorUnits),
    queryWitness: witness(lastQ, queryParent),
    precisionWitness: witness(lastE, errorParent),
  };
}
