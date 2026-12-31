import { createHash } from 'node:crypto';
import { binaryMaskToRow, parseBinaryRow } from './binary-linear.js';
import {
  synthesizeDirectedCnotHeuristic,
  verifyDirectedCnotHeuristicWitness,
} from './directed-cnot-heuristic.js';
import {
  synthesizeExactCnotDepth,
  verifyCnotDepthWitness,
  type CnotArc,
} from './exact-cnot-depth.js';

/** Narrow recovery of an explicitly identified ancilla-free CNOT region,
 * motivated by verified synthesis availability (arXiv:2610.06142v1).
 * This is not a QASM parser or a verification of the surrounding program. */
export type LinearRegionOperation =
  | {
      readonly id: string;
      readonly kind: 'cnot';
      readonly control: string;
      readonly target: string;
    }
  | { readonly id: string; readonly kind: 'opaque'; readonly canonicalPayload: string };
export type LinearSynthesisMethod = 'exact-depth' | 'gaussian' | 'positive-gain-layer';
export interface LinearRegion {
  readonly contextId: string;
  readonly program: readonly LinearRegionOperation[];
  readonly regionIds: readonly string[];
  /** Explicit correspondence to the logical coordinate order, not a sorted wire set. */
  readonly wires: readonly string[];
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validId = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 1024;
const isArray = (value: unknown): boolean => Array.isArray(value);
const methods = ['exact-depth', 'gaussian', 'positive-gain-layer'] as const;
function inspect(region: LinearRegion) {
  const { contextId, program, regionIds, wires } = region;
  if (
    !validId(contextId) ||
    !isArray(program) ||
    program.length > 100_000 ||
    !isArray(regionIds) ||
    regionIds.length < 1 ||
    regionIds.length > program.length ||
    !isArray(wires) ||
    wires.length < 1 ||
    wires.length > 64 ||
    !Array.from(wires).every(validId) ||
    new Set(wires).size !== wires.length ||
    !Array.from(regionIds).every(validId)
  )
    throw new RangeError('Invalid bounded linear region');
  const positions = new Map<string, number>();
  let payloadLength = 0;
  const canonical = Array.from(program, (op, i) => {
    const raw: unknown = op;
    if (raw === null || typeof raw !== 'object' || !validId(op.id) || positions.has(op.id))
      throw new RangeError('Missing or ambiguous operation ID');
    positions.set(op.id, i);
    if (op.kind === 'cnot' && validId(op.control) && validId(op.target) && op.control !== op.target)
      return [op.id, op.kind, op.control, op.target];
    if (op.kind === 'opaque' && typeof op.canonicalPayload === 'string') {
      payloadLength += op.canonicalPayload.length;
      if (payloadLength > 10_000_000) throw new RangeError('Opaque payload budget exceeded');
      return [op.id, op.kind, op.canonicalPayload];
    }
    throw new RangeError('Unknown or malformed operation');
  });
  const first = positions.get(regionIds[0]!);
  if (first === undefined || regionIds.some((id, i) => positions.get(id) !== first + i))
    throw new RangeError('Region must be an unambiguous contiguous span');
  const wireMap = new Map(wires.map((wire, i) => [wire, i]));
  const arcs: CnotArc[] = [];
  const rows = wires.map((_, i) => 1n << BigInt(i));
  const last = wires.map(() => 0);
  for (const op of program.slice(first, first + regionIds.length)) {
    if (op.kind !== 'cnot') throw new RangeError('Only CNOT operations can be recovered');
    const control = wireMap.get(op.control),
      target = wireMap.get(op.target);
    if (control === undefined || target === undefined)
      throw new RangeError('CNOT region crosses the declared wire boundary');
    arcs.push({ control, target });
    rows[target]! ^= rows[control]!;
    last[control] = last[target] = 1 + Math.max(last[control]!, last[target]!);
  }
  return {
    rows: rows.map((row) => binaryMaskToRow(row, wires.length)),
    arcs,
    depth: Math.max(...last),
    programDigest: digest([contextId, canonical]),
    regionDigest: digest([contextId, wires, canonical.slice(first, first + regionIds.length)]),
  };
}
export function recordLinearSynthesis(
  source: LinearRegion,
  targetRows: readonly string[],
  method: LinearSynthesisMethod,
) {
  const observed = inspect(source);
  if (
    !methods.includes(method) ||
    !isArray(targetRows) ||
    targetRows.length !== source.wires.length ||
    !observed.rows.every((row, i) => row === targetRows[i])
  )
    throw new RangeError('High-level descriptor does not match original region');
  // Reconstruct from canonical source at recovery, not from a caller-supplied hash alone.
  return {
    descriptorDigest: digest([
      observed.programDigest,
      observed.regionDigest,
      source.wires,
      targetRows,
      method,
    ]),
    sourceProgramDigest: observed.programDigest,
    sourceRegionDigest: observed.regionDigest,
    sourceWires: [...source.wires],
    targetRows: [...targetRows],
    method,
  };
}
export interface LinearRecoveryRequest {
  readonly source: LinearRegion;
  readonly record: ReturnType<typeof recordLinearSynthesis>;
  readonly delivered: LinearRegion;
  readonly expectedDeliveredProgramDigest: string;
  readonly expectedDeliveredRegionDigest: string;
  readonly allowedArcs: readonly CnotArc[];
  readonly maxStates: number;
  readonly maxLayerApplications: number;
  readonly maxGatesPerCandidate: number;
  readonly maxPreprocessingLayers: number;
}
export function digestLinearRegionProgram(region: LinearRegion) {
  return inspect(region).programDigest;
}
export function digestLinearRegion(region: LinearRegion) {
  return inspect(region).regionDigest;
}
export function recoverVerifiedLinearSynthesis(r: LinearRecoveryRequest) {
  const { source, record, delivered } = r;
  const original = recordLinearSynthesis(source, record.targetRows, record.method);
  if (
    original.descriptorDigest !== record.descriptorDigest ||
    original.sourceProgramDigest !== record.sourceProgramDigest ||
    original.sourceRegionDigest !== record.sourceRegionDigest ||
    !isArray(record.sourceWires) ||
    original.sourceWires.length !== record.sourceWires.length ||
    !original.sourceWires.every((wire, i) => wire === record.sourceWires[i])
  )
    throw new RangeError('Stale source descriptor');
  const seen = inspect(delivered);
  if (
    seen.programDigest !== r.expectedDeliveredProgramDigest ||
    seen.regionDigest !== r.expectedDeliveredRegionDigest ||
    source.contextId !== delivered.contextId ||
    delivered.wires.length !== original.targetRows.length ||
    !seen.rows.every((row, i) => row === original.targetRows[i])
  )
    throw new RangeError('Delivered program or ordered region does not match descriptor');
  const n = delivered.wires.length;
  const topology = new Set<string>();
  if (!isArray(r.allowedArcs) || r.allowedArcs.length > n * (n - 1))
    throw new RangeError('Invalid topology');
  for (const arc of r.allowedArcs) {
    const raw: unknown = arc;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(arc.control) ||
      !Number.isSafeInteger(arc.target) ||
      arc.control < 0 ||
      arc.target < 0 ||
      arc.control >= n ||
      arc.target >= n ||
      arc.control === arc.target ||
      topology.has(arc.control + ':' + arc.target)
    )
      throw new RangeError('Invalid topology arc');
    topology.add(arc.control + ':' + arc.target);
  }
  const deliveredTopologyLegal = seen.arcs.every((arc) =>
    topology.has(arc.control + ':' + arc.target),
  );
  const common = {
    sourceProgramDigest: original.sourceProgramDigest,
    deliveredProgramDigest: seen.programDigest,
    deliveredRegionDigest: seen.regionDigest,
    deliveredWires: [...delivered.wires],
    replaceRegionIds: [...delivered.regionIds],
    requested: original.method,
    descriptorRecovered: true as const,
    originalRegionVerified: true as const,
    deliveredRegionVerified: true as const,
    deliveredTopologyLegal,
    originalCost: { depth: seen.depth, cnotCount: seen.arcs.length },
    scope: 'explicit-contiguous-linear-region-only' as const,
  };
  type WireGate = { control: string; target: string };
  const result = (
    status:
      | 'unsupported-width'
      | 'budget-exceeded'
      | 'unreachable'
      | 'heuristic-stalled'
      | 'verified-not-improved'
      | 'replacement-verified',
    invoked: boolean,
    candidateVerified: boolean,
    candidateCost: null | { depth: number; cnotCount: number },
    replacementLayers: null | WireGate[][],
  ) => ({
    ...common,
    status,
    invoked,
    candidateVerified,
    candidateCost,
    // An anchored proposal, not a claim that a compiler has applied the rewrite.
    replacementProposed: replacementLayers !== null,
    replacementLayers,
    wholeProgramEquivalenceClaimed: false as const,
  });
  if (original.method === 'exact-depth' && n > 5)
    return result('unsupported-width', false, false, null, null);
  let layers: ReadonlyArray<readonly CnotArc[]> | null;
  if (original.method === 'exact-depth') {
    const request = {
      contextId: seen.regionDigest,
      qubits: n,
      targetRows: seen.rows.map((row) => Number(parseBinaryRow(row, n, 'target'))),
      allowedArcs: r.allowedArcs,
      maxStates: r.maxStates,
      maxLayerApplications: r.maxLayerApplications,
    };
    const candidate = synthesizeExactCnotDepth(request);
    if (candidate.status !== 'optimal' || candidate.layers === null)
      return result(
        candidate.status === 'unreachable' ? 'unreachable' : 'budget-exceeded',
        true,
        false,
        null,
        null,
      );
    layers = candidate.layers;
    if (!verifyCnotDepthWitness(request, layers).valid) throw new Error('Candidate replay failed');
  } else {
    const request = {
      contextId: seen.regionDigest,
      qubits: n,
      targetRows: seen.rows,
      allowedArcs: r.allowedArcs,
      maxGatesPerCandidate: r.maxGatesPerCandidate,
      maxPreprocessingLayers: r.maxPreprocessingLayers,
    };
    const bank = synthesizeDirectedCnotHeuristic(request, original.method);
    if (bank.unreachableInfluence !== null) return result('unreachable', true, false, null, null);
    const candidate = bank.selected;
    if (!candidate)
      return result(
        bank.candidates[0]?.status === 'budget-exceeded' ? 'budget-exceeded' : 'heuristic-stalled',
        true,
        false,
        null,
        null,
      );
    if (candidate.strategy !== original.method) throw new Error('Requested strategy missing');
    layers = candidate.layers;
    if (!verifyDirectedCnotHeuristicWitness(request, candidate.layers).valid)
      throw new Error('Candidate replay failed');
  }
  const rows = delivered.wires.map((_, i) => 1n << BigInt(i));
  for (const layer of layers) for (const arc of layer) rows[arc.target]! ^= rows[arc.control]!;
  if (!rows.every((row, i) => binaryMaskToRow(row, n) === original.targetRows[i]))
    throw new Error('Independent recovery replay failed');
  const cost = { depth: layers.length, cnotCount: layers.reduce((s, l) => s + l.length, 0) };
  if (
    deliveredTopologyLegal &&
    !(cost.depth < seen.depth || (cost.depth === seen.depth && cost.cnotCount < seen.arcs.length))
  )
    return result('verified-not-improved', true, true, cost, null);
  return result(
    'replacement-verified',
    true,
    true,
    cost,
    layers.map((layer) =>
      layer.map((arc) => ({
        control: delivered.wires[arc.control]!,
        target: delivered.wires[arc.target]!,
      })),
    ),
  );
}

