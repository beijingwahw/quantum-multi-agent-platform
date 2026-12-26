import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareQuantumProvenance,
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
