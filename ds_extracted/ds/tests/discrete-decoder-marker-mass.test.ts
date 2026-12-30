import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDiscreteDecoderMarkerMass } from '../src/research/discrete-decoder-marker-mass.js';
import { freezeDecoderAuditMarker } from '../src/research/frozen-decoder-audit-marker.js';
import { freezeMultiSectorDecoderAudit } from '../src/research/multi-sector-decoder-audit.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
test('discrete ticket quantization bound equals exact enumeration and both frozen marker variants', () => {
  const proof = certifyDiscreteDecoderMarkerMass(
    [{ faultMass: f(3, 5), markThreshold: f(2, 3) }],
    2,
    128,
  );
  assert.deepEqual(proof.idealContinuousMarkedMass, f(2, 5));
  assert.deepEqual(proof.discreteMarkedMass, f(3, 10));
  assert.deepEqual(proof.exactQuantizationLoss, f(1, 10));
  const model = {
    contextId: 'quantization-test',
    syndromeBits: 0,
    maxRationalBits: 128,
    groups: [
      {
        id: 'g',
        outcomes: [
          { id: 'A', syndrome: '', logical: 0 as const, probability: f(2, 5) },
          { id: 'B', syndrome: '', logical: 1 as const, probability: f(3, 5) },
        ],
      },
    ],
  };
  const marker = freezeDecoderAuditMarker(
    model,
    [{ syndrome: '', prediction: 0, foundConfigurations: [['A'], ['B']] }],
    4,
  );
  assert.deepEqual(marker.discreteTicketMass(2), proof);
  const multi = freezeMultiSectorDecoderAudit(
    {
      ...model,
      logicalBits: 2,
      groups: [
        {
          id: 'g',
          outcomes: model.groups[0]!.outcomes.map((o) => ({
            id: o.id,
            syndrome: '',
            sector: o.logical === 0 ? '00' : '01',
            probability: o.probability,
          })),
        },
      ],
    },
    [{ syndrome: '', prediction: '00', directions: [[['A'], ['B']]] }],
    4,
  );
  const m = multi.discreteTicketMass(2);
  assert.equal([1, 2, 3, 4].filter((j) => multi.mark(['B'], '00', f(j, 4)).marked).length, 2);
  assert.deepEqual(m.discreteMarkedMass, proof.discreteMarkedMass);
  assert.deepEqual(m.exactQuantizationLoss, proof.exactQuantizationLoss);
  assert.throws(
    () =>
      certifyDiscreteDecoderMarkerMass([{ faultMass: f(3, 5), markThreshold: f(2, 3) }], 0, 128),
    /bounded/,
  );
});
