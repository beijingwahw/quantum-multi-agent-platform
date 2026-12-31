import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enumerateCssFiniteDiagonalFaultBlocks } from '../src/research/css-finite-diagonal-fault-blocks.js';
import { verifyCssFiniteDiagonalFaultBlocks } from '../src/research/css-finite-diagonal-fault-blocks-replay.js';
const r = {
  law: {
    qubits: 3,
    checks: 2,
    locations: [
      {
        id: 'a',
        denominator: '2',
        outcomes: [
          { data: '000', syndrome: '00', numerator: '1' },
          { data: '100', syndrome: '01', numerator: '1' },
        ],
      },
      {
        id: 'b',
        denominator: '2',
        outcomes: [
          { data: '000', syndrome: '00', numerator: '1' },
          { data: '100', syndrome: '01', numerator: '1' },
        ],
      },
    ],
    maxIntegerBits: 100,
    maxStates: 100,
    maxTransitions: 100,
  },
  checkRows: ['101', '011'],
  dataGraph: {
    vertices: 3,
    edges: [
      { u: 0, v: 1 },
      { u: 1, v: 2 },
    ],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '01', correction: '010' },
    { syndrome: '11', correction: '001' },
  ],
  propagatedLocationEnvelopes: [
    { id: 'a', propagatedSupport: '100' },
    { id: 'b', propagatedSupport: '100' },
  ],
  retainedRepresentativeClosenessCap: 1,
  minimumLargeComponentSize: 1,
  requiredDensity: { numerator: 1, denominator: 2 },
  maxFamilyWork: 100,
  maxBlockTrials: 100,
  maxBlocks: 100,
  maxRepresentativeWork: 1000,
};
const b = {
  maxLawReplayWork: 1000,
  maxClosenessReplayWork: 1000,
  maxRepresentativeTransitions: 1000,
  maxBlockTrials: 100,
};
test('recursive location replay preserves cancelled faults, original block order and exact population', () => {
  const p = enumerateCssFiniteDiagonalFaultBlocks(r);
  assert.equal(p.certificate?.blocks, 16);
  assert.equal(
    verifyCssFiniteDiagonalFaultBlocks(r, p, b).status,
    'verified-complete-declared-diagonal-population',
  );
  assert.equal(
    verifyCssFiniteDiagonalFaultBlocks(r, p, { ...b, maxBlockTrials: 1 }).status,
    'block-replay-budget-exhausted',
  );
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing certificate');
  forged.certificate.densityRequest = {
    ...forged.certificate.densityRequest,
    blocks: forged.certificate.densityRequest.blocks.slice(0, -1),
  };
  assert.equal(verifyCssFiniteDiagonalFaultBlocks(r, forged, b).status, 'proof-mismatch');
});
