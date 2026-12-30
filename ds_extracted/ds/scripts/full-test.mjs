/** The full suite, including timing assertions, without cross-suite timing
 * contention. Long timing lanes run first on a fresh runner; worker-heavy
 * correctness lanes run alone before ordinary suites, without modifying
 * any performance acceptance thresholds.
 * Coverage and shard runners keep their own declared topology. */
import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildFullTestLanes, assertPortableTestCommand } from './full-test-lanes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function testFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...testFiles(path));
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) result.push(relative(root, path));
  }
  return result;
}

const lanes = buildFullTestLanes(testFiles(resolve(root, 'tests')));
const forwarded = process.argv.slice(2);
let failure = 0;
const run = (name, args) => {
  console.log(`\nFull test lane: ${name}`);
  assertPortableTestCommand(process.execPath, args);
  const child = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) failure ||= child.status ?? 1;
};

run('lane preflight', ['--test', 'scripts/full-test-lanes.test.mjs']);
for (const lane of lanes) {
  run(lane.name, ['--import', 'tsx', '--test', ...forwarded, ...lane.files]);
}
process.exitCode = failure;
