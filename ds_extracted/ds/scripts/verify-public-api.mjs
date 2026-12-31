import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyPublicApiBuild } from './public-api-evidence.mjs';
import {
  expandPublicApiStarManifest,
  compareExpandedPublicApi,
} from './public-api-star-evidence.mjs';
const root = process.cwd(),
  explicit = await verifyPublicApiBuild(root),
  source = await expandPublicApiStarManifest(resolve(root, 'src/index.ts'), '.ts'),
  declarations = await expandPublicApiStarManifest(resolve(root, 'dist/index.d.ts'), '.d.ts'),
  runtime = await import(pathToFileURL(resolve(root, 'dist/index.js')).href),
  expanded = compareExpandedPublicApi(source, declarations, Object.keys(runtime));
const status =
  explicit.status === 'verified-public-api-explicit-manifest' &&
  expanded.status === 'verified-complete-local-public-api-stars'
    ? 'verified-public-api-build'
    : 'public-api-build-mismatch';
console.log(JSON.stringify({ status, explicit, expanded }, null, 2));
if (status !== 'verified-public-api-build') process.exitCode = 1;
