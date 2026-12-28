/** Exact branch, detector-component identity and feed-forward timing trace checks. */
export type DecoderControlTransition =
  | { readonly kind: 'terminal' }
  | { readonly kind: 'next'; readonly nextId: string }
  | { readonly kind: 'branch'; readonly zeroId: string; readonly oneId: string };

export interface DecoderControlNode {
  readonly id: string;
  readonly operationKind: string;
  readonly detectorComponentDigest: string;
  readonly expertDigest: string;
  /** Deadline from syndrome ready through decode, and through applied feedback for a branch. */
  readonly maxResponseTicks: number;
  readonly transition: DecoderControlTransition;
}

export interface DynamicDecoderProgram {
  readonly contextId: string;
  readonly entryId: string;
  readonly nodes: readonly DecoderControlNode[];
}

export interface DynamicDecoderEvent {
  readonly nodeId: string;
  readonly contextId: string;
  readonly executionId: string;
  readonly operationKind: string;
  readonly detectorComponentDigest: string;
  readonly expertDigest: string;
  readonly gateStartTick: number;
  readonly syndromeReadyTick: number;
  /** A component may have been cached or prefetched before the branch outcome. */
  readonly componentAvailableTick: number;
  /** Selecting the actual expert for an adaptive successor must follow the prior decode. */
  readonly componentSelectedTick: number;
  readonly decodeStartTick: number;
  readonly decodeEndTick: number;
  readonly decodedBit?: 0 | 1;
  readonly feedbackAppliedTick?: number;
}

export interface DynamicDecoderTraceBudget {
  readonly maxTraceDurationTicks: number;
}

export type DynamicDecoderViolationReason =
  | 'unexpected-path-node'
  | 'incomplete-path'
  | 'duplicate-execution'
  | 'context-mismatch'
  | 'component-mismatch'
  | 'syndrome-before-gate'
  | 'timeline-order'
  | 'decoder-not-ready'
  | 'decoder-overlap'
  | 'branch-missing-feedback'
  | 'feedback-before-decode'
  | 'adaptive-selection-before-decode'
  | 'adaptive-gate-before-feedback'
  | 'response-deadline'
  | 'trace-duration';

export interface DynamicDecoderTraceDecision {
  readonly eligible: boolean;
  readonly path: readonly string[];
  readonly violations: ReadonlyArray<{
    index: number;
    nodeId: string;
    reason: DynamicDecoderViolationReason;
  }>;
  readonly maxDecodeTicks: number;
  readonly maxResponseTicks: number;
  readonly traceDurationTicks: number | null;
}

function text(value: unknown, label: string): void {
  if (typeof value !== 'string' || !value.trim())
    throw new RangeError(`Invalid dynamic decoder ${label}`);
}
function tick(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError(`Invalid dynamic decoder ${label} tick`);
}
function successors(transition: DecoderControlTransition): readonly string[] {
  const kind: unknown = transition.kind;
  if (kind === 'terminal') return [];
  if (transition.kind === 'next') return [transition.nextId];
  if (transition.kind === 'branch') return [transition.zeroId, transition.oneId];
  throw new RangeError('Invalid dynamic decoder transition');
}
function validateProgram(program: DynamicDecoderProgram): Map<string, DecoderControlNode> {
  text(program.contextId, 'context');
  text(program.entryId, 'entry');
  if (program.nodes.length === 0 || program.nodes.length > 10_000)
    throw new RangeError('Invalid bounded decoder program size');
  const nodes = new Map<string, DecoderControlNode>();
  for (const node of program.nodes) {
    text(node.id, 'node');
    text(node.operationKind, 'operation');
    text(node.detectorComponentDigest, 'component');
    text(node.expertDigest, 'expert');
    tick(node.maxResponseTicks, 'response deadline');
    if (nodes.has(node.id)) throw new RangeError('Duplicate dynamic decoder node');
    nodes.set(node.id, node);
  }
  if (!nodes.has(program.entryId)) throw new RangeError('Unknown dynamic decoder entry');
  const indegree = new Map([...nodes.keys()].map((id) => [id, 0]));
  for (const node of nodes.values())
    for (const id of successors(node.transition)) {
      if (!nodes.has(id)) throw new RangeError('Unknown dynamic decoder successor');
      indegree.set(id, indegree.get(id)! + 1);
    }
  const queue = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id);
  // Array iterators include nodes appended as their prerequisites are discharged.
  for (const current of queue)
    for (const id of successors(nodes.get(current)!.transition)) {
      const degree = indegree.get(id)! - 1;
      indegree.set(id, degree);
      if (degree === 0) queue.push(id);
    }
  if (queue.length !== nodes.size) throw new RangeError('Dynamic decoder program must be acyclic');
  const reachable = new Set([program.entryId]),
    visit = [program.entryId];
  for (const current of visit)
    for (const id of successors(nodes.get(current)!.transition))
      if (!reachable.has(id)) {
        reachable.add(id);
        visit.push(id);
      }
  if (reachable.size !== nodes.size)
    throw new RangeError('Dynamic decoder program contains unreachable nodes');
  return nodes;
}

/** Validate an explicitly realized finite acyclic control path on one decoder
 * stream. Cached component availability may precede feedback, but the adaptive
 * gate and actual component selection may not precede the requisite outcome.
 * This is declared trace consistency and timing, not decoder accuracy, DEM
 * construction, an FPGA latency measurement, or a logical failure estimate. */
