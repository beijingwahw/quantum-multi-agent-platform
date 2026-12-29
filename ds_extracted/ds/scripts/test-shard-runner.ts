import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildShardPlan } from './shard-plan.js';

const explicitTimeoutMs =
  process.env.TEST_SHARD_TIMEOUT_MS === undefined
    ? undefined
    : Number(process.env.TEST_SHARD_TIMEOUT_MS);
const testNamePattern = process.env.TEST_SHARD_PATTERN;
const testFilePattern = process.env.TEST_SHARD_FILE_PATTERN;
const testExcludePattern = process.env.TEST_SHARD_EXCLUDE_PATTERN;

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

function run(
  file: string,
  timeoutMs: number,
  namePattern?: string,
): Promise<{
  file: string;
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  durationMs: number;
  failureKind: 'passed' | 'timeout' | 'test-failure' | 'signal';
}> {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const args = ['--import', 'tsx', '--test'];
    if (namePattern) args.push(`--test-name-pattern=${namePattern}`);
    args.push(file);
    const child = spawn(process.execPath, args, {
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
      const failureKind = timedOut
        ? 'timeout'
        : code !== 0
          ? 'test-failure'
          : signal !== null
            ? 'signal'
            : 'passed';
      resolve({
        file,
        code,
        signal,
        timedOut,
        durationMs: Math.round(performance.now() - startedAt),
        failureKind,
      });
    });
  });
}

/** Distinguish executor restrictions from assertion failures before spawning shards. */
function preflightChildProcessPipe(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['-e', 'process.stdout.write("pipe-ok")'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    child.once('error', () => {
      finish(false);
    });
    child.once('close', (code) => {
      finish(code === 0);
    });
  });
}

const results = [];
const allTests = await tests(join(process.cwd(), 'tests'));
const matchingFiles =
  testFilePattern ??
  (testNamePattern && allTests.some((file) => file.includes(testNamePattern))
    ? testNamePattern
    : undefined);
const nameFilter = matchingFiles ? undefined : testNamePattern;
const selectedTests = allTests.filter((file) => {
  const included = !matchingFiles || file.includes(matchingFiles);
  const excluded = !!testExcludePattern && file.includes(testExcludePattern);
  return included && !excluded;
});
if (selectedTests.length === 0) {
  throw new Error(`TEST_SHARD_PATTERN matched no test files: ${testNamePattern ?? ''}`);
}
if (!(await preflightChildProcessPipe())) {
  console.log(
    JSON.stringify({ status: 'environment-blocked', reason: 'child-process-pipe-unavailable' }),
  );
  process.exitCode = 2;
  process.exit();
}
for (const { file, timeoutMs } of buildShardPlan(selectedTests, explicitTimeoutMs)) {
  const result = await run(file, timeoutMs, nameFilter);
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
