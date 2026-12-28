import test from 'node:test';
import assert from 'node:assert/strict';
import { selectDistributedExecutionPlan } from '../src/research/distributed-scheduling.js';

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
  assert.deepEqual(result.feasibleIds, ['same']);
  assert.deepEqual(
    result.rejected.map(({ id, reason }) => `${id}:${reason}`),
    ['same:invalid-candidate', 'bad-mode:invalid-candidate'],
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
