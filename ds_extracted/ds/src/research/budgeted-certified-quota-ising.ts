import { createHash } from 'node:crypto';
import {
  optimizeBudgetedVariational,
  type BudgetedVariationalRequest,
  type VariationalObjectiveEvaluator,
} from './budgeted-variational-optimizer.js';
import { prepareCertifiedQuotaIsingSimulator } from './certified-quota-ising-simulator.js';
import type { ExactColoredQuotaQuboRequest } from './exact-colored-quota-qubo.js';

export interface BudgetedCertifiedQuotaIsingRequest extends ExactColoredQuotaQuboRequest {
  readonly layers: number;
  readonly optimizer: Omit<BudgetedVariationalRequest, 'evidenceOrigin'>;
  readonly maxTotalSimulatorWork: number;
}

/** Actual reserved-budget QAOA over the certified strict quota expanded Ising.
 * Prepare one immutable coefficient spectrum and reuse it for every call.
 * Only held-out final simulator outcomes are aggregated as final evidence. */
export async function optimizeCertifiedQuotaIsingBudgeted(
  input: BudgetedCertifiedQuotaIsingRequest,
) {
  const { optimizer, ...q } = input,
    r = structuredClone(q);
  const { signal, ...rawOptimizer } = optimizer,
    cfg = structuredClone(rawOptimizer);
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !safe(r.layers, 1, 16) ||
    cfg.initial.length !== 2 * r.layers ||
    !safe(r.maxTotalSimulatorWork, 1, 100000000) ||
    !safe(cfg.maxEvaluations, 2, 100000) ||
    !safe(cfg.maxShots, 1, 100000000) ||
    !safe(cfg.shotsPerEvaluation, 1, 100000) ||
    !safe(cfg.seed, 0, 0xffffffff)
  )
    throw new RangeError('Invalid bounded budgeted quota simulator request');
  const scope =
    'budgeted-expanded-slack-qaoa-simulator-held-out-evidence-no-hardware-or-advantage' as const;
  if (signal?.aborted)
    return { status: 'aborted' as const, scope, optimizer: null, finalEvidence: null };
  const result = prepareCertifiedQuotaIsingSimulator({
    ...r,
    gamma: cfg.initial.slice(0, r.layers),
    beta: cfg.initial.slice(r.layers),
    seed: cfg.seed,
    shots: cfg.shotsPerEvaluation,
    maxSimulatorWork: Math.min(r.maxTotalSimulatorWork, 20000000),
  });
  if (result.prepared === null)
    return { status: result.status, scope, optimizer: null, finalEvidence: null };
  const prepared = result.prepared;
  const maxCalls = Math.min(cfg.maxEvaluations, Math.floor(cfg.maxShots / cfg.shotsPerEvaluation));
  const reservedWork = maxCalls * prepared.work;
  if (reservedWork > r.maxTotalSimulatorWork)
    return {
      status: 'simulation-work-budget-exhausted' as const,
      scope,
      optimizer: null,
      finalEvidence: null,
    };
  const hist = new Map<string, number>();
  let total = 0,
    hard = 0,
    strict = 0,
    slack = 0,
    optimal = 0,
    ground = 0,
    actualSimulatorCalls = 0;
  const evaluate: VariationalObjectiveEvaluator = (call) => {
    if (call.requestedShots !== cfg.shotsPerEvaluation || call.parameters.length !== 2 * r.layers)
      throw new Error('Budgeted quota simulation call shape mismatch');
    const sampled = prepared.sample(
      call.parameters.slice(0, r.layers),
      call.parameters.slice(r.layers),
      call.seed,
    ).evidence;
    actualSimulatorCalls++;
    if (call.phase === 'validate-final') {
      total += sampled.shots;
      hard += sampled.hardFeasibleShots;
      strict += sampled.strictQuotaShots;
      slack += sampled.slackConsistentShots;
      optimal += sampled.encodedExactOptimalShots;
      ground += sampled.exactRoundedGroundShots;
      for (const row of sampled.outcomes) hist.set(row.bits, (hist.get(row.bits) ?? 0) + row.count);
    }
    return {
      artifactId: sampled.executionId,
      evidenceOrigin: 'simulated',
      outcomes: sampled.normalizedLossOutcomes,
    };
  };
  const report = await optimizeBudgetedVariational(
    { ...cfg, ...(signal === undefined ? {} : { signal }), evidenceOrigin: 'simulated' },
    evaluate,
  );
  const work = {
    reservedWork,
    actualSimulatorCalls,
    chargedUpperWork: actualSimulatorCalls * prepared.work,
  };
  if (report.status !== 'complete' || report.validation === null)
    return { status: report.status, scope, optimizer: report, work, finalEvidence: null };
  const outcomes = [...hist]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([bits, count]) => ({ bits, count }));
  if (
    total !== report.validation.shotsPerArm ||
    outcomes.reduce((s, x) => s + x.count, 0) !== total ||
    actualSimulatorCalls !== report.actualEvaluations ||
    work.chargedUpperWork > reservedWork
  )
    throw new Error('Budgeted quota held-out population or work ledger mismatch');
  const executionId = createHash('sha256')
    .update(
      JSON.stringify({
        basis: 'budgeted-quota-ising-held-out-v1',
        modelDigest: prepared.modelDigest,
        parameters: report.finalParameters,
        records: report.records.filter((x) => x.phase === 'validate-final'),
        outcomes,
      }),
    )
    .digest('hex');
  return {
    status: 'complete' as const,
    scope,
    optimizer: report,
    work,
    finalEvidence: {
      executionId,
      sourceRoundedModelDigest: prepared.modelDigest,
      variables: prepared.variables,
      layers: r.layers,
      normalizationOrderPreserved: prepared.normalizationOrderPreserved,
      shots: total,
      hardFeasibleShots: hard,
      strictQuotaShots: strict,
      slackConsistentShots: slack,
      encodedExactOptimalShots: optimal,
      exactRoundedGroundShots: ground,
      outcomes,
      evidenceOrigin: 'simulated' as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
