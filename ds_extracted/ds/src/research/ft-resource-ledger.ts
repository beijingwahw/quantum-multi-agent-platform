/**
 * Compiler-visible FT resource ledger.
 *
 * Resource estimates are only comparable when the compiler artifacts describe
 * the same program, target, gate basis, and evidence origin. This keeps a
 * platform-aware lowering pipeline auditable without claiming that a ledger
 * is a logical-error simulation or a quantum-advantage proof.
 */
import type { FaultTolerantCostProfile } from '../core/ft-cost-gate.js';
import { validateFaultTolerantCostProfile } from '../core/ft-cost-gate.js';
import {
  compareQuantumProvenance,
  compareQuantumArtifactIdentity,
  validateQuantumProvenance,
  type QuantumProvenanceComparison,
  type QuantumProvenanceRecord,
} from './quantum-provenance.js';

export interface CompilerResourceStage {
  readonly name: string;
  /** Canonical measurement scope; defaults to the exact stage name. */
  readonly measurementScope?: string;
  readonly provenance: QuantumProvenanceRecord;
  readonly cost: FaultTolerantCostProfile;
}

export interface FaultTolerantResourceLedger {
  readonly stages: readonly CompilerResourceStage[];
  readonly finalCost: FaultTolerantCostProfile;
  /** Initial-stage lineage; final-stage comparisons use the last stage itself. */
  readonly provenance: QuantumProvenanceRecord;
}

export type FaultTolerantResourceMetric =
  | 'logicalQubits'
  | 'physicalQubits'
  | 'tGates'
  | 'physicalTwoQubitGates'
  | 'qecCycles'
  | 'rusAttempts'
  | 'postselectionDiscardRate'
  | 'successProbability';

export interface FaultTolerantLedgerComparison extends QuantumProvenanceComparison {
  /** right.finalCost - left.finalCost; null when provenance or measurement scope is incompatible. */
  readonly deltas: Readonly<Partial<Record<FaultTolerantResourceMetric, number>>> | null;
}

function requireStageName(name: string): void {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new RangeError('FT resource stage requires a nonempty name');
  }
}

/** Build an immutable, provenance-checked ledger from compiler lowering stages. */
export function buildFaultTolerantResourceLedger(
  stages: readonly CompilerResourceStage[],
): FaultTolerantResourceLedger {
  if (stages.length === 0) throw new RangeError('FT resource ledger requires at least one stage');
  const names = new Set<string>();
  const first = stages[0]!;
  validateQuantumProvenance(first.provenance);
  validateFaultTolerantCostProfile(first.cost);
  for (const stage of stages) {
    requireStageName(stage.name);
    if (stage.measurementScope !== undefined) requireStageName(stage.measurementScope);
    if (names.has(stage.name)) throw new RangeError(`Duplicate FT resource stage: ${stage.name}`);
    names.add(stage.name);
    validateQuantumProvenance(stage.provenance);
    validateFaultTolerantCostProfile(stage.cost);
    const provenance = compareQuantumProvenance(first.provenance, stage.provenance);
    if (!provenance.comparable) {
      throw new RangeError(
        `FT resource stage provenance mismatch: ${provenance.mismatches.join(',')}`,
      );
    }
  }
  const frozenStages = Object.freeze(
    stages.map((stage) =>
      Object.freeze({
        name: stage.name,
        measurementScope: stage.measurementScope ?? stage.name,
        provenance: Object.freeze({ ...stage.provenance }),
        cost: Object.freeze({ ...stage.cost }),
      }),
    ),
  );
  return Object.freeze({
    stages: frozenStages,
    finalCost: frozenStages[frozenStages.length - 1]!.cost,
    provenance: frozenStages[0]!.provenance,
  });
}

const metrics: readonly FaultTolerantResourceMetric[] = [
  'logicalQubits',
  'physicalQubits',
  'tGates',
  'physicalTwoQubitGates',
  'qecCycles',
  'rusAttempts',
  'postselectionDiscardRate',
  'successProbability',
];

/** Validate caller-provided ledger snapshots as well as ledgers returned by the builder. */
function verifiedFinalStage(ledger: FaultTolerantResourceLedger): CompilerResourceStage {
  const validated = buildFaultTolerantResourceLedger(ledger.stages);
  validateFaultTolerantCostProfile(ledger.finalCost);
  if (metrics.some((metric) => ledger.finalCost[metric] !== validated.finalCost[metric])) {
    throw new RangeError('FT resource ledger final cost does not match final stage');
  }
  if (!compareQuantumArtifactIdentity(ledger.provenance, validated.provenance).comparable) {
    throw new RangeError('FT resource ledger lineage does not match initial stage');
  }
  return validated.stages[validated.stages.length - 1]!;
}

/** Compare final compiler-derived resource snapshots under the provenance gate. */
export function compareFaultTolerantResourceLedgers(
  left: FaultTolerantResourceLedger,
  right: FaultTolerantResourceLedger,
): FaultTolerantLedgerComparison {
  const leftFinal = verifiedFinalStage(left);
  const rightFinal = verifiedFinalStage(right);
  const provenance = compareQuantumProvenance(leftFinal.provenance, rightFinal.provenance);
  const mismatches = [...provenance.mismatches];
  if (
    (leftFinal.measurementScope ?? leftFinal.name) !==
    (rightFinal.measurementScope ?? rightFinal.name)
  ) {
    mismatches.push('measurement-scope');
  }
  if (mismatches.length > 0) return { comparable: false, mismatches, deltas: null };
  const deltas = Object.fromEntries(
    metrics.map((metric) => [metric, rightFinal.cost[metric] - leftFinal.cost[metric]]),
  ) as Partial<Record<FaultTolerantResourceMetric, number>>;
  return { comparable: true, mismatches, deltas };
}
