import assert from 'node:assert/strict';
import { verifyDynamicDecoderTrace } from '../src/research/dynamic-decoder-trace.js';
import { test } from 'node:test';
import {
  composeDetectorModel,
  type ComposedDetectorModelRequest,
} from '../src/research/composed-detector-model.js';
const fixture: ComposedDetectorModelRequest = {
  contextId: 'realized-branch',
  independenceModel: 'declared-independent-bernoulli-faults',
  expectedComponents: [
    { id: 'A', digest: 'sha-a' },
    { id: 'B', digest: 'sha-b' },
  ],
  declaredDetectors: ['d1', 'd2', 'd3'],
  declaredLogicalObservables: ['L'],
  faults: [
    { id: 'f1', numerator: 1, denominator: 10 },
    { id: 'f2', numerator: 2, denominator: 10 },
    { id: 'f3', numerator: 3, denominator: 10 },
  ],
  maxFragments: 5,
  maxRationalBits: 64,
  components: [
    {
      id: 'A',
      digest: 'sha-a',
      contextId: 'realized-branch',
      fragments: [
        { faultId: 'f1', detectorIds: ['d1', 'd2'], logicalIds: ['L'] },
        { faultId: 'f3', detectorIds: ['d2'], logicalIds: ['L'] },
      ],
    },
    {
      id: 'B',
      digest: 'sha-b',
      contextId: 'realized-branch',
      fragments: [
        { faultId: 'f1', detectorIds: ['d2', 'd3'], logicalIds: ['L'] },
        { faultId: 'f2', detectorIds: ['d1', 'd3'], logicalIds: [] },
        { faultId: 'f3', detectorIds: ['d2'], logicalIds: ['L'] },
      ],
    },
  ],
};

test('XORs fragments of the SAME fault before merging independent identical signatures', () => {
  const result = composeDetectorModel(fixture);
  assert.deepEqual(result.mechanisms, [
    {
      detectorIds: ['d1', 'd3'],
      logicalIds: [],
      independentFaultIds: ['f1', 'f2'],
      probability: { numerator: '13', denominator: '50' },
    },
  ]);
  assert.deepEqual(result.zeroEffectFaultIds, ['f3']);
  assert.equal(result.fragmentCount, 5);
  assert.equal(result.declaredFaultCount, 3);
  assert.deepEqual(
    composeDetectorModel({
      ...fixture,
      components: [...fixture.components].reverse(),
      faults: [...fixture.faults].reverse(),
    }),
    result,
  );
});

test('keeps different logical signatures separate and merges deterministic duplicate flips to zero probability', () => {
  const p: ComposedDetectorModelRequest = {
    ...fixture,
    faults: [
      { id: 'a', numerator: 1, denominator: 1 },
      { id: 'b', numerator: 1, denominator: 1 },
      { id: 'c', numerator: 1, denominator: 2 },
    ],
    expectedComponents: [{ id: 'A', digest: 'sha-a' }],
    components: [
      {
        id: 'A',
        digest: 'sha-a',
        contextId: fixture.contextId,
        fragments: [
          { faultId: 'a', detectorIds: ['d1'], logicalIds: [] },
          { faultId: 'b', detectorIds: ['d1'], logicalIds: [] },
          { faultId: 'c', detectorIds: ['d1'], logicalIds: ['L'] },
        ],
      },
    ],
  };
  const result = composeDetectorModel(p);
  assert.equal(result.mechanisms.length, 2);
  assert.deepEqual(result.mechanisms.find((e) => e.logicalIds.length === 0)?.probability, {
    numerator: '0',
    denominator: '1',
  });
  assert.deepEqual(result.mechanisms.find((e) => e.logicalIds.length === 1)?.probability, {
    numerator: '1',
    denominator: '2',
  });
});

