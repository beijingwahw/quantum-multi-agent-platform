import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFtSyndromeLayout,
  type FtSyndromeLayoutPackingRequest,
} from '../src/research/ft-syndrome-layout-packing.js';
const row = (id: string, start: number, count: number) => ({
  id,
  lanes: Array.from({ length: 32 }, (_, i) =>
    i < start || i >= start + count ? null : id + ':' + (i - start),
  ),
});
const r: FtSyndromeLayoutPackingRequest = {
  previous: [row('a', 0, 20), row('b', 0, 12), row('c', 0, 16)],
  current: [row('a', 3, 20), row('b', 8, 12), row('c', 12, 16)],
  maximumWords: 3,
  maxStates: 100000,
  maxWork: 200000,
};
test('minimum declared source-group-preserving syndrome word layout replays exact complete packed XOR', () => {
  const e = optimizeFtSyndromeLayout(r);
  assert.equal(e.status, 'certified-minimum');
  assert.equal(e.certificate?.wordCount, 2);
  assert.equal(e.certificate?.sourceGroups, 3);
  assert.equal(e.certificate?.compiled.groupedXorOperations, 3);
  assert.equal(e.certificate?.destinations.length, 48);
  const out = e.certificate?.compiled.execute(
    { a: '1048575', b: '4095', c: '65535' },
    { a: '0', b: '0', c: '0' },
  );
  assert.equal(
    out?.reduce((count, w) => count + BigInt(w.value).toString(2).replace(/0/g, '').length, 0),
    48,
  );
  assert.equal(
    optimizeFtSyndromeLayout({ ...r, maximumWords: 1 }).status,
    'no-layout-in-declared-word-range',
  );
  assert.equal(optimizeFtSyndromeLayout({ ...r, maxWork: 1 }).status, 'budget-exhausted');
});

test('indivisible seventeen-bit groups force three words even when total bit capacity suggests two', () => {
  const source = [row('a', 0, 17), row('b', 0, 17), row('c', 0, 17)];
  const target = [row('a', 3, 17), row('b', 6, 17), row('c', 9, 17)];
  const e = optimizeFtSyndromeLayout({ ...r, previous: source, current: target });
  assert.equal(e.status, 'certified-minimum');
  assert.equal(e.certificate?.wordCount, 3);
  assert.equal(e.certificate?.sourceGroups, 3);
  assert.ok((e.certificate?.work ?? 0) > 3);
  assert.equal(
    optimizeFtSyndromeLayout({ ...r, previous: source, current: target, maximumWords: 2 }).status,
    'no-layout-in-declared-word-range',
  );
});
