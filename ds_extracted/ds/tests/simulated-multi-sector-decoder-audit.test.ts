import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateMultiSectorDecoderAudit,
  type SimulatedMultiSectorDecoderAuditRequest,
} from '../src/research/simulated-multi-sector-decoder-audit.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const a = f(1, 60);
const request: SimulatedMultiSectorDecoderAuditRequest = {
  model: {
    contextId: 'simulated-four-sector',
    syndromeBits: 0,
    logicalBits: 2,
    maxRationalBits: 128,
    groups: [
      {
        id: 'exclusive',
        outcomes: [
          { id: 'A1', syndrome: '', sector: '00', probability: f(2, 10) },
          { id: 'A2', syndrome: '', sector: '00', probability: f(2, 10) },
          { id: 'B', syndrome: '', sector: '01', probability: f(3, 10) },
          { id: 'C', syndrome: '', sector: '10', probability: f(2, 10) },
          { id: 'D', syndrome: '', sector: '11', probability: f(1, 10) },
        ],
      },
    ],
  },
  plans: [
    {
      syndrome: '',
      prediction: '01',
      directions: [
        [['A1'], ['A2'], ['B'], ['C']],
        [['A1'], ['B'], ['C'], ['D']],
      ],
    },
  ],
  maxConfigurations: 20,
  attemptedShots: 256,
  faultSeed: 42,
  markerSeed: 177,
  ticketBits: 16,
  maxRandomWords: 10000,
  confidence: {
    gridBits: 12,
    alphaDecoderUpper: a,
    alphaOptimalLower: a,
    alphaConditionalHeadroom: a,
    maximumFamilyAlpha: f(1, 20),
    maxIntegerBits: 4096,
    maxWork: 200000,
  },
};
test('multi-sector frozen categorical simulation includes every shot and uses overlap-safe marking', () => {
  const report = simulateMultiSectorDecoderAudit(request);
  assert.equal(report.status, 'simulated-audit-certified-under-declared-model');
  assert.ok(report.evidence);
  const e = report.evidence;
  assert.equal(e.attemptedShots, 256);
  assert.ok(e.failures > 0 && e.failures < 256);
  assert.ok(e.markedFailures > 0 && e.markedFailures <= e.failures);
  assert.deepEqual(e.exactFoundUnionOptimalFailureLower, f(3, 5));
  assert.deepEqual(e.idealContinuousTicketMarkedLower, f(3, 5));
  assert.equal(e.empiricalHardwareClaimAllowed, false);
  assert.deepEqual(simulateMultiSectorDecoderAudit(request), report);
  assert.equal(
    simulateMultiSectorDecoderAudit({ ...request, maxRandomWords: 1 }).status,
    'sampling-work-budget-exhausted',
  );
  assert.throws(() => simulateMultiSectorDecoderAudit({ ...request, plans: [] }), /bounded/);
  assert.throws(() => simulateMultiSectorDecoderAudit({ ...request, markerSeed: 42 }), /bounded/);
});
