import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyDynamicDecoderTrace,
  type DynamicDecoderProgram,
  type DynamicDecoderEvent,
  type DecoderControlNode,
} from '../src/research/dynamic-decoder-trace.js';
const node = (id: string, transition: DecoderControlNode['transition']): DecoderControlNode => ({
  id,
  operationKind: `gate-${id}`,
  detectorComponentDigest: `dem-${id}`,
  expertDigest: `expert-${id}`,
  maxResponseTicks: 5,
  transition,
});
const program: DynamicDecoderProgram = {
  contextId: 'calibration-pinned',
  entryId: 'measure',
  nodes: [
    node('measure', { kind: 'branch', zeroId: 'zero', oneId: 'one' }),
    node('zero', { kind: 'next', nextId: 'merge' }),
    node('one', { kind: 'next', nextId: 'merge' }),
    node('merge', { kind: 'terminal' }),
  ],
};
const event = (
  id: string,
  gate: number,
  ready: number,
  selected: number,
  start: number,
  end: number,
): DynamicDecoderEvent => ({
  nodeId: id,
  contextId: program.contextId,
  executionId: `run-${id}`,
  operationKind: `gate-${id}`,
  detectorComponentDigest: `dem-${id}`,
  expertDigest: `expert-${id}`,
  gateStartTick: gate,
  syndromeReadyTick: ready,
  componentAvailableTick: 0,
  componentSelectedTick: selected,
  decodeStartTick: start,
  decodeEndTick: end,
});
const trace = [
  { ...event('measure', 0, 2, 0, 2, 4), decodedBit: 1 as const, feedbackAppliedTick: 5 },
  event('one', 5, 6, 4, 6, 8),
  event('merge', 6, 7, 5, 8, 10),
];
const budget = { maxTraceDurationTicks: 10 };

test('verifies realized branch-specific components while allowing prefetch and static pipeline overlap', () => {
  const result = verifyDynamicDecoderTrace(program, trace, budget);
  assert.equal(result.eligible, true);
  assert.deepEqual(result.path, ['measure', 'one', 'merge']);
  assert.equal(result.maxResponseTicks, 3);
  assert.equal(result.maxDecodeTicks, 2);
  assert.equal(result.traceDurationTicks, 10);
  const alternate = [
    { ...trace[0]!, decodedBit: 0 as const },
    event('zero', 5, 6, 4, 6, 8),
    trace[2]!,
  ];
  assert.equal(verifyDynamicDecoderTrace(program, alternate, budget).eligible, true);
});

test('rejects wrong branch, stale component, reused execution identity and missing path', () => {
  const bad = [
    trace[0]!,
    { ...trace[1]!, expertDigest: 'old', executionId: trace[0]!.executionId },
    trace[2]!,
  ];
  const decision = verifyDynamicDecoderTrace(program, bad, budget);
  assert.equal(decision.eligible, false);
  assert.ok(decision.violations.some((v) => v.reason === 'component-mismatch'));
  assert.ok(decision.violations.some((v) => v.reason === 'duplicate-execution'));
  const wrong = verifyDynamicDecoderTrace(
    program,
    [trace[0]!, event('zero', 5, 6, 4, 6, 8), trace[2]!],
    budget,
  );
  assert.ok(wrong.violations.some((v) => v.reason === 'unexpected-path-node'));
  assert.ok(
    verifyDynamicDecoderTrace(program, trace.slice(0, 2), budget).violations.some(
      (v) => v.reason === 'incomplete-path',
    ),
  );
  assert.ok(
    verifyDynamicDecoderTrace(
      program,
      [trace[0]!, { ...trace[1]!, contextId: 'other' }, trace[2]!],
      budget,
    ).violations.some((v) => v.reason === 'context-mismatch'),
  );
  assert.ok(
    verifyDynamicDecoderTrace(program, [event('measure', 0, 2, 0, 2, 4)], budget).violations.some(
      (v) => v.reason === 'branch-missing-feedback',
    ),
  );
});

test('checks causal selection, decoder readiness, overlap, actual feed-forward and response budgets', () => {
  const early = {
    ...trace[1]!,
    gateStartTick: 3,
    componentSelectedTick: 3,
    componentAvailableTick: 7,
    decodeStartTick: 3,
    decodeEndTick: 8,
  };
  const result = verifyDynamicDecoderTrace(program, [trace[0]!, early, trace[2]!], {
    maxTraceDurationTicks: 9,
  });
  assert.equal(result.eligible, false);
  for (const reason of [
    'adaptive-selection-before-decode',
    'adaptive-gate-before-feedback',
    'decoder-not-ready',
    'decoder-overlap',
    'trace-duration',
  ])
    assert.ok(
      result.violations.some((v) => v.reason === reason),
      reason,
    );
  const late = { ...trace[0]!, feedbackAppliedTick: 8 };
  const delayed = verifyDynamicDecoderTrace(program, [late, trace[1]!, trace[2]!], budget);
  assert.ok(delayed.violations.some((v) => v.reason === 'response-deadline'));
  const before = verifyDynamicDecoderTrace(
    program,
    [{ ...trace[0]!, feedbackAppliedTick: 3 }, trace[1]!, trace[2]!],
    budget,
  );
  assert.ok(before.violations.some((v) => v.reason === 'feedback-before-decode'));
});

test('refuses cyclic, missing, unreachable or malformed program and trace evidence', () => {
  assert.throws(
    () =>
      verifyDynamicDecoderTrace(
        { ...program, nodes: [node('measure', { kind: 'next', nextId: 'measure' })] },
        [],
        budget,
      ),
    /acyclic/,
  );
  assert.throws(
    () =>
      verifyDynamicDecoderTrace(
        { ...program, nodes: [node('measure', { kind: 'next', nextId: 'unknown' })] },
        [],
        budget,
      ),
    /Unknown.*successor/,
  );
  assert.throws(
    () =>
      verifyDynamicDecoderTrace(
        { ...program, nodes: [...program.nodes, node('unused', { kind: 'terminal' })] },
        trace,
        budget,
      ),
    /unreachable/,
  );
  assert.throws(
    () =>
      verifyDynamicDecoderTrace(
        { ...program, nodes: [...program.nodes, program.nodes[0]!] },
        trace,
        budget,
      ),
    /Duplicate/,
  );
  assert.throws(
    () => verifyDynamicDecoderTrace(program, [{ ...trace[0]!, decodeEndTick: Infinity }], budget),
    /tick/,
  );
  assert.throws(
    () => verifyDynamicDecoderTrace(program, [{ ...trace[0]!, decodedBit: 2 as never }], budget),
    /feedback bit/,
  );
});
