import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactSmallCatalystReturn,
  type ExactSmallCatalystReturnRequest,
} from '../src/research/exact-small-catalyst-return.js';
import { verifyExactSmallCatalystReturn } from '../src/research/exact-small-catalyst-return-replay.js';
import type { CatalystCyclotomicInput } from '../src/research/bounded-catalyst-cyclotomic.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator }),
  z = (re: number, rs = 0, im = 0, is = 0, d = 1): CatalystCyclotomicInput => ({
    real: { rational: f(re, d), sqrt2: f(rs, d) },
    imaginary: { rational: f(im, d), sqrt2: f(is, d) },
  });
test('CNOT phase kickback exact catalyst return, and non-eigenstate fails factor return', () => {
  const r: ExactSmallCatalystReturnRequest = {
    circuit: {
      logicalQubits: 2,
      operations: [{ id: 'cx', gate: 'cx', qubits: [0, 1] }],
      maxRationalBits: 512,
      maxWork: 10000,
    },
    catalyst: [z(1), z(-1)],
    phaseZero: z(1),
    phaseOne: z(-1),
    maximumReturnWork: 10000,
  };
  const p = certifyExactSmallCatalystReturn(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.onlineTCount, 0);
  assert.equal(verifyExactSmallCatalystReturn(r, p).status, 'verified-exact-small-catalyst-return');
  assert.equal(certifyExactSmallCatalystReturn({ ...r, catalyst: [z(1), z(0)] }).certificate, null);
  assert.equal(
    verifyExactSmallCatalystReturn({ ...r, phaseOne: z(1) }, p).status,
    'proof-mismatch',
  );
  assert.throws(() => certifyExactSmallCatalystReturn({ ...r, phaseOne: z(2) }), /unit modulus/);
});
test('nonstabilizer projective H eigenstate exact return via counted two-T controlled H circuit', () => {
  const ops: ExactSmallCatalystReturnRequest['circuit']['operations'] = [
    { id: 's0', gate: 'sdg', qubits: [1] },
    { id: 'h0', gate: 'h', qubits: [1] },
    { id: 't0', gate: 'tdg', qubits: [1] },
    { id: 'h1', gate: 'h', qubits: [1] },
    { id: 's1', gate: 's', qubits: [1] },
    { id: 'cz', gate: 'cz', qubits: [0, 1] },
    { id: 's2', gate: 'sdg', qubits: [1] },
    { id: 'h2', gate: 'h', qubits: [1] },
    { id: 't1', gate: 't', qubits: [1] },
    { id: 'h3', gate: 'h', qubits: [1] },
    { id: 's3', gate: 's', qubits: [1] },
  ];
  const r: ExactSmallCatalystReturnRequest = {
    circuit: { logicalQubits: 2, operations: ops, maxRationalBits: 1024, maxWork: 100000 },
    catalyst: [z(1), z(-1, -1)],
    phaseZero: z(1),
    phaseOne: z(-1),
    maximumReturnWork: 100000,
  };
  const p = certifyExactSmallCatalystReturn(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.onlineTCount, 2);
  assert.equal(p.certificate.offlineCatalystPreparationEstablished, false);
  assert.equal(verifyExactSmallCatalystReturn(r, p).status, 'verified-exact-small-catalyst-return');
  const bad = structuredClone(p);
  bad.certificate.onlineTCount = 0;
  assert.equal(verifyExactSmallCatalystReturn(r, bad).status, 'proof-mismatch');
  assert.equal(certifyExactSmallCatalystReturn({ ...r, maximumReturnWork: 1 }).certificate, null);
  assert.throws(
    () =>
      certifyExactSmallCatalystReturn({
        ...r,
        circuit: {
          ...r.circuit,
          logicalQubits: 3,
          operations: [{ id: 'ccz', gate: 'ccz', qubits: [0, 1, 2] }],
        },
        catalyst: [z(1), z(0), z(0), z(0)],
      }),
    /no uncounted CCZ/,
  );
});

test('theta-cache cannot defer return check until later calls or accept first-call reduced data identity', () => {
  const r: ExactSmallCatalystReturnRequest = {
    circuit: {
      logicalQubits: 2,
      operations: [
        { id: 'conditional', gate: 'cx', qubits: [1, 0] },
        { id: 'flip-cache', gate: 'x', qubits: [1] },
      ],
      maxRationalBits: 512,
      maxWork: 10000,
    },
    catalyst: [z(1), z(0)],
    phaseZero: z(1),
    phaseOne: z(1),
    maximumReturnWork: 10000,
  };
  // First call preserves the reduced data state but flips the catalyst;
  // a second call flips the data while returning the catalyst. The exact
  // one-call factor check must withhold before any amortization.
  assert.equal(
    certifyExactSmallCatalystReturn(r).status,
    'exact-small-catalyst-factor-return-not-established',
  );
  const doubled = {
    ...r,
    circuit: {
      ...r.circuit,
      operations: [
        ...r.circuit.operations,
        ...r.circuit.operations.map((op) => ({ ...op, id: op.id + '2' })),
      ],
    },
  };
  assert.equal(certifyExactSmallCatalystReturn(doubled).certificate, null);
});
