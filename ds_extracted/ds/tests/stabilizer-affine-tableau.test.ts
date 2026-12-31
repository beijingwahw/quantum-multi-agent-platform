import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPureStabilizerAffineSupport,
  classifyStabilizerTableauZAction,
  type SignedStabilizerGenerator,
  type PureStabilizerAffineCertificate,
} from '../src/research/stabilizer-affine-tableau.js';
const row = (xMask: string, zMask: string, phaseExponent = 0): SignedStabilizerGenerator => ({
  xMask,
  zMask,
  phaseExponent,
});
const evenBell = [row('11', '00'), row('00', '11')];
const oddBell = [row('11', '00'), row('11', '11', 2)];
const phaseBell = [row('11', '01', 1), row('00', '11')];
const graph = [row('10', '01'), row('01', '10')];

/** Independent group-action test: compute amplitudes from the certificate in
 * the physical basis and apply each original signed generator to every word. */
function verifyByEnumeration(
  c: PureStabilizerAffineCertificate,
  generators: readonly SignedStabilizerGenerator[],
) {
  const mod4 = (value: number) => ((value % 4) + 4) % 4;
  const support = c.support;
  const dimension = support.generators.length;
  const states = new Map<string, number>();
  for (let word = 0; word < 2 ** dimension; word++) {
    const y = Array.from({ length: dimension }, (_, i) => (word >> i) & 1);
    const x = [...support.offset]
      .map((bit, i) =>
        String(support.generators.reduce((v, g, j) => v ^ (Number(g[i]) & y[j]!), Number(bit))),
      )
      .join('');
    const phase = mod4(
      c.linearPhaseExponents.reduce((v, k, j) => v + k * y[j]!, 0) +
        2 * c.quadraticPhasePairs.reduce((v, [i, j]) => v + y[i]! * y[j]!, 0),
    );
    assert.equal(states.has(x), false);
    states.set(x, phase);
  }
  for (const generator of generators)
    for (const [x, phase] of states) {
      const target = [...x]
        .map((bit, i) => String(Number(bit) ^ Number(generator.xMask[i])))
        .join('');
      const dot = [...x].reduce((p, v, i) => p ^ (Number(v) & Number(generator.zMask[i])), 0);
      assert.equal(states.get(target), mod4(phase + generator.phaseExponent + 2 * dot));
    }
  assert.equal(states.size, 2 ** dimension);
}

test('retains signed row multiplication and relative phases of even and odd Bell states', () => {
  const even = certifyPureStabilizerAffineSupport(2, evenBell);
  assert.deepEqual(even.support, { offset: '00', generators: ['11'] });
  assert.deepEqual(even.linearPhaseExponents, [0]);
  const odd = certifyPureStabilizerAffineSupport(2, oddBell);
  assert.deepEqual(odd.support, { offset: '01', generators: ['11'] });
  assert.deepEqual(odd.diagonalConstraints, [{ zMask: '11', parity: 1 }]);
  const phase = certifyPureStabilizerAffineSupport(2, phaseBell);
  assert.deepEqual(phase.linearPhaseExponents, [1]);
  for (const [certificate, rows] of [
    [even, evenBell],
    [odd, oddBell],
    [phase, phaseBell],
  ] as const)
    verifyByEnumeration(certificate, rows);
});

test('derives quadratic graph-state phase and computational basis offsets', () => {
  const pair = certifyPureStabilizerAffineSupport(2, graph);
  assert.deepEqual(pair.support, { offset: '00', generators: ['10', '01'] });
  assert.deepEqual(pair.linearPhaseExponents, [0, 0]);
  assert.deepEqual(pair.quadraticPhasePairs, [[0, 1]]);
  verifyByEnumeration(pair, graph);
  const basisRows = [row('00', '10', 2), row('00', '01')];
  const basis = certifyPureStabilizerAffineSupport(2, basisRows);
  assert.deepEqual(basis.support, { offset: '10', generators: [] });
  verifyByEnumeration(basis, basisRows);
});

test('independently checks every graph-state amplitude across deterministic graph and phase fixtures', () => {
  let seed = 19;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let n = 1; n <= 6; n++)
    for (let trial = 0; trial < 5; trial++) {
      const adjacency = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          adjacency[i]![j] = adjacency[j]![i] = random() < 0.5 ? 1 : 0;
      const generators = Array.from({ length: n }, (_, i) => {
        const z = adjacency[i]!.slice();
        const localPhase = Math.floor(random() * 4);
        z[i] = localPhase % 2;
        return row(
          Array.from({ length: n }, (_, j) => (i === j ? '1' : '0')).join(''),
          z.join(''),
          localPhase,
        );
      });
      const cert = certifyPureStabilizerAffineSupport(n, generators);
      verifyByEnumeration(cert, generators);
    }
});

test('rejects incomplete, non-Hermitian, anticommuting, dependent and malformed claims', () => {
  assert.throws(() => certifyPureStabilizerAffineSupport(2, [evenBell[0]!]), /exactly n/);
  assert.throws(() => certifyPureStabilizerAffineSupport(1, [row('1', '1', 0)]), /Hermitian/);
  assert.throws(
    () => certifyPureStabilizerAffineSupport(2, [row('10', '00'), row('00', '10')]),
    /commute/,
  );
  assert.throws(
    () => certifyPureStabilizerAffineSupport(2, [row('11', '00'), row('11', '00', 2)]),
    /independent/,
  );
  assert.throws(() => certifyPureStabilizerAffineSupport(1, [row('2', '0')]), /binary row/);
  assert.throws(
    () => certifyPureStabilizerAffineSupport(1, [row('1', '0', NaN)]),
    /phase exponent/,
  );
});

test('classifies phase action from an actual ideal signed tableau rather than an assumed affine support', () => {
  const cancelled = classifyStabilizerTableauZAction(
    2,
    oddBell,
    [
      { id: 'a', zMask: '10', quarterTurns: 1 },
      { id: 'b', zMask: '01', quarterTurns: 1 },
    ],
    10,
  );
  assert.equal(cancelled.action.status, 'stabilizer-preserving');
  assert.deepEqual(cancelled.initialState.support, { offset: '01', generators: ['11'] });
  const magic = classifyStabilizerTableauZAction(
    2,
    oddBell,
    [{ id: 'a', zMask: '10', quarterTurns: 1 }],
    10,
  );
  assert.equal(magic.action.status, 'nonstabilizer-generating');
  assert.deepEqual(magic.action.witness, {
    freeIndices: [0],
    coefficientModulo16: 14,
    requiredDivisor: 4,
  });
});
