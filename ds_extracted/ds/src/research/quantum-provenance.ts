/** Evidence-aware provenance contract for cross-compiler quantum comparisons. */
export type QuantumEvidenceOrigin = 'measured' | 'simulated' | 'synthetic';

export interface QuantumProvenanceRecord {
  readonly programDigest: string;
  readonly compilerName: string;
  readonly compilerVersion: string;
  readonly targetId: string;
  readonly gateBasis: string;
  readonly generatedAt: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly executionId?: string;
}

export interface QuantumProvenanceComparison {
  readonly comparable: boolean;
  readonly mismatches: readonly string[];
}

const origins = new Set<QuantumEvidenceOrigin>(['measured', 'simulated', 'synthetic']);

function requireText(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new RangeError(`Quantum provenance requires nonempty ${field}`);
  }
}

/** Reject malformed provenance before an artifact can enter an evidence table. */
export function validateQuantumProvenance(record: QuantumProvenanceRecord): void {
  for (const [value, field] of [
    [record.programDigest, 'programDigest'],
    [record.compilerName, 'compilerName'],
    [record.compilerVersion, 'compilerVersion'],
    [record.targetId, 'targetId'],
    [record.gateBasis, 'gateBasis'],
    [record.generatedAt, 'generatedAt'],
  ] as const) {
    requireText(value, field);
  }
  if (!Number.isFinite(Date.parse(record.generatedAt))) {
    throw new RangeError('Quantum provenance generatedAt must be an ISO timestamp');
  }
  if (!origins.has(record.evidenceOrigin)) {
    throw new RangeError(`Unknown quantum evidence origin: ${record.evidenceOrigin}`);
  }
  if (record.executionId !== undefined) requireText(record.executionId, 'executionId');
}

/**
 * Compare artifacts only when their program, target, basis, and evidence
 * origin agree. A compiler name/version is intentionally allowed to differ.
 */
export function compareQuantumProvenance(
  left: QuantumProvenanceRecord,
  right: QuantumProvenanceRecord,
): QuantumProvenanceComparison {
  validateQuantumProvenance(left);
  validateQuantumProvenance(right);
  const checks: Array<[boolean, string]> = [
    [left.programDigest === right.programDigest, 'program-digest'],
    [left.targetId === right.targetId, 'target'],
    [left.gateBasis === right.gateBasis, 'gate-basis'],
    [left.evidenceOrigin === right.evidenceOrigin, 'evidence-origin'],
  ];
  const mismatches = checks.filter(([ok]) => !ok).map(([, label]) => label);
  return { comparable: mismatches.length === 0, mismatches };
}