/** Applies the verified proposal to the exact delivered span, leaving opaque
 * context untouched. This does not certify equivalence of the upstream source
 * and delivered whole programs, or infer a missing wire-layout correspondence. */
export function applyVerifiedLinearSynthesis(r: LinearRecoveryRequest) {
  const proposal = recoverVerifiedLinearSynthesis(r);
  if (proposal.replacementLayers === null)
    return {
      proposal,
      applied: false as const,
      program: r.delivered.program.slice(),
      programDigest: proposal.deliveredProgramDigest,
      replacementIds: [] as string[],
    };
  const first = r.delivered.program.findIndex((op) => op.id === proposal.replaceRegionIds[0]);
  if (first < 0) throw new Error('Verified span disappeared');
  const ids = new Set(r.delivered.program.map((op) => op.id));
  const replacement = proposal.replacementLayers.flat().map((gate, i): LinearRegionOperation => {
    const id = 'recovered:' + proposal.deliveredRegionDigest + ':' + i;
    if (ids.has(id)) throw new RangeError('Replacement operation ID collision');
    return { id, kind: 'cnot', ...gate };
  });
  const program = [
    ...r.delivered.program.slice(0, first),
    ...replacement,
    ...r.delivered.program.slice(first + proposal.replaceRegionIds.length),
  ];
  if (program.length > 100_000) throw new RangeError('Replacement exceeds bounded program size');
  const replacementIds = replacement.map((op) => op.id);
  if (replacement.length !== 0) {
    const replay = inspect({ ...r.delivered, program, regionIds: replacementIds });
    if (!replay.rows.every((row, i) => row === r.record.targetRows[i]))
      throw new Error('Applied region replay failed');
  } else if (
    !r.record.targetRows.every(
      (row, i) => row === binaryMaskToRow(1n << BigInt(i), r.delivered.wires.length),
    )
  )
    throw new Error('Empty replacement is not identity');
  const programDigest = digest([
    r.delivered.contextId,
    program.map((op) =>
      op.kind === 'cnot'
        ? [op.id, op.kind, op.control, op.target]
        : [op.id, op.kind, op.canonicalPayload],
    ),
  ]);
  return { proposal, applied: true as const, program, programDigest, replacementIds };
}
