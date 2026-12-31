import test from 'node:test';
import assert from 'node:assert/strict';
import { selectDistributedExecutionPlan } from '../src/research/distributed-scheduling.js';
import type { ObservableErrorProfile } from '../src/research/observable-error-budget.js';

test('selects the lowest end-to-end latency, including host overhead', () => {
  const result = selectDistributedExecutionPlan([
    {
      id: 'single',
      mode: 'single-qpu',
      qpuCount: 1,
      quantumRuntimeMs: 100,
      queueLatencyMs: 20,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 8,
      availableQubitsPerQpu: 10,
    },
    {
      id: 'cut',
      mode: 'cut-sequential',
      qpuCount: 1,
      quantumRuntimeMs: 70,
      queueLatencyMs: 20,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 80,
      peakQubitsPerQpu: 5,
      availableQubitsPerQpu: 10,
    },
    {
      id: 'distributed',
      mode: 'distributed',
      qpuCount: 2,
      quantumRuntimeMs: 55,
      queueLatencyMs: 10,
      communicationLatencyMs: 12,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 5,
      availableQubitsPerQpu: 10,
    },
  ]);
  assert.equal(result.selectedId, 'distributed');
  assert.equal(result.selectedEndToEndLatencyMs, 77);
  assert.deepEqual(result.feasibleIds, ['single', 'cut', 'distributed']);
});

test('rejects plans that exceed QPU, qubit, or latency budgets', () => {
  const result = selectDistributedExecutionPlan(
    [
      {
        id: 'too-many-qpus',
        mode: 'distributed',
        qpuCount: 3,
        quantumRuntimeMs: 1,
        queueLatencyMs: 1,
        communicationLatencyMs: 1,
        reconstructionLatencyMs: 1,
        peakQubitsPerQpu: 2,
        availableQubitsPerQpu: 2,
      },
      {
        id: 'too-large',
        mode: 'single-qpu',
        qpuCount: 1,
        quantumRuntimeMs: 1,
        queueLatencyMs: 1,
        communicationLatencyMs: 1,
        reconstructionLatencyMs: 1,
        peakQubitsPerQpu: 3,
        availableQubitsPerQpu: 2,
      },
      {
        id: 'too-slow',
        mode: 'cut-sequential',
        qpuCount: 1,
        quantumRuntimeMs: 20,
        queueLatencyMs: 1,
        communicationLatencyMs: 0,
        reconstructionLatencyMs: 0,
        peakQubitsPerQpu: 1,
        availableQubitsPerQpu: 2,
      },
    ],
    { maxQpuCount: 2, maxEndToEndLatencyMs: 10 },
  );
  assert.equal(result.selectedId, null);
  assert.deepEqual(
    result.rejected.map(({ id, reason }) => `${id}:${reason}`),
    ['too-many-qpus:qpu-budget', 'too-large:qubit-capacity', 'too-slow:latency-budget'],
  );
});

test('rejects malformed budgets and candidates', () => {
  assert.throws(
    () => selectDistributedExecutionPlan([], { maxQpuCount: 0 }),
    /safe positive integer/,
  );
  const result = selectDistributedExecutionPlan([
    {
      id: '',
      mode: 'single-qpu',
      qpuCount: 1,
      quantumRuntimeMs: 1,
      queueLatencyMs: 0,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 1,
      availableQubitsPerQpu: 1,
    },
  ]);
  assert.deepEqual(result.rejected, [{ id: '', reason: 'invalid-candidate' }]);
});

