import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExactQecMeasurementMagicResourceEnvelope } from '../src/research/exact-qec-measurement-magic-resource-envelope.js';
const base = {
  physicalQubits: 25,
  logicalQubits: 1,
  distance: 5,
  maximumMeasurements: 8,
  maximumNativeMagicGates: 100,
  measurementCost: 1,
  magicCost: 2,
  maximumIntegerBits: 512,
  maximumMenuRows: 100,
};
test('finite magic-measurement lower envelope enforces arithmetic bound and weight budget without claiming sufficiency', () => {
  const p = evaluateExactQecMeasurementMagicResourceEnvelope(base);
  assert.ok(p.certificate);
  assert.equal(p.certificate.correctionRadius, 2);
  assert.equal(p.certificate.singleSignArithmeticBound, 3);
  assert.equal(p.certificate.rows[0]?.arithmeticMagicLower, 7);
  assert.equal(p.certificate.rows[3]?.theoremOneTotalLower, 4);
  assert.equal(p.certificate.necessaryConditionsNotSufficient, true);
  const w = evaluateExactQecMeasurementMagicResourceEnvelope({
    ...base,
    effectiveWeightCaps: { measurements: 1, magic: 1 },
  });
  assert.ok(w.certificate);
  assert.equal(w.certificate.rows[0]?.effectiveWeightMagicLower, 14);
  const no = evaluateExactQecMeasurementMagicResourceEnvelope({
    ...base,
    maximumMeasurements: 2,
    maximumNativeMagicGates: 1,
  });
  assert.equal(no.status, 'QEC-resource-menu-excluded-by-finite-necessary-bounds');
});
test('large logical register emphasizes covering inequality and exact binomial packing', () => {
  const q = evaluateExactQecMeasurementMagicResourceEnvelope({
    ...base,
    physicalQubits: 1000,
    logicalQubits: 200,
    distance: 21,
    maximumMeasurements: 5,
    maximumIntegerBits: 512,
  });
  assert.ok(q.certificate);
  assert.equal(q.certificate.rows[0]?.coveringTotalLower, 420);
  assert.equal(q.certificate.rows[4]?.theoremOneTotalLower, 120);
  assert.equal(q.certificate.rows[5]?.theoremOneTotalLower, 20);
  assert.equal(
    evaluateExactQecMeasurementMagicResourceEnvelope({ ...base, maximumIntegerBits: 1 }).status,
    'QEC-resource-envelope-integer-budget-withheld',
  );
  assert.equal(
    evaluateExactQecMeasurementMagicResourceEnvelope({ ...base, maximumMenuRows: 1 }).status,
    'QEC-resource-envelope-work-withheld',
  );
});
import { verifyExactQecMeasurementMagicResourceEnvelope } from '../src/research/exact-qec-measurement-magic-resource-envelope-replay.js';
test('independent minimality replay verifies all measurement/magic budgets and rejects forged insufficiency', () => {
  for (const d of [3, 5, 7, 9, 11])
    for (const k of [1, 3, 6])
      for (const weight of [undefined, { measurements: 2, magic: 3 }]) {
        const r = {
          ...base,
          physicalQubits: 30,
          logicalQubits: k,
          distance: d,
          maximumMeasurements: 10,
          maximumNativeMagicGates: 12,
          ...(weight === undefined ? {} : { effectiveWeightCaps: weight }),
        };
        const p = evaluateExactQecMeasurementMagicResourceEnvelope(r);
        assert.ok(p.certificate);
        assert.equal(
          verifyExactQecMeasurementMagicResourceEnvelope(r, p).status,
          'verified-exact-QEC-measurement-magic-resource-envelope',
        );
        const bad = structuredClone(p);
        bad.certificate.rows[0]!.minimumMagicNecessary = 0;
        assert.equal(
          verifyExactQecMeasurementMagicResourceEnvelope(r, bad).status,
          'proof-mismatch',
        );
      }
});