test('requires complete matched component and fault identity instead of guessing missing effects', () => {
  assert.throws(
    () => composeDetectorModel({ ...fixture, components: fixture.components.slice(0, 1) }),
    /Missing required/,
  );
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        components: [{ ...fixture.components[0]!, digest: 'stale' }, fixture.components[1]!],
      }),
    /identity or context/,
  );
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        components: [{ ...fixture.components[0]!, contextId: 'other' }, fixture.components[1]!],
      }),
    /identity or context/,
  );
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        faults: [...fixture.faults, { id: 'missing', numerator: 0, denominator: 1 }],
      }),
    /Missing declared/,
  );
  const mutate = (fragment: Partial<(typeof fixture.components)[0]['fragments'][0]>) => ({
    ...fixture,
    components: [
      {
        ...fixture.components[0]!,
        fragments: [
          { ...fixture.components[0]!.fragments[0]!, ...fragment },
          fixture.components[0]!.fragments[1]!,
        ],
      },
      fixture.components[1]!,
    ],
  });
  assert.throws(
    () => composeDetectorModel(mutate({ faultId: 'unknown' })),
    /Unknown detector fault/,
  );
  assert.throws(
    () => composeDetectorModel(mutate({ detectorIds: ['unknown'] })),
    /Unknown detector model detector/,
  );
  assert.throws(
    () => composeDetectorModel(mutate({ logicalIds: ['missing'] })),
    /Unknown detector model logical/,
  );
  assert.throws(() => composeDetectorModel(mutate({ detectorIds: ['d1', 'd1'] })), /Duplicate/);
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        components: [
          {
            ...fixture.components[0]!,
            fragments: [...fixture.components[0]!.fragments, fixture.components[0]!.fragments[0]!],
          },
          fixture.components[1]!,
        ],
        maxFragments: 10,
      }),
    /Duplicate fault fragment/,
  );
});

test('rejects non-Bernoulli assumptions, malformed probabilities, and arithmetic/work overflow budgets', () => {
  assert.throws(
    () => composeDetectorModel({ ...fixture, independenceModel: 'correlated' as never }),
    /independence/,
  );
  assert.throws(() => composeDetectorModel({ ...fixture, maxFragments: 4 }), /fragment budget/);
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        faults: [{ id: 'f1', numerator: 2, denominator: 1 }, ...fixture.faults.slice(1)],
      }),
    /probability/,
  );
  assert.throws(
    () =>
      composeDetectorModel({
        ...fixture,
        faults: [{ id: 'f1', numerator: 0.1, denominator: 1 }, ...fixture.faults.slice(1)],
      }),
    /safe integer/,
  );
  const p = {
    ...fixture,
    faults: [
      { id: 'f1', numerator: 1, denominator: 3 },
      { id: 'f2', numerator: 1, denominator: 7 },
      { id: 'f3', numerator: 1, denominator: 2 },
    ],
    maxRationalBits: 3,
  };
  assert.throws(() => composeDetectorModel(p), /bit budget/);
});

test('canonicalizes rational update order and binds the composed detector universe into its artifact digest', () => {
  const p: ComposedDetectorModelRequest = {
    ...fixture,
    maxRationalBits: 3,
    faults: [
      { id: 'a', numerator: 1, denominator: 2 },
      { id: 'b', numerator: 1, denominator: 3 },
      { id: 'c', numerator: 1, denominator: 7 },
    ],
    expectedComponents: [{ id: 'A', digest: 'sha-a' }],
    components: [
      {
        id: 'A',
        digest: 'sha-a',
        contextId: fixture.contextId,
        fragments: ['a', 'b', 'c'].map((faultId) => ({
          faultId,
          detectorIds: ['d1'],
          logicalIds: [],
        })),
      },
    ],
  };
  const result = composeDetectorModel(p);
  assert.deepEqual(result.mechanisms[0]?.probability, { numerator: '1', denominator: '2' });
  assert.deepEqual(composeDetectorModel({ ...p, faults: [...p.faults].reverse() }), result);
  assert.match(result.modelDigest, /^sha256:[0-9a-f]{64}$/);
  const changed = composeDetectorModel({
    ...p,
    declaredDetectors: [...p.declaredDetectors, 'unused-detector'],
  });
  assert.notEqual(result.modelDigest, changed.modelDigest);
  const program = {
    contextId: p.contextId,
    entryId: 'step',
    nodes: [
      {
        id: 'step',
        operationKind: 'transversal',
        detectorComponentDigest: result.modelDigest,
        expertDigest: 'expert',
        maxResponseTicks: 3,
        transition: { kind: 'terminal' as const },
      },
    ],
  };
  const event = {
    nodeId: 'step',
    contextId: p.contextId,
    executionId: 'run',
    operationKind: 'transversal',
    detectorComponentDigest: result.modelDigest,
    expertDigest: 'expert',
    gateStartTick: 0,
    syndromeReadyTick: 1,
    componentAvailableTick: 0,
    componentSelectedTick: 0,
    decodeStartTick: 1,
    decodeEndTick: 2,
  };
  assert.equal(
    verifyDynamicDecoderTrace(program, [event], { maxTraceDurationTicks: 2 }).eligible,
    true,
  );
  const stale = verifyDynamicDecoderTrace(
    program,
    [{ ...event, detectorComponentDigest: changed.modelDigest }],
    { maxTraceDurationTicks: 2 },
  );
  assert.equal(stale.eligible, false);
  assert.ok(stale.violations.some((v) => v.reason === 'component-mismatch'));
});
