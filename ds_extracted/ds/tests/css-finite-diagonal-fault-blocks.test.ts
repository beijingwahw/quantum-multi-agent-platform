import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enumerateCssFiniteDiagonalFaultBlocks } from '../src/research/css-finite-diagonal-fault-blocks.js';
const r = {
  law: {
    qubits: 2,
    checks: 1,
    locations: ['a', 'b'].map((id) => ({
      id,
      denominator: '2',
      outcomes: [
        { data: '00', syndrome: '0', numerator: '1' },
        { data: '10', syndrome: '0', numerator: '1' },
      ],
    })),
    maxIntegerBits: 100,
    maxStates: 10,
    maxTransitions: 100,
  },
  checkRows: ['11'],
  dataGraph: {
    vertices: 2,
    edges: [{ u: 0, v: 1 }],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  decoder: [
    { syndrome: '0', correction: '00' },
    { syndrome: '1', correction: '10' },
  ],
  propagatedLocationEnvelopes: [
    { id: 'a', propagatedSupport: '10' },
    { id: 'b', propagatedSupport: '10' },
  ],
  retainedRepresentativeClosenessCap: 0,
  minimumLargeComponentSize: 1,
  requiredDensity: { numerator: 1, denominator: 2 },
  maxFamilyWork: 100,
  maxBlockTrials: 100,
  maxBlocks: 100,
  maxRepresentativeWork: 100,
};
test('declared diagonal generator preserves cancelling nonidentity fault locations and exact retained population', () => {
  const a = enumerateCssFiniteDiagonalFaultBlocks(r);
  assert.equal(a.status, 'complete-declared-diagonal-block-enumeration');
  assert.equal(a.certificate?.blocks, 4);
  assert.deepEqual(a.certificate?.densityRequest.blocks.at(-1)?.faultLocationIds, ['a', 'b']);
  assert.equal(a.certificate?.densityRequest.blocks.at(-1)?.correctionSupport, '00');
  assert.equal(a.certificate?.coherentOffDiagonalBlocksEstablished, false);
  assert.equal(
    enumerateCssFiniteDiagonalFaultBlocks({ ...r, maxBlockTrials: 3 }).status,
    'block-trial-budget-exhausted',
  );
  assert.throws(
    () =>
      enumerateCssFiniteDiagonalFaultBlocks({
        ...r,
        propagatedLocationEnvelopes: [
          { id: 'a', propagatedSupport: '01' },
          { id: 'b', propagatedSupport: '10' },
        ],
      }),
    /omits/,
  );
});
