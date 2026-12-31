import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectFiniteBinaryPolicyVariableOrderMenu,
  type FiniteBinaryPolicyVariableOrderMenuRequest,
} from '../src/research/finite-binary-policy-variable-order-menu.js';
import {
  verifyFiniteBinaryPolicyVariableOrderMenu,
  resolveVerifiedFiniteBinaryPolicyVariableOrderRecord,
} from '../src/research/finite-binary-policy-variable-order-menu-replay.js';
test('selector-first binary decision order reduces portable storage and preserves every original word', () => {
  const entries = Array.from({ length: 8 }, (_, i) => {
    const record = i.toString(2).padStart(3, '0'),
      action = (record.startsWith('1') ? record[1] : record[2]) === '1' ? 'B' : 'A';
    return { record, action };
  });
  const r: FiniteBinaryPolicyVariableOrderMenuRequest = {
    original: { inputBitCount: 3, entries, maximumNodes: 64, maximumWork: 10000 },
    maximumEncodedBytes: 10000,
    completeRecordAvailableTick: 0,
    bitTestTicks: 1,
    terminalServiceTicks: 1,
    latestLookupCompleteTick: 10,
    candidates: [
      { id: 'selector-last', bitOrder: [1, 2, 0] },
      { id: 'selector-first', bitOrder: [0, 1, 2] },
    ],
    maximumAggregateDeclaredWork: 100000,
  };
  const p = selectFiniteBinaryPolicyVariableOrderMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'selector-first');
  assert.ok(p.certificate.rows[1]!.encodedBytes! < p.certificate.rows[0]!.encodedBytes!);
  assert.equal(
    verifyFiniteBinaryPolicyVariableOrderMenu(r, p).status,
    'independently-verified-finite-binary-policy-variable-order-menu',
  );
  for (const row of entries)
    assert.equal(
      resolveVerifiedFiniteBinaryPolicyVariableOrderRecord(r, p, row.record).action,
      row.action,
    );
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'selector-last';
  assert.equal(verifyFiniteBinaryPolicyVariableOrderMenu(r, bad).status, 'proof-mismatch');
  assert.throws(
    () =>
      selectFiniteBinaryPolicyVariableOrderMenu({
        ...r,
        candidates: [{ id: 'invalid', bitOrder: [0, 0, 1] }],
      }),
    /permutation/,
  );
});
