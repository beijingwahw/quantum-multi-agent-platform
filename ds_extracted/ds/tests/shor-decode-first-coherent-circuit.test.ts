import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shorDecodeFirstCoherentCircuit } from '../src/research/shor-decode-first-coherent-circuit.js';
test('logical Shor decode-first coherent plan reproduces nine-qubit 8 CX, 3 H, 4 CCX resource counts', () => {
  const p = shorDecodeFirstCoherentCircuit(),
    g = p.recovery;
  assert.equal(g.filter((x) => x.kind === 'cx').length, 8);
  assert.equal(g.filter((x) => x.kind === 'h').length, 3);
  assert.equal(g.filter((x) => x.kind === 'ccx').length, 4);
  assert.equal(p.encoder.length, 11);
  assert.equal(g.length, 15);
});
