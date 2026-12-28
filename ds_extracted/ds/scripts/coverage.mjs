import { mkdir, readdir, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  readProjectCoverage,
  checkProjectCoverage,
  writeProjectCoverage,
} from './coverage-report.mjs';

const options = process.argv.slice(2);
if (options.some((option) => option !== '--ci') || options.length > 1) {
  throw new Error('Expected no arguments or --ci');
}

const root = fileURLToPath(new URL('..', import.meta.url));
const reportsDirectory = resolve(root, 'coverage');
const rawDirectory = resolve(reportsDirectory, 'tmp');
await mkdir(reportsDirectory, { recursive: true });
await rm(rawDirectory, { recursive: true, force: true });
await mkdir(rawDirectory, { recursive: true });
await rm(resolve(reportsDirectory, 'coverage-summary.json'), { force: true });

async function listTestFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listTestFiles(file)));
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) files.push(file);
  }
  return files.sort();
}

// CI runs the long ma-QAOA file independently on the same platform matrix.
// Wall-clock parity assertions also have an uninstrumented test-shards lane.
const args = ['--import', 'tsx', '--test'];
if (options.includes('--ci')) {
  const files = await listTestFiles(resolve(root, 'tests'));
  const longTest = resolve(root, 'tests', 'ma-qaoa-long.test.ts');
  if (!files.includes(longTest)) throw new Error('Missing dedicated ma-QAOA long test');
  args.push('--test-skip-pattern=A/A 效度前置 \\+ 交错 A/B 平价');
  args.push(...files.filter((file) => file !== longTest).map((file) => relative(root, file)));
} else {
  args.push('tests/**/*.test.ts');
}

const tests = spawnSync(process.execPath, args, {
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
