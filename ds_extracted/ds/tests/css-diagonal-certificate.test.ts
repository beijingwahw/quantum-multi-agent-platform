import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssDiagonalAction,
  type CssDiagonalCertificateRequest,
} from '../src/research/css-diagonal-certificate.js';

const steaneRows = ['0001111', '0110011', '1010101'];
const steane: CssDiagonalCertificateRequest = {
  physicalQubits: 7,
  xChecks: steaneRows,
  zChecks: steaneRows,
  logicalX: ['1111111'],
  modulus: 4,
  phaseTerms: Array.from({ length: 7 }, (_, q) => ({ qubits: [q], exponent: 1 })),
  maxBasisStates: 64,
  maxPhaseTermChecks: 1000,
  expectedLogicalPhases: [0, 3],
};

test('certifies the Steane transversal S dagger logical action and rejects transversal T', () => {
  const accepted = certifyCssDiagonalAction(steane);
  assert.equal(accepted.status, 'certified');
  assert.equal(accepted.singleQubitTransversal, true);
  assert.deepEqual(accepted.logicalPhases, [0, 3]);
  assert.equal(accepted.matchesExpected, true);
  assert.equal(accepted.checkedBasisStates, 16);
  const rejected = certifyCssDiagonalAction({
    ...steane,
    modulus: 8,
    expectedLogicalPhases: [0, 1],
  });
  assert.equal(rejected.status, 'not-preserved');
  assert.equal(rejected.logicalPhases, null);
  assert.equal(rejected.witness?.logicalIndex, 0);
  assert.equal(rejected.witness?.expectedExponent, 0);
  assert.equal(rejected.witness?.observedExponent, 4);
});

function reedMullerZRows(): string[] {
  // Independent fixture construction: enumerate even subsets of the 15 nonzero
  // F2^4 labels with XOR zero, and retain a basis by explicit span membership.
  const spanZ = new Set([0]);
  const rows: number[] = [];
  for (let mask = 1; mask < 1 << 15 && rows.length < 10; mask++) {
    let parity = 0;
    let labelXor = 0;
    for (let i = 0; i < 15; i++)
      if (mask & (1 << i)) {
        parity ^= 1;
        labelXor ^= i + 1;
      }
    if (parity || labelXor || spanZ.has(mask)) continue;
    rows.push(mask);
    for (const v of [...spanZ]) spanZ.add(v ^ mask);
  }
  assert.equal(rows.length, 10);
  return rows.map((mask) => Array.from({ length: 15 }, (_, i) => String((mask >> i) & 1)).join(''));
}

test('certifies a genuine non-Clifford transversal logical action on the 15-qubit Reed-Muller CSS code', () => {
  const result = certifyCssDiagonalAction({
    physicalQubits: 15,
    xChecks: Array.from({ length: 4 }, (_, bit) =>
      Array.from({ length: 15 }, (_, q) => String(((q + 1) >> bit) & 1)).join(''),
    ),
    zChecks: reedMullerZRows(),
    logicalX: ['1'.repeat(15)],
    modulus: 8,
    phaseTerms: Array.from({ length: 15 }, (_, q) => ({ qubits: [q], exponent: 1 })),
    maxBasisStates: 32,
    maxPhaseTermChecks: 480,
    expectedLogicalPhases: [0, 7],
  });
  assert.equal(result.status, 'certified');
  assert.equal(result.singleQubitTransversal, true);
  assert.deepEqual(result.logicalPhases, [0, 7]);
  assert.equal(result.plannedBasisStates, '32');
  assert.equal(result.plannedPhaseTermChecks, '480');
});

test('checks logical multi-qubit phases and ignores only the common global phase', () => {
  const p: CssDiagonalCertificateRequest = {
    physicalQubits: 4,
    xChecks: ['1111'],
    zChecks: ['1111'],
    logicalX: ['1100', '1010'],
    modulus: 4,
    phaseTerms: [
      { qubits: [], exponent: -1 },
      ...Array.from({ length: 4 }, (_, q) => ({ qubits: [q], exponent: 1 })),
    ],
    maxBasisStates: 8,
    maxPhaseTermChecks: 40,
    expectedLogicalPhases: [1, 3, 3, 3],
  };
  const result = certifyCssDiagonalAction(p);
  assert.equal(result.status, 'certified');
  assert.deepEqual(result.logicalPhases, [0, 2, 2, 2]);
  const wrong = certifyCssDiagonalAction({ ...p, expectedLogicalPhases: [0, 2, 2, 0] });
  assert.equal(wrong.status, 'logical-target-mismatch');
  assert.equal(wrong.matchesExpected, false);
  assert.deepEqual(wrong.witness, { logicalIndex: 3, expectedExponent: 0, observedExponent: 2 });
  const ccz = certifyCssDiagonalAction({
    physicalQubits: 3,
    xChecks: [],
    zChecks: [],
    logicalX: ['100', '010', '001'],
    modulus: 2,
    phaseTerms: [{ qubits: [0, 1, 2], exponent: 1 }],
    maxBasisStates: 8,
    maxPhaseTermChecks: 8,
  });
  assert.equal(ccz.status, 'certified');
  assert.equal(ccz.singleQubitTransversal, false);
  assert.deepEqual(ccz.logicalPhases, [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(ccz.matchesExpected, null);
});

test('refuses incomplete code data, malformed phase terms and unbounded enumeration', () => {
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, xChecks: [steaneRows[0]!, steaneRows[0]!] }),
    /independent/,
  );
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, zChecks: ['1000000'] }),
    /commute|logical X/,
  );
  assert.throws(() => certifyCssDiagonalAction({ ...steane, logicalX: ['0001111'] }), /logical X/);
  assert.throws(() => certifyCssDiagonalAction({ ...steane, xChecks: ['not-bit'] }), /binary row/);
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, phaseTerms: [{ qubits: [0, 0], exponent: 1 }] }),
    /phase term/,
  );
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, phaseTerms: [{ qubits: [7], exponent: 1 }] }),
    /qubit/,
  );
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, phaseTerms: [{ qubits: [], exponent: 0.5 }] }),
    /phase term/,
  );
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, expectedLogicalPhases: [0] }),
    /cover all/,
  );
  assert.throws(
    () => certifyCssDiagonalAction({ ...steane, maxBasisStates: Number.MAX_SAFE_INTEGER }),
    /work budget/,
  );
  for (const p of [
    { ...steane, maxBasisStates: 15 },
    { ...steane, maxPhaseTermChecks: 111 },
  ]) {
    const blocked = certifyCssDiagonalAction(p);
    assert.equal(blocked.status, 'budget-exceeded');
    assert.equal(blocked.checkedBasisStates, 0);
    assert.equal(blocked.logicalPhases, null);
  }
});
