import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyStateVectorNodeMemoryMenu } from '../src/research/state-vector-node-memory-menu.js';
import { verifyStateVectorNodeMemoryMenu } from '../src/research/state-vector-node-memory-menu-replay.js';
test('independent divide-by-rank accounting rejects a fabricated missing communication buffer', () => {
  const r = {
      qubits: 30,
      complexAmplitudeBytes: 16,
      nodeMemoryBytes: '17179869184',
      reservedNodeBytes: '1073741824',
      maxNodePower: 4,
      minimumDistributedLocalQubits: 26,
      distributedCommunicationBuffer: true,
    },
    p = certifyStateVectorNodeMemoryMenu(r),
    a = verifyStateVectorNodeMemoryMenu(r, p);
  assert.equal(a.status, 'verified-state-vector-node-memory-menu');
  assert.deepEqual(a.certificate?.admittedNodes, [4, 8, 16]);
  const bad = structuredClone(p);
  bad.certificate.rows[1]!.communicationBufferBytes = '0';
  assert.equal(verifyStateVectorNodeMemoryMenu(r, bad).status, 'proof-mismatch');
});
