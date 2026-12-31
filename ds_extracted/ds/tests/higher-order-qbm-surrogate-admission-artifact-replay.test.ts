import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { compileHigherOrderQbmSurrogateAdmissionArtifact } from '../src/core/qpu/higher-order-qbm-surrogate-admission-artifact.js';
import { verifyHigherOrderQbmSurrogateAdmissionArtifact } from '../src/core/qpu/higher-order-qbm-surrogate-admission-artifact-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent interval replay rejects falsely promoted biased label surrogate', () => {
  const model: HigherOrderQbmClampingRequest = {
    labelQubits: ['l'],
    hiddenQubits: [],
    labelBits: [0],
    featureValues: [],
    maximumOrder: 3,
    maximumTerms: 10,
    maximumIntegerBits: 1024,
    terms: [
      {
        id: 'fixed-x',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'l', pauli: 'X' }],
        featureIds: [],
        trainable: false,
      },
    ],
  };
  const compilation = compileHigherOrderQbmClamping(model),
    denseRequest = { model, compilation, maximumMatrixElements: 4 },
    denseProof = certifyHigherOrderQbmClampingDenseAudit(denseRequest),
    preparation = {
      denseRequest,
      denseProof,
      inverseTemperature: f(1),
      tolerance: f(1, 20),
      maxPoissonOrder: 20,
      maxPolynomialDegree: 20,
      maximumIdealWidth: 5,
      maximumModeledSignalQueries: 20,
      minimumSuccessProbability: f(0),
      maximumNormalizedTraceDistance: f(1),
    },
    r = {
      preparation,
      maximumTaylorOrder: 18,
      maximumMatrixProducts: 36,
      maximumAbsoluteLabelProbabilityGap: f(1, 100),
    },
    p = compileHigherOrderQbmSurrogateAdmissionArtifact(r);
  assert.equal(
    verifyHigherOrderQbmSurrogateAdmissionArtifact(r, p).certificate?.decision,
    'reject-proven-surrogate-gap',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyHigherOrderQbmSurrogateAdmissionArtifact(r, {
      ...p,
      certificate: { ...p.certificate, decision: 'admit-bounded-label-probability-surrogate' },
    }).status,
    'proof-mismatch',
  );
});