test('rejects duplicate ids and runtime-invalid execution modes', () => {
  const result = selectDistributedExecutionPlan([
    {
      id: 'same',
      mode: 'single-qpu',
      qpuCount: 1,
      quantumRuntimeMs: 1,
      queueLatencyMs: 0,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 1,
      availableQubitsPerQpu: 1,
    },
    {
      id: 'same',
      mode: 'distributed',
      qpuCount: 1,
      quantumRuntimeMs: 1,
      queueLatencyMs: 0,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 1,
      availableQubitsPerQpu: 1,
    },
    {
      id: 'bad-mode',
      mode: 'invalid' as 'single-qpu',
      qpuCount: 1,
      quantumRuntimeMs: 1,
      queueLatencyMs: 0,
      communicationLatencyMs: 0,
      reconstructionLatencyMs: 0,
      peakQubitsPerQpu: 1,
      availableQubitsPerQpu: 1,
    },
  ]);
  assert.deepEqual(result.feasibleIds, []);
  assert.equal(result.selectedId, null);
  assert.equal(Object.hasOwn(result.endToEndLatencyMsById, 'same'), false);
  assert.deepEqual(
    result.rejected.map(({ id, reason }) => `${id}:${reason}`),
    ['same:duplicate-id', 'same:duplicate-id', 'bad-mode:invalid-candidate'],
  );
});

test('enforces mode-specific concurrency and preserves special IDs in the evidence table', () => {
  const single = {
    id: '__proto__',
    mode: 'single-qpu',
    qpuCount: 1,
    quantumRuntimeMs: 1,
    queueLatencyMs: 0,
    communicationLatencyMs: 0,
    reconstructionLatencyMs: 0,
    peakQubitsPerQpu: 1,
    availableQubitsPerQpu: 1,
  } as const;
  const result = selectDistributedExecutionPlan([
    single,
    { ...single, id: 'constructor', quantumRuntimeMs: 2 },
    { ...single, id: 'bad-single', qpuCount: 2 },
    { ...single, id: 'bad-cut', mode: 'cut-sequential', qpuCount: 2 },
    { ...single, id: 'bad-distributed', mode: 'distributed', qpuCount: 1 },
    {
      ...single,
      id: 'overflow',
      quantumRuntimeMs: Number.MAX_VALUE,
      queueLatencyMs: Number.MAX_VALUE,
    },
  ]);
  assert.equal(result.selectedId, '__proto__');
  assert.deepEqual(result.feasibleIds, ['__proto__', 'constructor']);
  assert.equal(Object.hasOwn(result.endToEndLatencyMsById, '__proto__'), true);
  assert.equal(result.endToEndLatencyMsById['__proto__'], 1);
  assert.equal(result.endToEndLatencyMsById['constructor'], 2);
  assert.deepEqual(
    result.rejected.map(({ id, reason }) => [id, reason]),
    [
      ['bad-single', 'invalid-candidate'],
      ['bad-cut', 'invalid-candidate'],
      ['bad-distributed', 'invalid-candidate'],
      ['overflow', 'invalid-candidate'],
    ],
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.endToEndLatencyMsById)),
    Object.fromEntries([
      ['__proto__', 1],
      ['constructor', 2],
    ]),
  );
});

