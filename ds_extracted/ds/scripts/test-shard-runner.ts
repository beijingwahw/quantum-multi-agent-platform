import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  buildShardPlan,
  classifyShardOutcome,
  selectShardTests,
  parseShardSelectionSummary,
} from './shard-plan.js';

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
  failureKind: 'passed' | 'timeout' | 'test-failure' | 'signal' | 'selection-evidence-missing';
  matchedPassed: number | null;
}> {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const args = ['--import', 'tsx', '--test'];
    const selectionDir = namePattern
      ? mkdtempSync(join(tmpdir(), 'qm-shard-selection-'))
      : undefined;
    const summaryFile = selectionDir ? join(selectionDir, 'summary.jsonl') : undefined;
    if (namePattern && summaryFile)
      args.push(
        `--test-name-pattern=${namePattern}`,
        '--test-reporter=spec',
        '--test-reporter-destination=stdout',
        `--test-reporter=${fileURLToPath(new URL('./shard-selection-reporter.mjs', import.meta.url))}`,
        `--test-reporter-destination=${summaryFile}`,
      );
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
      let failureKind:
        'passed' | 'timeout' | 'test-failure' | 'signal' | 'selection-evidence-missing' =
        classifyShardOutcome(code, signal, timedOut);
      let matchedPassed: number | null = null;
      if (selectionDir && summaryFile) {
        try {
          if (failureKind === 'passed')
            matchedPassed = parseShardSelectionSummary(readFileSync(summaryFile, 'utf8'), file);
        } catch {
          if (failureKind === 'passed') failureKind = 'selection-evidence-missing';
        } finally {
          rmSync(selectionDir, { recursive: true, force: true });
        }
      }
      resolve({
        file,
        code,
        signal,
        timedOut,
        durationMs: Math.round(performance.now() - startedAt),
        failureKind,
        matchedPassed,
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
const { selectedTests, nameFilter } = selectShardTests(
  allTests,
  testFilePattern,
  testNamePattern,
  testExcludePattern,
);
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
const failed = results.filter((x) => x.failureKind !== 'passed');
const matchedPassed = results.reduce((sum, row) => sum + (row.matchedPassed ?? 0), 0);
const emptyNameSelection = !!nameFilter && matchedPassed === 0;
const noMatchShards = nameFilter
  ? results.filter((row) => row.failureKind === 'passed' && row.matchedPassed === 0).length
  : 0;
if (emptyNameSelection) console.error('Named shard selection ran no passing test: ' + nameFilter);
console.log(
  JSON.stringify({
    pass: results.length - failed.length - noMatchShards,
    fail: failed.length,
    total: results.length,
    ...(nameFilter ? { matchedPassed, noMatchShards, emptyNameSelection } : {}),
  }),
);
process.exitCode = failed.length || emptyNameSelection ? 1 : 0;
