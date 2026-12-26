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
  validateQuantumProvenance,
  type QuantumProvenanceComparison,
  type QuantumProvenanceRecord,
} from './quantum-provenance.js';

export interface CompilerResourceStage {
  readonly name: string;
  readonly provenance: QuantumProvenanceRecord;
  readonly cost: FaultTolerantCostProfile;
}

export interface FaultTolerantResourceLedger {
  readonly stages: readonly CompilerResourceStage[];
  readonly finalCost: FaultTolerantCostProfile;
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
  /** right.finalCost - left.finalCost; null when provenance is incompatible. */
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
  const frozenStages = stages.map((stage) => ({
    name: stage.name,
    provenance: { ...stage.provenance },
    cost: { ...stage.cost },
  }));
  return {
    stages: frozenStages,
    finalCost: { ...frozenStages[frozenStages.length - 1]!.cost },
    provenance: { ...first.provenance },
  };
}

/** Compare final compiler-derived resource snapshots under the provenance gate. */
export function compareFaultTolerantResourceLedgers(
  left: FaultTolerantResourceLedger,
  right: FaultTolerantResourceLedger,
): FaultTolerantLedgerComparison {
  const provenance = compareQuantumProvenance(left.provenance, right.provenance);
  if (!provenance.comparable) return { ...provenance, deltas: null };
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
  const deltas = Object.fromEntries(
    metrics.map((metric) => [metric, right.finalCost[metric] - left.finalCost[metric]]),
  ) as Partial<Record<FaultTolerantResourceMetric, number>>;
  return { ...provenance, deltas };
}
