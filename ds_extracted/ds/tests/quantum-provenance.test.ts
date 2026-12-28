import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareQuantumProvenance,
  compareQuantumArtifactIdentity,
  validateQuantumProvenance,
} from '../src/research/quantum-provenance.js';

const base = {
  programDigest: 'sha256:program',
  compilerName: 'compiler-a',
  compilerVersion: '1.2.0',
  targetId: 'qpu:test-7',
  gateBasis: 'cz,sx,rz',
  generatedAt: '2026-12-25T01:00:00.000Z',
  evidenceOrigin: 'simulated' as const,
};

describe('quantum provenance contract', () => {
  it('accepts a complete provenance record', () =>
    assert.doesNotThrow(() => validateQuantumProvenance(base)));

  it('rejects malformed timestamps and unknown evidence origins', () => {
    assert.throws(
      () => validateQuantumProvenance({ ...base, generatedAt: 'not-a-date' }),
      /generatedAt/,
    );
    assert.throws(
      () => validateQuantumProvenance({ ...base, evidenceOrigin: 'guess' as never }),
      /Unknown quantum evidence origin/,
    );
  });

  it('allows compiler identity to differ when experiment identity matches', () => {
    const result = compareQuantumProvenance(base, {
      ...base,
      compilerName: 'compiler-b',
      compilerVersion: '4.0.1',
    });
    assert.deepEqual(result, { comparable: true, mismatches: [] });
  });

  it('blocks comparisons with semantic or target drift', () => {
    const result = compareQuantumProvenance(base, {
      ...base,
      programDigest: 'sha256:other',
      targetId: 'qpu:other-7',
      gateBasis: 'cx,rz',
      evidenceOrigin: 'measured',
    });
    assert.equal(result.comparable, false);
    assert.deepEqual(result.mismatches, [
      'program-digest',
      'target',
      'gate-basis',
      'evidence-origin',
    ]);
  });
});

it('distinguishes cross-compiler comparability from exact identity of one declared artifact', () => {
  const modified = {
    ...base,
    compilerName: 'other',
    compilerVersion: '2.0',
    generatedAt: '2026-12-25T02:00:00Z',
    executionId: 'new-execution',
  };
  assert.equal(compareQuantumProvenance(base, modified).comparable, true);
  assert.deepEqual(compareQuantumArtifactIdentity(base, modified), {
    comparable: false,
    mismatches: ['compiler-name', 'compiler-version', 'generated-at', 'execution-id'],
  });
  assert.deepEqual(
    compareQuantumArtifactIdentity(
      { ...base, executionId: 'same' },
      { ...base, executionId: 'same' },
    ),
    { comparable: true, mismatches: [] },
  );
});

it('requires explicit timezone-bearing ISO timestamps with valid calendar components', () => {
  for (const generatedAt of [
    '2026-12-25',
    '2026/12/25 01:00:00',
    '2026-12-25T01:00:00',
    '2026-02-30T01:00:00Z',
    '2026-12-25T24:00:00Z',
    '2026-12-25T01:00:00+25:00',
  ]) {
    assert.throws(() => validateQuantumProvenance({ ...base, generatedAt }), /generatedAt/);
  }
  assert.doesNotThrow(() =>
    validateQuantumProvenance({ ...base, generatedAt: '2024-02-29T23:59:59.9+08:00' }),
  );
});
