import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readExportManifest, comparePublicApiManifests } from './public-api-evidence.mjs';
test('public source and declaration explicit values/types have deterministic manifests and runtime checks', () => {
  const a = readExportManifest(
    "export interface Config{}; export {type X, run as execute} from './module.js'; export class Engine {}",
    'src.ts',
  );
  const b = readExportManifest(
    "export interface Config {}\nexport {type X, run as execute} from './module.js';\nexport declare class Engine {};",
    'index.d.ts',
  );
  const p = comparePublicApiManifests(a, b, ['Engine', 'execute']);
  assert.equal(p.status, 'verified-public-api-explicit-manifest');
  assert.equal(comparePublicApiManifests(a, b, ['Engine']).status, 'public-api-manifest-mismatch');
  assert.equal(
    comparePublicApiManifests(a, b, ['Engine', 'execute', 'extra']).status,
    'public-api-manifest-mismatch',
  );
  assert.equal(
    comparePublicApiManifests(a, b.slice(1), ['Engine', 'execute']).identicalManifest,
    false,
  );
});
test('star expansion is not falsely claimed complete by explicit manifest', () => {
  const a = readExportManifest("export * from './x.js'", 'src.ts');
  assert.equal(comparePublicApiManifests(a, a, ['runtime']).starExpansionFullyAuthenticated, false);
});

test('default export assignment is a runtime value', () => {
  const x = readExportManifest('const value=1; export default value;', 'index.ts');
  assert.equal(x[0].exported, 'default');
  assert.equal(x[0].kind, 'value');
});
