import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyStateVectorNodeMemoryMenu } from '../src/research/state-vector-node-memory-menu.js';
test('exact state-vector node memory accounts for equal-sized distributed buffer and threshold', () => {
  const r = {
      qubits: 30,
      complexAmplitudeBytes: 16,
      nodeMemoryBytes: '17179869184',
      reservedNodeBytes: '1073741824',
      maxNodePower: 4,
      minimumDistributedLocalQubits: 26,
      distributedCommunicationBuffer: true,
    },
    p = certifyStateVectorNodeMemoryMenu(r);
  assert.equal(p.certificate.totalStateBytes, '17179869184');
  assert.equal(p.certificate.minimumAdmittedNodes, 4);
  assert.equal(p.certificate.maximumAdmittedNodes, 16);
  assert.equal(p.certificate.rows[1]?.memoryFits, false);
  assert.equal(p.certificate.rows[2]?.requiredNodeBytes, '9663676416');
});
test('memory-impossible cap and simulator threshold are not hidden as admissible nodes', () => {
  const r = {
    qubits: 30,
    complexAmplitudeBytes: 16,
    nodeMemoryBytes: '17179869184',
    reservedNodeBytes: '1073741824',
    maxNodePower: 1,
    minimumDistributedLocalQubits: 26,
    distributedCommunicationBuffer: true,
  };
  assert.equal(certifyStateVectorNodeMemoryMenu(r).certificate.minimumAdmittedNodes, null);
  assert.equal(
    certifyStateVectorNodeMemoryMenu({ ...r, maxNodePower: 4, minimumDistributedLocalQubits: 29 })
      .certificate.minimumAdmittedNodes,
    null,
  );
});
