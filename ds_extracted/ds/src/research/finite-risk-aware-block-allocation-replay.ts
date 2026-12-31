import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { verifyFiniteDependenceRobustCollapseBound } from './finite-dependence-robust-collapse-replay.js';
import type {
  optimizeFiniteRiskAwareBlockAllocation,
  FiniteRiskAwareBlockAllocationRequest,
} from './finite-risk-aware-block-allocation.js';
export type FiniteRiskAwareBlockAllocationReport = ReturnType<
  typeof optimizeFiniteRiskAwareBlockAllocation
>;
/** Independent mixed-radix census of every option tuple, using a common
 * rational denominator for risk and error sums. Replays local robust
 * marginal bounds and recomputes capacities, objective and tie-break. */
export function verifyFiniteRiskAwareBlockAllocation(
  input: FiniteRiskAwareBlockAllocationRequest,
  claimed: FiniteRiskAwareBlockAllocationReport,
  maxReplayCombinations: number,
  maxSubsetsPerOption: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.logicalQubits,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.maxCombinations, 1, 65536) ||
    !safe(maxReplayCombinations, 1, 65536) ||
    !safe(maxSubsetsPerOption, 1, 65536) ||
    !safe(r.processors.length, 1, 16) ||
    !safe(r.blocks.length, 1, n)
  )
    throw new RangeError('Invalid finite allocation replay bounds');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    caps = new Map(r.processors.map((x) => [x.id, x.capacity])),
    flat = r.blocks.flatMap((x) => x.qubits).sort((a, x) => a - x),
    containment =
      r.blocks.reduce((s, x) => s + x.collapseThreshold - 1, 0) < r.circuitCollapseThreshold,
    combinations = r.blocks.reduce((z, x) => z * BigInt(x.options.length), 1n),
    f = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, b);
  if (
    caps.size !== r.processors.length ||
    r.processors.some(
      (x) => typeof x.id !== 'string' || !x.id.trim() || !safe(x.capacity, 1, 1_000_000_000),
    ) ||
    flat.length !== n ||
    flat.some((x, i) => x !== i) ||
    new Set(r.blocks.map((x) => x.id)).size !== r.blocks.length ||
    r.blocks.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.collapseThreshold, 1, x.qubits.length) ||
        !safe(x.options.length, 1, 32),
    )
  )
    throw new RangeError('Invalid allocation replay partition or processor capacity');
  if (!containment) return mismatch('integer collapse containment mismatch');
  if (combinations > BigInt(r.maxCombinations) || combinations > BigInt(maxReplayCombinations))
    return { status: 'allocation-replay-combination-budget-exhausted' as const, certificate: null };
  if (c.localProofs.length !== r.blocks.length) return mismatch('missing local option proof menu');
  type Option = {
    id: string;
    processorId: string;
    footprint: number;
    risk: ExactProbability;
    error: ExactProbability;
  };
  const menus: Option[][] = [];
  try {
    for (const [i, block] of r.blocks.entries()) {
      const options = [...block.options].sort((a, x) => (a.id < x.id ? -1 : a.id > x.id ? 1 : 0)),
        proofs = c.localProofs[i]!;
      if (
        proofs.length !== options.length ||
        new Set(options.map((x) => x.id)).size !== options.length
      )
        return mismatch('invalid option proof count');
      const row: Option[] = [];
      for (const [j, opt] of options.entries()) {
        if (
          typeof opt.id !== 'string' ||
          !opt.id.trim() ||
          !caps.has(opt.processorId) ||
          !safe(opt.distance, 1, 128) ||
          opt.qubitFailureUpperBounds.length !== block.qubits.length
        )
          throw new RangeError('Invalid replay option');
        const proof = proofs[j]!,
          footprint = (block.qubits.length + 1) * opt.distance ** 2,
          v = verifyFiniteDependenceRobustCollapseBound(
            {
              qubitFailureUpperBounds: opt.qubitFailureUpperBounds,
              collapseThreshold: block.collapseThreshold,
              maxIntegerBits: b,
            },
            proof.proof,
            maxSubsetsPerOption,
          );
        if (!v.certificate)
          return { status: 'allocation-local-option-replay-withheld' as const, certificate: null };
        if (proof.optionId !== opt.id || proof.footprint !== footprint)
          return mismatch('option identity or footprint mismatch');
        row.push({
          id: opt.id,
          processorId: opt.processorId,
          footprint,
          risk: f(v.certificate.robustBound),
          error: f(opt.aggregateErrorUpperBound),
        });
      }
      menus.push(row);
    }
    const gcd = (a: bigint, d: bigint) => {
        while (d !== 0n) {
          const t = a % d;
          a = d;
          d = t;
        }
        return a;
      },
      denom = menus.flat().reduce((d, x) => {
        const u = (d / gcd(d, x.error.q)) * x.error.q;
        return (u / gcd(u, x.risk.q)) * x.risk.q;
      }, 1n),
      riskTarget = f(r.circuitRiskBudget),
      errorTarget = f(r.aggregateErrorBudget);
    if (denom.toString(2).length > b)
      return { status: 'allocation-replay-integer-budget-exhausted' as const, certificate: null };
    let selected: null | NonNullable<typeof c.selected> = null,
      feasible = 0;
    for (let i = 0; i < Number(combinations); i++) {
      let j = i;
      const tuple: Option[] = [];
      for (let k = menus.length - 1; k >= 0; k--) {
        const row = menus[k]!;
        tuple.unshift(row[j % row.length]!);
        j = Math.floor(j / row.length);
      }
      const loads = r.processors.map((x) => ({
          processorId: x.id,
          physicalQubits: tuple
            .filter((y) => y.processorId === x.id)
            .reduce((s, y) => s + y.footprint, 0),
        })),
        cost = loads.reduce((s, x) => s + x.physicalQubits, 0),
        risk = tuple.reduce((s, x) => s + x.risk.p * (denom / x.risk.q), 0n),
        error = tuple.reduce((s, x) => s + x.error.p * (denom / x.error.q), 0n);
      if (
        loads.some((x) => x.physicalQubits > caps.get(x.processorId)!) ||
        risk * riskTarget.q > riskTarget.p * denom ||
        error * errorTarget.q > errorTarget.p * denom
      )
        continue;
      feasible++;
      if (selected !== null && cost >= selected.physicalQubits) continue;
      selected = {
        optionIds: tuple.map((x) => x.id),
        physicalQubits: cost,
        loads,
        aggregateError: serializeExactProbability(exactProbability(error, denom, b)),
        collapseUnionBound: serializeExactProbability(exactProbability(risk, denom, b)),
      };
    }
    const digest = createHash('sha256')
      .update(JSON.stringify([r, c.localProofs, selected, Number(combinations), feasible]))
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.combinationsEvaluated,
        c.feasibleCombinations,
        c.selected,
        c.fixedPartitionAndDeclaredOptionMenuOnly,
        c.arbitraryFailureDependenceCovered,
        c.realHardwareErrorModelEstablished,
      ]) !== JSON.stringify([digest, Number(combinations), feasible, selected, true, true, false])
    )
      return mismatch('allocation census or selection mismatch');
    return {
      status: 'verified-exact-risk-aware-block-allocation-menu' as const,
      certificate: {
        modelDigest: digest,
        combinationsEvaluated: Number(combinations),
        feasibleCombinations: feasible,
        selected,
        arbitraryFailureDependenceCovered: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return { status: 'allocation-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
