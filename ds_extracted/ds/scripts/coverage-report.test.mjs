import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isProjectSource, readProjectCoverage, checkProjectCoverage } from './coverage-report.mjs';

test('coverage scope includes project source only', () => {
  const root = resolve('coverage-fixture');
  assert.equal(isProjectSource(root, resolve(root, 'src/core/a.ts')), true);
  assert.equal(isProjectSource(root, resolve(root, 'src/types/a.d.ts')), false);
  assert.equal(isProjectSource(root, resolve(root, 'src2/a.ts')), false);
  assert.equal(isProjectSource(root, resolve(root, 'tests/a.ts')), false);
});

test('collects actual V8 branches and refuses insufficient coverage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-fixture-'));
  try {
    const raw = join(dir, 'raw');
    await mkdir(join(dir, 'src'), { recursive: true });
    await mkdir(raw);
    await writeFile(
      join(dir, 'src', 'choose.mjs'),
      'export function choose(x) {\n  if (x) return 1;\n  return 2;\n}\n',
    );
    await writeFile(
      join(dir, 'entry.mjs'),
      "import { choose } from './src/choose.mjs';\nchoose(true);\n",
    );
    const run = spawnSync(process.execPath, ['entry.mjs'], {
      cwd: dir,
      env: { ...process.env, NODE_V8_COVERAGE: raw },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const coverage = await readProjectCoverage(dir, raw, ['entry.mjs']);
    await assert.rejects(
      readProjectCoverage(dir, raw, ['entry.mjs', 'missing.test.mjs']),
      /Incomplete native coverage test population: missing.test.mjs/,
    );
    await assert.rejects(
      readProjectCoverage(dir, raw, ['entry.mjs', 'entry.mjs']),
      /Duplicate expected coverage test file/,
    );
    assert.deepEqual(coverage.files(), [join(dir, 'src', 'choose.mjs')]);
    assert.ok(coverage.getCoverageSummary().toJSON().branches.pct < 82);
    assert.ok(checkProjectCoverage(coverage).length > 0);
    await writeFile(
      join(dir, 'entry.mjs'),
      "import { choose } from './src/choose.mjs';\nchoose(false);\n",
    );
    const second = spawnSync(process.execPath, ['entry.mjs'], {
      cwd: dir,
      env: { ...process.env, NODE_V8_COVERAGE: raw },
      encoding: 'utf8',
    });
    assert.equal(second.status, 0, second.stderr);
    const merged = await readProjectCoverage(dir, raw);
    assert.deepEqual(checkProjectCoverage(merged), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects missing and malformed raw data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-empty-'));
  try {
    await assert.rejects(readProjectCoverage(dir, dir), /No native V8/);
    await writeFile(join(dir, 'coverage-invalid.json'), '{}');
    await assert.rejects(readProjectCoverage(dir, dir), /Invalid V8 coverage report/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
