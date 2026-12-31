import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FiniteQsmDynamicHomeTraceRequest } from '../src/research/finite-qsm-dynamic-home-trace.js';
import { certifyExactSmallQsmDynamicTraceSemantics } from '../src/research/exact-small-qsm-dynamic-trace-semantics.js';
import { verifyExactSmallQsmDynamicTraceSemantics } from '../src/research/exact-small-qsm-dynamic-trace-semantics-replay.js';
const r: FiniteQsmDynamicHomeTraceRequest = {
  access: {
    objectIds: ['a', 'b', 'c'],
    maximumWork: 10000,
    operations: [
      { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
      { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
      { id: 'h', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'local', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
      { id: 'back', gate: 'x', operands: ['a'], durationTicks: 1 },
      { id: 'remote', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
    ],
  },
  initialObjectHomes: [
    { objectId: 'a', siteId: 'A' },
    { objectId: 'b', siteId: 'B' },
    { objectId: 'c', siteId: 'B' },
  ],
  sites: [
    {
      id: 'A',
      maximumDataQubits: 1,
      maximumLiveDestinationAuxiliaries: 1,
      maximumTotalResidentQubits: 2,
    },
    {
      id: 'B',
      maximumDataQubits: 3,
      maximumLiveDestinationAuxiliaries: 1,
      maximumTotalResidentQubits: 3,
    },
  ],
  directBellLinks: [{ a: 'A', b: 'B' }],
  steps: [
    { operationId: 'ab', executionSiteId: 'B', movesBefore: [] },
    { operationId: 'ac', executionSiteId: 'B', movesBefore: [] },
    {
      operationId: 'h',
      executionSiteId: 'B',
      movesBefore: [{ objectId: 'a', destinationSiteId: 'B' }],
    },
    { operationId: 'local', executionSiteId: 'B', movesBefore: [] },
    {
      operationId: 'back',
      executionSiteId: 'A',
      movesBefore: [{ objectId: 'a', destinationSiteId: 'A' }],
    },
    { operationId: 'remote', executionSiteId: 'B', movesBefore: [] },
  ],
  maximumWork: 100000,
};

test('all eight basis states preserve exact amplitudes and clean cat return across reuse and teledata', () => {
  const req = {
    trace: r,
    maximumLiveAuxiliaries: 2,
    maxRationalBits: 512,
    maximumSemanticWork: 100000,
  };
  const proof = certifyExactSmallQsmDynamicTraceSemantics(req);
  assert.ok(proof.certificate);
  assert.equal(proof.certificate.verifiedBasisInputs, 8);
  assert.equal(proof.certificate.peakLiveAuxiliaryQubits, 1);
  assert.equal(
    verifyExactSmallQsmDynamicTraceSemantics(req, proof).status,
    'verified-exact-small-QSM-dynamic-trace-semantics',
  );
  assert.equal(
    verifyExactSmallQsmDynamicTraceSemantics(req, {
      ...proof,
      certificate: { ...proof.certificate, expandedIdealGateCount: 0 },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyExactSmallQsmDynamicTraceSemantics({ ...req, maximumLiveAuxiliaries: 0 }).status,
    'exact-QSM-trace-live-auxiliary-cap-withheld',
  );
  assert.equal(
    certifyExactSmallQsmDynamicTraceSemantics({ ...req, maximumSemanticWork: 1 }).status,
    'exact-QSM-trace-semantic-work-withheld',
  );
});
test('fixed phase gates, Y and SWAP maintain coherent phases and clean retirement', () => {
  const trace = structuredClone(r);
  const tail = [
    { id: 'z', gate: 'z', operands: ['b'], durationTicks: 1 },
    { id: 't', gate: 't', operands: ['a'], durationTicks: 1 },
    { id: 'tdg', gate: 'tdg', operands: ['a'], durationTicks: 1 },
    { id: 's', gate: 's', operands: ['b'], durationTicks: 1 },
    { id: 'sdg', gate: 'sdg', operands: ['c'], durationTicks: 1 },
    { id: 'y', gate: 'y', operands: ['c'], durationTicks: 1 },
    { id: 'swap', gate: 'swap', operands: ['b', 'c'], durationTicks: 1 },
    { id: 'cz', gate: 'cz', operands: ['a', 'b'], durationTicks: 1 },
  ] as const;
  const req = {
    trace: {
      ...trace,
      access: { ...trace.access, operations: [...trace.access.operations, ...tail] },
      steps: [
        ...trace.steps,
        ...tail.map((x) => ({ operationId: x.id, executionSiteId: 'B', movesBefore: [] })),
      ],
    },
    maximumLiveAuxiliaries: 2,
    maxRationalBits: 512,
    maximumSemanticWork: 100000,
  };
  const proof = certifyExactSmallQsmDynamicTraceSemantics(req);
  assert.ok(proof.certificate);
  assert.equal(
    verifyExactSmallQsmDynamicTraceSemantics(req, proof).status,
    'verified-exact-small-QSM-dynamic-trace-semantics',
  );
  const unsupported = {
    ...req,
    trace: {
      ...req.trace,
      access: {
        ...req.trace.access,
        operations: req.trace.access.operations.map((x) =>
          x.id === 't' ? { ...x, gate: 'rz' as const } : x,
        ),
      },
    },
  };
  assert.equal(
    certifyExactSmallQsmDynamicTraceSemantics(unsupported).status,
    'exact-QSM-trace-unsupported-width-or-gate-family-withheld',
  );
});
