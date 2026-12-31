import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildColorCodeEdgeRiskLedger } from '../src/research/color-code-edge-risk-ledger.js';
test('shared extension charges both parity upper event bounds without assuming independence', () => {
  const edges = [
      ['c', 'x'],
      ['t', 'x'],
      ['x', 'a'],
    ] as const,
    ledger = buildColorCodeEdgeRiskLedger(
      edges,
      [
        { edge: edges[0], xxUpperUnits: 9, zzUpperUnits: 1 },
        { edge: edges[1], xxUpperUnits: 2, zzUpperUnits: 9 },
        { edge: edges[2], xxUpperUnits: 3, zzUpperUnits: 4 },
      ],
      100,
    );
  assert.deepEqual(
    ledger.riskUnits({
      id: 'g',
      controlId: 'C',
      targetId: 'T',
      controlPath: ['c', 'x', 'a'],
      targetPath: ['t', 'x', 'a'],
      controlPhase: 0,
      moveEndpoint: 'target',
    }),
    {
      controlZZUpperUnits: 5,
      targetXXUpperUnits: 5,
      totalUpperUnits: 10,
    },
  );
});
