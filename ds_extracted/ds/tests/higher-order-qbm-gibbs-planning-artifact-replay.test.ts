import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { compileHigherOrderQbmGibbsPlanningArtifact } from '../src/core/qpu/higher-order-qbm-gibbs-planning-artifact.js';
import { verifyHigherOrderQbmGibbsPlanningArtifact } from '../src/core/qpu/higher-order-qbm-gibbs-planning-artifact-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent Gibbs phase planning rejects admission under an insufficient full-state width cap', () => {
  const model: HigherOrderQbmClampingRequest = {
    labelQubits: ['l'],
    hiddenQubits: ['h'],
    labelBits: [1],
    featureValues: [],
    maximumOrder: 3,
    maximumTerms: 10,
    maximumIntegerBits: 1024,
    terms: [
      {
        id: 'zy',
        coefficient: f(1),
        quantumFactors: [
          { qubit: 'l', pauli: 'Z' },
          { qubit: 'h', pauli: 'Y' },
        ],
        featureIds: [],
        trainable: true,
      },
      {
        id: 'visible-x',
        coefficient: f(1),
        quantumFactors: [{ qubit: 'l', pauli: 'X' }],
        featureIds: [],
        trainable: false,
      },
    ],
  };
  const compilation = compileHigherOrderQbmClamping(model),
    denseRequest = { model, compilation, maximumMatrixElements: 16 },
    denseProof = certifyHigherOrderQbmClampingDenseAudit(denseRequest),
    r = {
      denseRequest,
      denseProof,
      inverseTemperature: f(1, 2),
      tolerance: f(1, 20),
      maxPoissonOrder: 20,
      maxPolynomialDegree: 20,
      maximumIdealWidth: 5,
      maximumModeledSignalQueries: 20,
      minimumSuccessProbability: f(0),
      maximumNormalizedTraceDistance: f(1),
    },
    p = compileHigherOrderQbmGibbsPlanningArtifact(r);
  assert.equal(verifyHigherOrderQbmGibbsPlanningArtifact(r, p).certificate?.admitted, false);
  assert.ok(p.certificate);
  assert.equal(
    verifyHigherOrderQbmGibbsPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});