test('quality contract counts the declared fixed shots including signed reconstruction overhead', () => {
  const observable = {
    contextId: 'program/input/observable',
    observableMin: -1,
    observableMax: 1,
    requiredStageIds: ['reconstruction'],
    maxAbsoluteError: 0.15,
    minConfidence: 0.95,
  };
  const profile: ObservableErrorProfile = {
    ...observable,
    shots: 2000,
    samplingConfidence: 0.95,
    contributions: [
      {
        contextId: observable.contextId,
        stageId: 'reconstruction',
        kind: 'absolute-observable',
        evidence: 'certified',
        bound: 0,
      },
    ],
  };
  const signed = {
    ...profile,
    signedSampling: {
      contextId: profile.contextId,
      reconstructionStageId: 'reconstruction',
      maxAbsoluteWeight: 10,
    },
  };
  const wide = {
    id: 'wide',
    mode: 'single-qpu',
    qpuCount: 1,
    quantumRuntimeMs: 100,
    queueLatencyMs: 0,
    communicationLatencyMs: 0,
    reconstructionLatencyMs: 0,
    peakQubitsPerQpu: 8,
    availableQubitsPerQpu: 10,
    observableEvidence: { profile, runtimeShots: profile.shots },
  } as const;
  const short = {
    ...wide,
    id: 'narrow',
    mode: 'cut-sequential' as const,
    quantumRuntimeMs: 1,
    peakQubitsPerQpu: 4,
    observableEvidence: { profile: signed, runtimeShots: signed.shots },
  };
  const enough = {
    ...short,
    id: 'narrow-enough',
    quantumRuntimeMs: 60,
    reconstructionLatencyMs: 20,
    observableEvidence: { profile: { ...signed, shots: 50_000 }, runtimeShots: 50_000 },
  };
  const result = selectDistributedExecutionPlan(
    [
      wide,
      short,
      enough,
      {
        ...enough,
        id: 'underreported-shot-cost',
        quantumRuntimeMs: 0,
        observableEvidence: { ...enough.observableEvidence, runtimeShots: 10 },
      },
    ],
    { observable },
  );
  assert.equal(result.selectedId, 'narrow-enough');
  assert.equal(result.selectedEndToEndLatencyMs, 80);
  assert.deepEqual(result.feasibleIds, ['wide', 'narrow-enough']);
  assert.deepEqual(result.rejected, [
    { id: 'narrow', reason: 'observable-error-budget' },
    { id: 'underreported-shot-cost', reason: 'incomparable-observable-evidence' },
  ]);
  assert.equal(result.observableEvidenceById?.narrow?.eligible, false);
  assert.equal(result.observableEvidenceById?.['narrow-enough']?.samplingOutcomeRange, 20);
  assert.equal(result.observableEvidenceById?.['underreported-shot-cost'], undefined);
});

test('quality mode rejects missing, malformed, or incomparable evidence before selection', () => {
  const observable = {
    contextId: 'ctx',
    observableMin: 0,
    observableMax: 1,
    requiredStageIds: ['a'],
    maxAbsoluteError: 1,
    minConfidence: 0.95,
  };
  const profile: ObservableErrorProfile = {
    ...observable,
    shots: 10,
    samplingConfidence: 0.95,
    contributions: [
      {
        contextId: 'ctx',
        stageId: 'a',
        kind: 'absolute-observable',
        evidence: 'certified',
        bound: 0,
      },
    ],
  };
  const base = {
    mode: 'single-qpu',
    qpuCount: 1,
    quantumRuntimeMs: 0,
    queueLatencyMs: 0,
    communicationLatencyMs: 0,
    reconstructionLatencyMs: 0,
    peakQubitsPerQpu: 1,
    availableQubitsPerQpu: 1,
  } as const;
  const result = selectDistributedExecutionPlan(
    [
      { ...base, id: 'missing' },
      {
        ...base,
        id: 'other',
        observableEvidence: { profile: { ...profile, contextId: 'other' }, runtimeShots: 10 },
      },
      {
        ...base,
        id: 'stage',
        observableEvidence: { profile: { ...profile, requiredStageIds: ['b'] }, runtimeShots: 10 },
      },
      {
        ...base,
        id: 'malformed',
        observableEvidence: { profile: { ...profile, samplingConfidence: NaN }, runtimeShots: 10 },
      },
    ],
    { observable },
  );
  assert.equal(result.selectedId, null);
  assert.deepEqual(
    result.rejected.map((r) => r.reason),
    [
      'missing-observable-evidence',
      'incomparable-observable-evidence',
      'incomparable-observable-evidence',
      'invalid-observable-evidence',
    ],
  );
  assert.throws(
    () =>
      selectDistributedExecutionPlan([], { observable: { ...observable, requiredStageIds: [] } }),
    /observable budget/,
  );
  const legacy = selectDistributedExecutionPlan([{ ...base, id: 'legacy' }]);
  assert.equal(legacy.selectedId, 'legacy');
  assert.equal(legacy.observableEvidenceById, undefined);
});
