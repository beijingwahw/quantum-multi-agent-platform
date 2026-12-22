import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const timeoutMs = Number(process.env.TEST_SHARD_TIMEOUT_MS ?? 45_000);
const testNamePattern = process.env.TEST_SHARD_PATTERN;
if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
  throw new Error('TEST_SHARD_TIMEOUT_MS must be a positive integer');

async function tests(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await tests(path)));
    else if (entry.name.endsWith('.test.ts')) out.push(path);
  }
  return out.sort();
}

function run(file: string): Promise<{
  file: string;
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
}> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--test', file], {
      stdio: 'inherit',
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2_000).unref();
    }, timeoutMs);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ file, code, signal, timedOut });
    });
  });
}

const results = [];
const allTests = await tests(join(process.cwd(), 'tests'));
const selectedTests = testNamePattern
  ? allTests.filter((file) => file.includes(testNamePattern))
  : allTests;
if (selectedTests.length === 0) {
  throw new Error(`TEST_SHARD_PATTERN matched no test files: ${testNamePattern ?? ''}`);
}
for (const file of selectedTests) {
  const result = await run(file);
  results.push(result);
  console.log(JSON.stringify(result));
}
const failed = results.filter((x) => x.code !== 0 || x.timedOut);
console.log(
  JSON.stringify({
    pass: results.length - failed.length,
    fail: failed.length,
    total: results.length,
  }),
);
process.exitCode = failed.length ? 1 : 0;
