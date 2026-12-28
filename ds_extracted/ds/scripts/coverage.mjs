import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  readProjectCoverage,
  checkProjectCoverage,
  writeProjectCoverage,
} from './coverage-report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const reportsDirectory = resolve(root, 'coverage');
const rawDirectory = resolve(reportsDirectory, 'tmp');
await mkdir(reportsDirectory, { recursive: true });
await rm(rawDirectory, { recursive: true, force: true });
await mkdir(rawDirectory, { recursive: true });
await rm(resolve(reportsDirectory, 'coverage-summary.json'), { force: true });

const tests = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'tests/**/*.test.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_V8_COVERAGE: rawDirectory },
});
if (tests.error) throw tests.error;
if (tests.status !== 0) process.exitCode = tests.status ?? 1;

const coverage = await readProjectCoverage(root, rawDirectory);
writeProjectCoverage(coverage, reportsDirectory);
const failures = checkProjectCoverage(coverage);
for (const failure of failures) console.error(`Coverage gate failed: ${failure}`);
if (failures.length > 0) process.exitCode = 1;
