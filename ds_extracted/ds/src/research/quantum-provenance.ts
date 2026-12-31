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

function isIsoTimestamp(value: string): boolean {
  const matched =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (matched?.[0] !== value || !Number.isFinite(Date.parse(value))) return false;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  const hour = Number(matched[4]);
  const minute = Number(matched[5]);
  const second = Number(matched[6]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= days[month - 1]! &&
    hour < 24 &&
    minute < 60 &&
    second < 60
  );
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
  if (!isIsoTimestamp(record.generatedAt)) {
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

/** Match one artifact's declared identity exactly, unlike cross-compiler comparability. */
export function compareQuantumArtifactIdentity(
  left: QuantumProvenanceRecord,
  right: QuantumProvenanceRecord,
): QuantumProvenanceComparison {
  const comparable = compareQuantumProvenance(left, right);
  const checks: Array<[boolean, string]> = [
    [left.compilerName === right.compilerName, 'compiler-name'],
    [left.compilerVersion === right.compilerVersion, 'compiler-version'],
    [left.generatedAt === right.generatedAt, 'generated-at'],
    [left.executionId === right.executionId, 'execution-id'],
  ];
  const mismatches = [
    ...comparable.mismatches,
    ...checks.filter(([ok]) => !ok).map(([, label]) => label),
  ];
  return { comparable: mismatches.length === 0, mismatches };
}
