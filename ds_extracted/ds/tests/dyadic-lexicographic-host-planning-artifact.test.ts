import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileDyadicLexicographicHostPlanningArtifact,
  evaluateDyadicHostQubo,
} from '../src/core/qpu/dyadic-lexicographic-host-planning-artifact.js';
import {
  verifyDyadicLexicographicHostPlanningArtifact,
  prepareVerifiedDyadicHostEvaluator,
} from '../src/core/qpu/dyadic-lexicographic-host-planning-artifact-replay.js';
test('opt-in independently admitted host evaluator retains strict gap and snapshots its plan', () => {
  const r = {
    selection: {
      host: {
        calibration: {
          variables: 2,
          criteria: [
            { id: 'primary', constant: 0, linear: [2 ** -52, -1], couplings: [] },
            { id: 'secondary', constant: 0, linear: [-1, 0], couplings: [] },
          ],
          additiveTolerance: 0,
          maximumStates: 4,
          maximumWork: 10000,
          maximumIntegerBits: 4096,
        },
        maximumHostWork: 10000,
      },
      maximumEvaluationWork: 10000,
    },
    maximumEnergyRows: 4,
  };
  const p = compileDyadicLexicographicHostPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-dyadic-lexicographic-host-energy-plan');
  assert.ok(p.certificate?.plan);
  assert.equal(p.certificate.plan.method, 'neumaier-compensated');
  assert.equal(
    verifyDyadicLexicographicHostPlanningArtifact(r, p).status,
    'verified-dyadic-lexicographic-host-energy-plan',
  );
  const evaluator = prepareVerifiedDyadicHostEvaluator(r, p);
  assert.ok(evaluator);
  assert.equal(evaluator([0, 1]), 0);
  assert.equal(evaluator([1, 1]), 2 ** -52);
  assert.equal(evaluateDyadicHostQubo(p.certificate.plan.roundedQubo, [1, 1], 'sequential'), 0);
  assert.equal(
    prepareVerifiedDyadicHostEvaluator(r, {
      ...p,
      certificate: { ...p.certificate, artifactDigest: 'tampered' },
    }),
    null,
  );
  assert.equal(
    compileDyadicLexicographicHostPlanningArtifact({ ...r, maximumEnergyRows: 3 }).status,
    'dyadic-host-core-energy-table-cap-withheld',
  );
});
