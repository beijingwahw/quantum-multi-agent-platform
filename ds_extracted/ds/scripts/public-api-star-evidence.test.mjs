import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  expandPublicApiStarManifest,
  compareExpandedPublicApi,
} from './public-api-star-evidence.mjs';
test('expand nested local star declarations, preserve explicit overrides and ignore default', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'public-api-'));
  try {
    await writeFile(
      join(dir, 'index.ts'),
      "export {override} from './a.js';export * from './a.js';export * from './b.js';",
    );
    await writeFile(
      join(dir, 'a.ts'),
      "export const override=1;export interface Config{};export * from './c.js';",
    );
    await writeFile(
      join(dir, 'b.ts'),
      'export const override=2;export default 3;export function run(){}',
    );
    await writeFile(join(dir, 'c.ts'), 'export const nested=1;');
    const a = await expandPublicApiStarManifest(join(dir, 'index.ts'), '.ts');
    assert.deepEqual(a.exports, [
      { name: 'Config', kind: 'type' },
      { name: 'nested', kind: 'value' },
      { name: 'override', kind: 'value' },
      { name: 'run', kind: 'value' },
    ]);
    assert.equal(
      compareExpandedPublicApi(a, a, ['nested', 'override', 'run']).status,
      'verified-complete-local-public-api-stars',
    );
    assert.equal(
      compareExpandedPublicApi(a, a, ['nested', 'override'])
        .completeLocalStarExpansionAuthenticated,
      false,
    );
    await writeFile(join(dir, 'c.ts'), "export * from './index.js';");
    const bad = await expandPublicApiStarManifest(join(dir, 'index.ts'), '.ts');
    assert.equal(bad.fullyResolved, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
