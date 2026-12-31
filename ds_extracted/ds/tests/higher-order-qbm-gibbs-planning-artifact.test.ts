import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileHigherOrderQbmClamping,
  type HigherOrderQbmClampingRequest,
} from '../src/research/higher-order-qbm-clamping.js';
import { certifyHigherOrderQbmClampingDenseAudit } from '../src/research/higher-order-qbm-clamping-dense-audit.js';
import { compileHigherOrderQbmGibbsPlanningArtifact } from '../src/core/qpu/higher-order-qbm-gibbs-planning-artifact.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('audited projected QBM reduces ideal width while full preparation still must fit the cap', () => {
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
      maximumIdealWidth: 6,
      maximumModeledSignalQueries: 20,
      minimumSuccessProbability: f(0),
      maximumNormalizedTraceDistance: f(1),
    };
  const p = compileHigherOrderQbmGibbsPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-higher-order-QBM-Gibbs-planning');
  assert.equal(p.certificate?.admitted, true);
  assert.equal(p.certificate?.fullMetrics.idealWidth, 6);
  assert.equal(p.certificate?.projectedMetrics.idealWidth, 3);
  assert.deepEqual(
    compileHigherOrderQbmGibbsPlanningArtifact({ ...r, maximumIdealWidth: 5 }).certificate
      ?.failures,
    ['full-width'],
  );
});
