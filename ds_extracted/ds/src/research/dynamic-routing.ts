/** Evidence checks for mapping dynamic control-flow boundaries. */

export interface DynamicPathMappingEntry {
  readonly logical: string;
  readonly physical: string;
}

export interface DynamicPathMapping {
  readonly pathId: string;
  readonly mapping: readonly DynamicPathMappingEntry[];
}

export interface ControlFlowBoundary {
  readonly boundaryId: string;
  /** Paths that can reach this merge/loop-entry boundary. */
  readonly incomingPathIds: readonly string[];
}

export interface ControlFlowReconciliationValidation {
  readonly valid: boolean;
  readonly reasons: readonly string[];
  readonly mismatchedBoundaries: readonly string[];
}

function mappingForPath(path: DynamicPathMapping): Map<string, string> {
  if (!path.pathId) throw new RangeError('Dynamic path IDs must be nonempty');
  const result = new Map<string, string>();
  const physicalOwners = new Set<string>();
  for (const entry of path.mapping) {
    if (!entry.logical || !entry.physical) {
      throw new RangeError('Dynamic path mappings must use nonempty labels');
    }
    if (result.has(entry.logical)) {
      throw new RangeError('Dynamic path mappings must use unique logical labels');
    }
    if (physicalOwners.has(entry.physical)) {
      throw new RangeError('Dynamic path mappings must be injective over physical labels');
    }
    result.set(entry.logical, entry.physical);
    physicalOwners.add(entry.physical);
  }
  return result;
}

/**
 * Check that every dynamic control-flow merge sees the same logical-to-physical
 * layout on all incoming paths. This is a reconciliation certificate, not a
 * mapper or a proof that a chosen layout is optimal.
 */
export function validateControlFlowReconciliation(
  paths: readonly DynamicPathMapping[],
  boundaries: readonly ControlFlowBoundary[],
): ControlFlowReconciliationValidation {
  const pathMappings = new Map<string, Map<string, string>>();
  for (const path of paths) {
    if (pathMappings.has(path.pathId)) throw new RangeError('Dynamic path IDs must be unique');
    pathMappings.set(path.pathId, mappingForPath(path));
  }
  const seenBoundaries = new Set<string>();
  const reasons: string[] = [];
  const mismatchedBoundaries: string[] = [];
  for (const boundary of boundaries) {
    if (!boundary.boundaryId) throw new RangeError('Control-flow boundary IDs must be nonempty');
    if (seenBoundaries.has(boundary.boundaryId)) {
      throw new RangeError('Control-flow boundary IDs must be unique');
    }
    seenBoundaries.add(boundary.boundaryId);
    if (boundary.incomingPathIds.length === 0) {
      reasons.push(`empty-incoming-paths:${boundary.boundaryId}`);
      continue;
    }
    const incoming = boundary.incomingPathIds.map((pathId) => pathMappings.get(pathId));
    if (incoming.some((mapping) => mapping === undefined)) {
      reasons.push(`unknown-incoming-path:${boundary.boundaryId}`);
      continue;
    }
    const resolvedIncoming = incoming as Array<Map<string, string>>;
    const reference = resolvedIncoming[0]!;
    const mismatch = resolvedIncoming.some(
      (mapping) =>
        mapping.size !== reference.size ||
        [...reference].some(([logical, physical]) => mapping.get(logical) !== physical),
    );
    if (mismatch) mismatchedBoundaries.push(boundary.boundaryId);
  }
  if (mismatchedBoundaries.length > 0) reasons.push('unreconciled-boundary-layout');
  return {
    valid: reasons.length === 0,
    reasons: [...new Set(reasons)],
    mismatchedBoundaries,
  };
}
