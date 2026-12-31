import { it } from 'node:test';
import assert from 'node:assert/strict';
import { subspaceBattery, worstGaps } from './helpers/ma-qaoa-fixtures.js';

it('子空间 6×6 p=2：同向（增益随结构稳健）', () => {
  const r = subspaceBattery(6, 6, 2, 40);
  assert.ok(
    r.multiHits > r.layerHits,
    `命中 ${r.multiHits} 应 > ${r.layerHits}; 最差种子 ${worstGaps(r)}`,
  );
  assert.ok(
    r.multiGap < r.layerGap,
    `差距 ${r.multiGap.toFixed(4)} < ${r.layerGap.toFixed(4)}; 最差种子 ${worstGaps(r)}`,
  );
});
