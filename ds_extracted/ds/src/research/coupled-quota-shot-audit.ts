import { createHash } from 'node:crypto';
import { isValidAssignment } from '../core/quantum-optimizer.js';
import {
  snapshotAssignmentProblem,
  exactQpuWelfareModel,
} from '../core/qpu/exact-assignment-welfare.js';
import { hardQuadraticAssignmentDigest } from './hard-quadratic-assignment-bound.js';
import {
  optimizeCoupledColoredAssignmentQuotas,
  type CoupledColoredAssignmentQuotaRequest,
} from './coupled-colored-assignment-quota.js';

export interface CoupledQuotaShotArtifact {
  readonly targetDigest: string;
  readonly executionId: string;
  readonly evidenceOrigin: 'simulated' | 'synthetic' | 'measured';
  /** Coordinate 0 is the first character; no repair or postselection. */
  readonly outcomes: ReadonlyArray<{ readonly bits: string; readonly count: number }>;
}

/** Bind the hard objective and explicit quota semantics to a finite verified
 * target, with no claim about the execution origin or quantum advantage. */
export function certifyCoupledQuotaShotTarget(input: CoupledColoredAssignmentQuotaRequest) {
  const r = structuredClone(input);
  const reference = optimizeCoupledColoredAssignmentQuotas(r);
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        basis: 'coupled-hard-quota-lexicographic-v1',
        problem: hardQuadraticAssignmentDigest(r.problem),
        objective: r.objective,
        quotas: r.quotas.map((q) => [q.color, q.minimumUnits]),
        labels: r.labels.map((row) => row.map((e) => (e === null ? null : [e.color, e.units]))),
      }),
    )
    .digest('hex');
  return { targetDigest: digest, reference, quantumAdvantageClaimAllowed: false as const };
}

/** Evaluate the complete declared raw histogram against the exact finite
 * target: hard infeasibility, quota deficit and welfare remain separate.
 * Strict quota impossibility or an unfinished reference withholds success. */
export function auditCoupledQuotaShots(
  input: CoupledColoredAssignmentQuotaRequest,
  a: CoupledQuotaShotArtifact,
) {
  const r = structuredClone(input);
  const target = certifyCoupledQuotaShotTarget(r),
    p = snapshotAssignmentProblem(r.problem);
  const m = p.taskIds.length,
    n = p.agentIds.length;
  const origin: unknown = a.evidenceOrigin;
  const winner = target.reference.assignment;
  if (
    winner === null ||
    a.targetDigest !== target.targetDigest ||
    typeof a.executionId !== 'string' ||
    !a.executionId.trim() ||
    (origin !== 'measured' && origin !== 'synthetic' && origin !== 'simulated') ||
    a.outcomes.length < 1 ||
    a.outcomes.length * (m * n + p.couplings.size + r.quotas.length + 1) > 5000000
  )
    throw new RangeError('Invalid or unproved coupled quota shot target');
  const model = exactQpuWelfareModel(p),
    optimum = BigInt(winner.welfareNumerator);
  const color = new Map(r.quotas.map((q, i) => [q.color, i]));
  const seen = new Set<string>();
  let total = 0,
    hard = 0,
    strict = 0,
    minimumDeficit = 0,
    optimal = 0;
  let bestObservedDeficit: number | null = null;
  for (const row of a.outcomes) {
    if (
      typeof row.bits !== 'string' ||
      row.bits.length !== m * n ||
      !/^[01]+$/.test(row.bits) ||
      seen.has(row.bits) ||
      !Number.isSafeInteger(row.count) ||
      row.count < 0 ||
      !Number.isSafeInteger(total + row.count)
    )
      throw new RangeError('Malformed or duplicate coupled quota shot histogram');
    seen.add(row.bits);
    total += row.count;
    if (row.count === 0) continue;
    const assignment = Array.from({ length: m }, (_, t) => {
      let selected = -1;
      for (let c = 0; c < n; c++)
        if (row.bits[t * n + c] === '1') {
          if (selected !== -1) return -1;
          selected = c;
        }
      return selected;
    });
    if (!isValidAssignment(p, assignment)) continue;
    hard += row.count;
    const counts = Array<number>(r.quotas.length).fill(0);
    for (const [t, c] of assignment.entries()) {
      const e = r.labels[t]![c];
      if (e) counts[color.get(e.color)!]! += e.units;
    }
    const d = r.quotas.reduce((s, q, i) => s + Math.max(0, q.minimumUnits - counts[i]!), 0),
      w = model.score(assignment);
    if (d < winner.totalDeficitUnits || (d === winner.totalDeficitUnits && w > optimum))
      throw new Error('Shot witness contradicts exact coupled quota census');
    bestObservedDeficit = bestObservedDeficit === null ? d : Math.min(bestObservedDeficit, d);
    if (d === 0) strict += row.count;
    if (d === winner.totalDeficitUnits) {
      minimumDeficit += row.count;
      if (w === optimum) optimal += row.count;
    }
  }
  if (total === 0) throw new RangeError('Empty coupled quota shot population');
  return {
    targetDigest: target.targetDigest,
    executionId: a.executionId,
    declaredEvidenceOrigin: a.evidenceOrigin,
    shots: total,
    hardFeasibleShots: hard,
    strictQuotaShots: strict,
    minimumDeficitShots: minimumDeficit,
    exactOptimalShots: optimal,
    bestObservedDeficit,
    empiricalExactOptimalFraction: optimal / total,
    scope: 'raw-declared-histogram-no-repair-no-authenticated-hardware-origin' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
