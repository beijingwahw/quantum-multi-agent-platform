import { strict as assert } from "node:assert";
import { test } from "node:test";
import { FtQaoaError } from "../src/core/errors.js";
import { blocksFor, grossCode, logicalErrorPerRound, physicalQubits, surfaceCode } from "../src/ft/codes.js";
import { DEFAULT_FT_ASSUMPTIONS, estimateDeepQaoa } from "../src/ft/estimate.js";
import { tCountForRotation } from "../src/ft/synthesis.js";

const model = { n: 2, fields: [0, 0], couplings: [{ j: 0, k: 1, w: 1 }] };
const code = grossCode();
const fixture = { model, code, qaoaDepth: 2 };
const named = (action: () => unknown, code: string): void => {
  assert.throws(action, (e: unknown) => e instanceof FtQaoaError && e.code === code);
};

test("invalid code, probability and factory declarations fail by name", () => {
  named(() => grossCode(0), "CODE_THRESHOLD_INVALID");
  named(() => surfaceCode(Number.MAX_SAFE_INTEGER), "CODE_DISTANCE_INVALID");
  named(() => blocksFor(1, { ...code, k: 0 }), "CODE_DIMENSIONS_INVALID");
  named(() => logicalErrorPerRound(code, -0.1), "LOGICAL_ERROR_INPUT_INVALID");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { pPhys: NaN } }), "FT_ASSUMPTIONS_INVALID");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { cycleTimeUs: Infinity } }), "FT_ASSUMPTIONS_INVALID");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { targetCircuitError: 2 } }), "FT_ASSUMPTIONS_INVALID");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { tFactory: { ...DEFAULT_FT_ASSUMPTIONS.tFactory, nsPerT: 0 } } }), "FT_ASSUMPTIONS_INVALID");
});

test("noninteger and overflowing counts or rates cannot silently enter a budget", () => {
  named(() => estimateDeepQaoa({ ...fixture, qaoaDepth: Number.MAX_SAFE_INTEGER }), "RESOURCE_COUNT_OVERFLOW");
  named(() => physicalQubits(Number.MAX_SAFE_INTEGER, code), "RESOURCE_COUNT_OVERFLOW");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { cycleTimeUs: Number.MIN_VALUE } }), "RESOURCE_NUMERIC_RANGE");
  named(() => estimateDeepQaoa({ ...fixture, assumptions: { tFactory: { ...DEFAULT_FT_ASSUMPTIONS.tFactory, physicalQubits: 3.5 } } }), "FT_ASSUMPTIONS_INVALID");
  named(() => tCountForRotation({ epsilon: 0.1, additiveConstant: 0.5 }), "SYNTH_COEFFICIENT_INVALID");
  named(() => tCountForRotation({ epsilon: 0.1, coefficient: -1 }), "SYNTH_COEFFICIENT_INVALID");
  assert.equal(tCountForRotation({ epsilon: Number.MIN_VALUE, coefficient: 1, additiveConstant: 0 }), 1074);
});

test("zero declared T count needs zero factories and nominal synthesis error stays separate", () => {
  const estimate = estimateDeepQaoa({ ...fixture, assumptions: {
    synthesis: { epsilon: 1, coefficient: 0, additiveConstant: 0 },
  } });
  assert.equal(estimate.tGatesTotal, 0);
  assert.equal(estimate.tRatePerSec, 0);
  assert.equal(estimate.factoryQubits, 0);
  assert.equal(estimate.factoriesNeeded, 0);
  assert.equal(estimate.totalPhysicalQubits, estimate.dataQubits + estimate.ancillaQubits);
  assert.equal(estimate.nominalSynthesisErrorSum, estimate.logicalOpsTotal);
  assert.equal(estimate.epsilonTotal, estimate.epsilonChannelTotal);
});

test("above-threshold formula is never eligible even with a favorable shaped score", () => {
  const estimate = estimateDeepQaoa({ ...fixture, assumptions: {
    pPhys: code.threshold,
    logicalErrorModel: { amplitude: 0 },
  } });
  assert.equal(estimate.belowThresholdModelApplicable, false);
  assert.ok(estimate.epsilonTotal < DEFAULT_FT_ASSUMPTIONS.targetCircuitError);
  assert.equal(estimate.meetsBudget, false);
  const regular = estimateDeepQaoa(fixture);
  assert.equal(regular.belowThresholdModelApplicable, true);
  assert.equal(regular.meetsBudget, regular.epsilonTotal <= DEFAULT_FT_ASSUMPTIONS.targetCircuitError);
});
