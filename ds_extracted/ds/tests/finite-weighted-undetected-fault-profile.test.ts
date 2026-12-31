import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyFiniteWeightedUndetectedFaultProfile,
  type FiniteWeightedFaultProfileRequest,
} from '../src/research/finite-weighted-undetected-fault-profile.js';
import { verifyFiniteWeightedUndetectedFaultProfile } from '../src/research/finite-weighted-undetected-fault-profile-replay.js';
test('detected alternatives cancel across groups but one location cannot supply two alternatives', () => {
  const r: FiniteWeightedFaultProfileRequest = {
    detectorBitCount: 1,
    effectBitCount: 2,
    groups: [
      {
        id: 'a',
        events: [
          { id: 'x', detector: '1', effect: '01', weight: 2 },
          { id: 'z', detector: '1', effect: '10', weight: 1 },
        ],
      },
      { id: 'b', events: [{ id: 'x', detector: '1', effect: '00', weight: 1 }] },
      { id: 'c', events: [{ id: 'x', detector: '0', effect: '10', weight: 5 }] },
    ],
    maximumTransitions: 1000,
    maximumStates: 100,
    maximumIndependentAssignments: 1000,
    maximumIndependentWork: 10000,
  };
  const p = certifyFiniteWeightedUndetectedFaultProfile(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.rows.map((x) => [x.effect, x.minimumWeight]),
    [
      ['00', '0'],
      ['01', '3'],
      ['10', '2'],
      ['11', '8'],
    ],
  );
  assert.equal(
    verifyFiniteWeightedUndetectedFaultProfile(r, p).status,
    'verified-finite-weighted-undetected-fault-profile',
  );
  const bad = structuredClone(p);
  Object.defineProperty(bad.certificate.rows[1]!, 'minimumWeight', { value: '1' });
  assert.equal(verifyFiniteWeightedUndetectedFaultProfile(r, bad).status, 'proof-mismatch');
  assert.equal(
    certifyFiniteWeightedUndetectedFaultProfile({ ...r, maximumStates: 1 }).certificate,
    null,
  );
  assert.equal(
    verifyFiniteWeightedUndetectedFaultProfile({ ...r, maximumIndependentAssignments: 1 }, p)
      .certificate,
    null,
  );
});
test('64 seeded finite grouped weighted profiles agree with full independent assignment enumeration', () => {
  let seed = 47928;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let t = 0; t < 64; t++) {
    const groups = Array.from({ length: 1 + rand(7) }, (_, i) => ({
      id: 'g' + i,
      events: Array.from({ length: 1 + rand(3) }, (_, j) => ({
        id: 'e' + j,
        detector: rand(4).toString(2).padStart(2, '0'),
        effect: rand(8).toString(2).padStart(3, '0'),
        weight: rand(8),
      })),
    }));
    const r = {
        detectorBitCount: 2,
        effectBitCount: 3,
        groups,
        maximumTransitions: 100000,
        maximumStates: 1000,
        maximumIndependentAssignments: 100000,
        maximumIndependentWork: 1000000,
      },
      p = certifyFiniteWeightedUndetectedFaultProfile(r);
    assert.equal(
      verifyFiniteWeightedUndetectedFaultProfile(r, p).status,
      'verified-finite-weighted-undetected-fault-profile',
    );
  }
});
test('strict positive weight truncation independently completes larger cheap-effect space', () => {
  const groups = Array.from({ length: 40 }, (_, i) => ({
    id: 'g' + i,
    events: [{ id: 'x', detector: '0', effect: '1', weight: 1 }],
  }));
  const r = {
      detectorBitCount: 1,
      effectBitCount: 1,
      groups,
      maximumTransitions: 1000,
      maximumStates: 10,
      maximumIndependentAssignments: 100,
      maximumIndependentWork: 10000,
      exclusiveProfileWeightThreshold: 2,
    },
    p = certifyFiniteWeightedUndetectedFaultProfile(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.rows.map((x) => [x.effect, x.minimumWeight]),
    [
      ['0', '0'],
      ['1', '1'],
    ],
  );
  const v = verifyFiniteWeightedUndetectedFaultProfile(r, p);
  assert.equal(v.status, 'verified-finite-weighted-undetected-fault-profile');
  assert.equal(v.certificate?.independentAssignments, '41');
});
