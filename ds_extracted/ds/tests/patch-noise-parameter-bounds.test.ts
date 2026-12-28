import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundPatchNoiseParameters,
  type PatchNoiseParameterBoundsRequest,
} from '../src/research/patch-noise-parameter-bounds.js';
const shots = 10000000;
const observation = (patchId: string, probability: number) => ({
  patchId,
  counts: [
    { word: '0', count: Math.round(shots * (1 - probability)) },
    { word: '1', count: Math.round(shots * probability) },
  ],
});
const fixture: PatchNoiseParameterBoundsRequest = {
  contextId: 'dem',
  confidence: 0.95,
  maxPropagationWork: 100000,
  maxPropagationPasses: 16,
  model: {
    detectorIds: ['a', 'b', 'c'],
    mechanisms: [
      { id: 'ab', parameterId: 'ab', detectorIds: ['a', 'b'] },
      { id: 'ac', parameterId: 'ac', detectorIds: ['a', 'c'] },
      { id: 'bc', parameterId: 'bc', detectorIds: ['b', 'c'] },
    ],
    patches: ['a', 'b', 'c'].map((id) => ({ id, detectorIds: [id] })),
    assumption: 'independent-below-half',
    maxWork: 100000,
    maxExactColumns: 128,
    maxIntegerBits: 128,
  },
  observations: [observation('a', 0.26), observation('b', 0.14), observation('c', 0.23)],
};
test('joint confidence and structural rank enclose tied independent model without claiming tightness', () => {
  const r = boundPatchNoiseParameters(fixture);
  assert.equal(r.status, 'intervals');
  assert.equal(r.structural.status, 'identifiable');
  assert.ok(1 - 3 * (1 - r.perPatchConfidence) >= 0.95);
  for (let i = 0; i < 3; i++) {
    const truth = [0.1, 0.2, 0.05][i]!,
      range = r.intervals![i]!.probabilityInterval;
    assert.ok(range[0] <= truth && range[1] >= truth);
  }
  assert.equal(r.patchReports.length, 3);
  const order = boundPatchNoiseParameters({
    ...fixture,
    observations: [...fixture.observations].reverse(),
  });
  assert.equal(order.evidenceDigest, r.evidenceDigest);
});
test('multiplicity tightens tied rates while invisible parameters retain open upper support', () => {
  const r = boundPatchNoiseParameters({
    ...fixture,
    model: {
      ...fixture.model,
      mechanisms: [
        { id: 'a1', parameterId: 'shared', detectorIds: ['a'] },
        { id: 'a2', parameterId: 'shared', detectorIds: ['a'] },
        { id: 'hidden', parameterId: 'hidden', detectorIds: [] },
      ],
      patches: [fixture.model.patches[0]!],
    },
    observations: [observation('a', 0.18)],
  });
  assert.equal(r.status, 'intervals');
  assert.equal(r.structural.status, 'nonidentifiable');
  const hidden = r.intervals!.find((x) => x.parameterId === 'hidden')!,
    shared = r.intervals!.find((x) => x.parameterId === 'shared')!;
  assert.equal(hidden.logRateUpper, null);
  assert.deepEqual(hidden.probabilityInterval, [0, 0.5]);
  assert.ok(shared.probabilityInterval[0] < 0.1 && shared.probabilityInterval[1] > 0.1);
  assert.ok(shared.probabilityInterval[1] - shared.probabilityInterval[0] < 0.005);
});
test('unmodeled visible support, unresolved moments and exhausted propagation budget cannot promote intervals', () => {
  const missing = boundPatchNoiseParameters({
    ...fixture,
    model: { ...fixture.model, mechanisms: [{ id: 'a', parameterId: 'a', detectorIds: ['a'] }] },
  });
  assert.equal(missing.status, 'inconsistent-evidence');
  assert.equal(missing.intervals, null);
  const unresolved = boundPatchNoiseParameters({
    ...fixture,
    observations: [observation('a', 0.5), ...fixture.observations.slice(1)],
  });
  assert.equal(unresolved.status, 'unresolved-moment');
  const budget = boundPatchNoiseParameters({ ...fixture, maxPropagationWork: 1 });
  assert.equal(budget.status, 'budget-exceeded');
  assert.equal(budget.intervals, null);
  assert.throws(
    () => boundPatchNoiseParameters({ ...fixture, observations: fixture.observations.slice(1) }),
    /match/,
  );
});
