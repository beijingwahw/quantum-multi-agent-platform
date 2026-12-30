import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyFtVectorSyndromeLayout,
  type FtVectorSyndromeLayoutRequest,
} from '../src/research/ft-vector-syndrome-layout.js';
const r: FtVectorSyndromeLayoutRequest = {
  lowering: {
    contextId: 'actual-vector-check-layout',
    physicalQubits: 4,
    vectorRegisterBits: 32,
    addressElementBits: 8,
    registerGrouping: 1,
    maximumPacketsPerCycle: 4,
    maximumOperandLoadsPerCycle: 4,
    maximumReadoutBitsPerCycle: 4,
    operations: Array.from({ length: 2 }, (_, cycle) =>
      [0, 1, 2].map((qubit) => ({
        id: cycle + ':' + qubit,
        cycle,
        opcode: 'measure' as const,
        qubits: [qubit],
        measurementBit: cycle * 3 + qubit,
      })),
    ).flat(),
  },
  previousCycle: 0,
  currentCycle: 1,
  identities: Array.from({ length: 2 }, (_, cycle) =>
    [0, 1, 2].map((q) => ({ operationId: cycle + ':' + q, checkId: 'check:' + q })),
  ).flat(),
  maximumWords: 2,
  maxStates: 1000,
  maxWork: 10000,
};
test('minimum syndrome memory layout is bound to actual verified vector source readout bits and explicit check labels', () => {
  const e = certifyFtVectorSyndromeLayout(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.layout.wordCount, 1);
  assert.equal(e.certificate.layout.sourceGroups, 1);
  assert.equal(e.certificate.registerEvidence.length, 2);
  assert.deepEqual(
    e.certificate.registerEvidence.map((x) => x.classicalBits),
    [
      [0, 1, 2],
      [3, 4, 5],
    ],
  );
  const [p, c] = e.certificate.registerEvidence;
  assert.deepEqual(e.certificate.layout.compiled.execute({ [p!.id]: '5' }, { [c!.id]: '6' }), [
    { word: 0, value: '3' },
  ]);
  assert.throws(
    () => certifyFtVectorSyndromeLayout({ ...r, identities: r.identities.slice(1) }),
    /Missing/,
  );
  assert.equal(
    certifyFtVectorSyndromeLayout({
      ...r,
      lowering: { ...r.lowering, maximumReadoutBitsPerCycle: 2 },
    }).status,
    'source-capacity-refused',
  );
});
