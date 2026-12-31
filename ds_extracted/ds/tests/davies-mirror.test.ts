import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyDaviesMirror, type DaviesMirrorRequest } from '../src/research/davies-mirror.js';
const r: DaviesMirrorRequest = {
  qubits: 1,
  stabilizers: [{ pauli: 'Z', sign: 1 }],
  odds: { numerator: 11, denominator: 10 },
  logSeriesTerms: 16,
  maxErrorConfigurations: 4096,
};
const num = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('single check exact heat-bath quotient, charged floor and strict high-temperature condition', () => {
  const a = certifyDaviesMirror(r);
  assert.equal(a.ell, 1);
  assert.equal(a.w, 1);
  assert.equal(a.logicalQubits, 0);
  assert.equal(a.highTemperature, 'certified');
  assert.equal(a.quotient!.states, 2);
  assert.equal(a.quotient!.rawConfigurations, 4);
  assert.equal(num(a.gammaMin), 10 / 21);
  assert.ok(Math.abs(num(a.chargedGapLower) - 50 / 231) < 1e-15);
  assert.ok(num(a.quotient!.unchargedGapLower) > 0 && num(a.quotient!.unchargedGapLower) <= 1);
  assert.ok(num(a.logOddsInterval.lower) <= Math.log(1.1) + 1e-15);
  assert.ok(num(a.logOddsInterval.upper) >= Math.log(1.1) - 1e-15);
});
test('signed stabilizer dependency, commutation and Y-component locality are verified', () => {
  assert.throws(
    () =>
      certifyDaviesMirror({
        ...r,
        stabilizers: [
          { pauli: 'X', sign: 1 },
          { pauli: 'Z', sign: 1 },
        ],
      }),
    /Noncommuting/,
  );
  assert.throws(
    () =>
      certifyDaviesMirror({
        ...r,
        qubits: 2,
        stabilizers: [
          { pauli: 'XX', sign: 1 },
          { pauli: 'YY', sign: 1 },
          { pauli: 'ZZ', sign: 1 },
        ],
      }),
    /-I/,
  );
  const a = certifyDaviesMirror({
    ...r,
    qubits: 2,
    stabilizers: [
      { pauli: 'XX', sign: 1 },
      { pauli: 'YY', sign: 1 },
      { pauli: 'ZZ', sign: -1 },
    ],
  });
  assert.equal(a.stabilizerRank, 2);
  assert.equal(a.ell, 3);
  assert.equal(a.w, 2);
  assert.equal(a.quotient!.states, 4);
  assert.ok(a.quotient!.independentDetailedBalance);
});
test('outside high-temperature condition does not fabricate a global floor without bounded quotient', () => {
  const a = certifyDaviesMirror({
    ...r,
    odds: { numerator: 2, denominator: 1 },
    maxErrorConfigurations: 1,
  });
  assert.equal(a.highTemperature, 'outside-sufficient-condition');
  assert.equal(a.quantumGapLower, null);
  assert.ok(num(a.chargedGapLower) > 0);
  const b = certifyDaviesMirror({ ...r, odds: { numerator: 2, denominator: 1 } });
  assert.ok(num(b.quantumGapLower!) > 0);
});