export function verifyDynamicDecoderTrace(
  program: DynamicDecoderProgram,
  trace: readonly DynamicDecoderEvent[],
  budget: DynamicDecoderTraceBudget,
): DynamicDecoderTraceDecision {
  const nodes = validateProgram(program);
  tick(budget.maxTraceDurationTicks, 'trace duration budget');
  if (trace.length > 10_000) throw new RangeError('Dynamic decoder trace exceeds bounded size');
  for (const event of trace) {
    text(event.nodeId, 'trace node');
    text(event.contextId, 'trace context');
    text(event.executionId, 'execution');
    text(event.operationKind, 'trace operation');
    text(event.detectorComponentDigest, 'trace component');
    text(event.expertDigest, 'trace expert');
    for (const [label, value] of Object.entries({
      gateStart: event.gateStartTick,
      syndromeReady: event.syndromeReadyTick,
      componentAvailable: event.componentAvailableTick,
      componentSelected: event.componentSelectedTick,
      decodeStart: event.decodeStartTick,
      decodeEnd: event.decodeEndTick,
    }))
      tick(value, label);
    if (event.feedbackAppliedTick !== undefined)
      tick(event.feedbackAppliedTick, 'applied feedback');
    const bit: unknown = event.decodedBit;
    if (bit !== undefined && bit !== 0 && bit !== 1)
      throw new RangeError('Invalid dynamic decoder feedback bit');
  }
  const violations: Array<{
    index: number;
    nodeId: string;
    reason: DynamicDecoderViolationReason;
  }> = [];
  const add = (index: number, nodeId: string, reason: DynamicDecoderViolationReason) =>
    violations.push({ index, nodeId, reason });
  const path: string[] = [],
    executions = new Set<string>();
  let expected: string | null = program.entryId,
    prior: DynamicDecoderEvent | undefined,
    priorBranch = false,
    finish = 0,
    maxDecode = 0,
    maxResponse = 0;
  for (const [index, event] of trace.entries()) {
    if (event.nodeId !== expected) {
      add(index, event.nodeId, 'unexpected-path-node');
      break;
    }
    const node: DecoderControlNode = nodes.get(event.nodeId)!;
    path.push(event.nodeId);
    if (executions.has(event.executionId)) add(index, event.nodeId, 'duplicate-execution');
    executions.add(event.executionId);
    if (event.contextId !== program.contextId) add(index, event.nodeId, 'context-mismatch');
    if (
      event.operationKind !== node.operationKind ||
      event.detectorComponentDigest !== node.detectorComponentDigest ||
      event.expertDigest !== node.expertDigest
    )
      add(index, event.nodeId, 'component-mismatch');
    if (event.syndromeReadyTick < event.gateStartTick)
      add(index, event.nodeId, 'syndrome-before-gate');
    if (
      prior &&
      (event.gateStartTick < prior.gateStartTick ||
        event.syndromeReadyTick < prior.syndromeReadyTick)
    )
      add(index, event.nodeId, 'timeline-order');
    if (
      event.decodeStartTick <
        Math.max(
          event.syndromeReadyTick,
          event.componentAvailableTick,
          event.componentSelectedTick,
        ) ||
      event.decodeEndTick < event.decodeStartTick
    )
      add(index, event.nodeId, 'decoder-not-ready');
    if (prior && event.decodeStartTick < prior.decodeEndTick)
      add(index, event.nodeId, 'decoder-overlap');
    if (prior && priorBranch) {
      if (event.componentSelectedTick < prior.decodeEndTick)
        add(index, event.nodeId, 'adaptive-selection-before-decode');
      if (
        prior.feedbackAppliedTick === undefined ||
        event.gateStartTick < prior.feedbackAppliedTick
      )
        add(index, event.nodeId, 'adaptive-gate-before-feedback');
    }
    if (event.feedbackAppliedTick !== undefined && event.feedbackAppliedTick < event.decodeEndTick)
      add(index, event.nodeId, 'feedback-before-decode');
    const responseEnd = Math.max(event.decodeEndTick, event.feedbackAppliedTick ?? 0);
    const response = responseEnd - event.syndromeReadyTick;
    maxResponse = Math.max(maxResponse, response);
    maxDecode = Math.max(maxDecode, event.decodeEndTick - event.decodeStartTick);
    finish = Math.max(finish, responseEnd, event.gateStartTick);
    if (response > node.maxResponseTicks) add(index, event.nodeId, 'response-deadline');
    const transition: DecoderControlTransition = node.transition;
    if (transition.kind === 'branch') {
      if (event.decodedBit === undefined || event.feedbackAppliedTick === undefined) {
        add(index, event.nodeId, 'branch-missing-feedback');
        expected = null;
        break;
      }
      expected = event.decodedBit === 0 ? transition.zeroId : transition.oneId;
      priorBranch = true;
    } else {
      expected = transition.kind === 'next' ? transition.nextId : null;
      priorBranch = false;
    }
    prior = event;
  }
  if (expected !== null) add(path.length, expected, 'incomplete-path');
  const duration = path.length > 0 ? finish - trace[0]!.gateStartTick : null;
  if (duration !== null && duration > budget.maxTraceDurationTicks)
    add(path.length, program.entryId, 'trace-duration');
  return {
    eligible: violations.length === 0,
    path,
    violations,
    maxDecodeTicks: maxDecode,
    maxResponseTicks: maxResponse,
    traceDurationTicks: duration,
  };
}
