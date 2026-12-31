import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateCoherentProbeCorrection } from '../src/research/coherent-probe-correction.js';
import type {
  CoherentCorrectionRequest,
  CoherentProbeEvidence,
} from '../src/research/coherent-probe-correction.js';

const target: CoherentCorrectionRequest = {
  backendId: 'synthetic-backend',
  mappedContextDigest: 'mapped-z-frame',
  calibrationEpoch: 'epoch-1',
  generator: 'Z',
  evidenceOrigin: 'synthetic',
  executionAtMs: 2000,
  alignedOccurrences: 10,
  maxProbeAgeMs: 500,
  maxProbeShots: 500,
  minConfidence: 0.95,
  maxCorrectionRadians: 0.2,
  addedCorrectionTvBound: 0.01,
};
const probe: CoherentProbeEvidence = {
  backendId: target.backendId,
  mappedContextDigest: target.mappedContextDigest,
  calibrationEpoch: target.calibrationEpoch,
  generator: target.generator,
  evidenceOrigin: target.evidenceOrigin,
  probeArtifactId: 'synthetic-probe-1',
  measuredAtMs: 1800,
  shots: 300,
  lowerRadians: 0.01,
  upperRadians: 0.02,
  confidence: 0.97,
};

describe('Measurement-conditioned coherent correction admission', () => {
  it('uses a fresh sign-safe correction without overshoot across the interval', () => {
    const r = evaluateCoherentProbeCorrection(target, probe);
    assert.equal(r.eligible, true);
    assert.equal(r.correctionRadians, -0.1);
    assert.ok(Math.abs(r.modeledCorrectedTvUpper! - 0.06) < 1e-12);
    assert.ok(Math.abs(r.modeledUncorrectedTvUpper! - 0.1) < 1e-12);
    const negative = evaluateCoherentProbeCorrection(target, {
      ...probe,
      lowerRadians: -0.02,
      upperRadians: -0.01,
    });
    assert.equal(negative.correctionRadians, 0.1);
    for (let i = 0; i <= 100; i++) {
      const error = 10 * (0.01 + (0.01 * i) / 100);
      assert.ok(Math.abs(error + r.correctionRadians) <= Math.abs(error));
    }
  });

  it('rejects stale, future, mismatched and over-budget probe evidence', () => {
    for (const [change, reason] of [
      [{ measuredAtMs: 1499 }, 'stale-or-future-probe'],
      [{ measuredAtMs: 2001 }, 'stale-or-future-probe'],
      [{ backendId: 'other' }, 'backend-mismatch'],
      [{ mappedContextDigest: 'other' }, 'mapped-context-mismatch'],
      [{ calibrationEpoch: 'epoch-0' }, 'calibration-epoch-mismatch'],
      [{ evidenceOrigin: 'measured' }, 'evidence-origin-mismatch'],
      [{ shots: 501 }, 'probe-shot-budget'],
      [{ confidence: 0.9 }, 'probe-confidence'],
    ] as const) {
      const r = evaluateCoherentProbeCorrection(target, { ...probe, ...change });
      assert.equal(r.eligible, false);
      assert.equal(r.correctionRadians, null);
      assert.ok(r.reasons.includes(reason));
    }
  });

  it('does not assume an inverse for sign-uncertain or out-of-domain error', () => {
    assert.ok(
      evaluateCoherentProbeCorrection(target, { ...probe, lowerRadians: -0.01 }).reasons.includes(
        'sign-uncertain',
      ),
    );
    assert.ok(
      evaluateCoherentProbeCorrection(
        { ...target, alignedOccurrences: 1000 },
        probe,
      ).reasons.includes('unwrapped-angle-domain'),
    );
    assert.ok(
      evaluateCoherentProbeCorrection(
        { ...target, maxCorrectionRadians: 0 },
        probe,
      ).reasons.includes('correction-budget'),
    );
  });

  it('charges implementation overhead and rejects invalid numerical domains', () => {
    const r = evaluateCoherentProbeCorrection({ ...target, addedCorrectionTvBound: 0.06 }, probe);
    assert.equal(r.eligible, false);
    assert.equal(r.correctionRadians, null);
    assert.ok(r.reasons.includes('no-bound-improvement'));
    assert.throws(() =>
      evaluateCoherentProbeCorrection({ ...target, alignedOccurrences: 1.5 }, probe),
    );
    assert.throws(() => evaluateCoherentProbeCorrection(target, { ...probe, lowerRadians: 0.3 }));
    assert.throws(() => evaluateCoherentProbeCorrection(target, { ...probe, confidence: 1.1 }));
    const falseCertainty = evaluateCoherentProbeCorrection(
      { ...target, evidenceOrigin: 'measured' },
      { ...probe, evidenceOrigin: 'measured', confidence: 1 },
    );
    assert.ok(falseCertainty.reasons.includes('probe-confidence'));
    assert.throws(() => evaluateCoherentProbeCorrection(target, { ...probe, probeArtifactId: '' }));
  });
});
