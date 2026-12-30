import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyLogicalCircuitLedger,
  type CertifiedLogicalCircuitLedgerRequest,
} from '../src/research/certified-logical-circuit-ledger.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const gate = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  physicalUnitary: flip(4, 2),
  intendedLogicalUnitary: flip(2, 1),
  postGateNoise: [
    { id: 'I', matrix: flip(4, 0), weight: f(3, 4) },
    { id: 'ancilla-X', matrix: flip(4, 1), weight: f(1, 4) },
  ],
  maxRationalBits: 256,
  maxWork: 100000,
};
const r: CertifiedLogicalCircuitLedgerRequest = {
  assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage',
  gates: [gate, gate],
  intendedComposite: flip(2, 0),
  maxRationalBits: 256,
  maxWork: 1000000,
};
test('two recovered logical X stages compose exact identity and charge sequential environment reuse separately', () => {
  const e = certifyLogicalCircuitLedger(r);
  assert.equal(e.status, 'exact-logical-circuit-certified');
  if (e.status !== 'exact-logical-circuit-certified')
    throw new Error('Expected complete circuit ledger');
  assert.equal(e.ledger.recoveryResources.peakReusableEnvironmentQubits, 1);
  assert.equal(e.ledger.recoveryResources.totalSequentialEnvironmentQubitUses, 2);
  assert.equal(
    certifyLogicalCircuitLedger({ ...r, intendedComposite: flip(2, 1) }).status,
    'intended-composite-not-matched',
  );
});
test('code-basis drift, failing stage, and total-work exhaustion are explicit', () => {
  assert.throws(
    () =>
      certifyLogicalCircuitLedger({
        ...r,
        gates: [gate, { ...gate, codeVectors: [basis(4, 2), basis(4, 0)] }],
      }),
    /code basis/,
  );
  assert.equal(
    certifyLogicalCircuitLedger({ ...r, gates: [gate, { ...gate, physicalUnitary: flip(4, 1) }] })
      .status,
    'logical-circuit-stage-not-certified',
  );
  assert.equal(
    certifyLogicalCircuitLedger({ ...r, maxWork: 1 }).status,
    'circuit-work-budget-exhausted',
  );
});
