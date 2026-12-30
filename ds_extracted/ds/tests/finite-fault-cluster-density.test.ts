import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteFaultClusterDensity } from '../src/research/finite-fault-cluster-density.js';
const r = {
  vertices: 4,
  edges: [
    { u: 0, v: 1 },
    { u: 2, v: 3 },
  ],
  locations: [{ id: 'joint', propagatedSupport: '1010' }],
  blocks: [
    {
      id: 'block',
      faultLocationIds: ['joint'],
      residualSupports: ['0101'],
      correctionSupport: '0000',
    },
  ],
  minimumLargeComponentSize: 2,
  requiredDensity: { numerator: 1, denominator: 3 },
  maxFamilyWork: 100,
};
test('compatible families count one shared disconnected fault only once and expose a weaker exact density', () => {
  const p = certifyFiniteFaultClusterDensity(r);
  assert.equal(p.status, 'density-violated');
  assert.deepEqual(p.certificate?.minimumDensity, { numerator: '1', denominator: '4' });
  assert.equal(p.certificate?.compatibleFamilies, 3);
  assert.equal(p.certificate?.allLocationSupportsConnected, false);
  assert.equal(p.certificate?.worst?.faultLocations, 1);
  assert.equal(p.certificate?.worst?.vertices, 4);
  const relaxed = certifyFiniteFaultClusterDensity({
    ...r,
    requiredDensity: { numerator: 1, denominator: 4 },
  });
  assert.equal(relaxed.status, 'certified-explicit-block-density');
  assert.equal(
    certifyFiniteFaultClusterDensity({ ...r, maxFamilyWork: 1 }).status,
    'family-work-budget-exhausted',
  );
});
test('vacuous small components do not fabricate a positive density witness', () => {
  const p = certifyFiniteFaultClusterDensity({ ...r, minimumLargeComponentSize: 3 });
  assert.equal(p.certificate?.minimumDensity, null);
  assert.equal(p.certificate?.compatibleFamilies, 0);
});
