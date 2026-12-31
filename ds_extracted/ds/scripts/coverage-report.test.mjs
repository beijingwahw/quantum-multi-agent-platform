import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isProjectSource, readProjectCoverage, checkProjectCoverage } from './coverage-report.mjs';
import { runCoverageTestLanes } from './coverage-capture.mjs';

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

test('a transient partially written report is retried but a permanently empty report is not ignored', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-incomplete-'));
  try {
    const raw = join(dir, 'raw');
    await mkdir(raw);
    await mkdir(join(dir, 'src'));
    await writeFile(join(dir, 'src', 'a.mjs'), 'export const answer=42;\n');
    await writeFile(join(dir, 'entry.mjs'), "import './src/a.mjs';\n");
    const run = spawnSync(process.execPath, ['entry.mjs'], {
      cwd: dir,
      env: { ...process.env, NODE_V8_COVERAGE: raw },
    });
    assert.equal(run.status, 0);
    const incomplete = join(raw, 'coverage-incomplete.json');
    await writeFile(incomplete, '');
    await assert.rejects(
      readProjectCoverage(dir, raw, ['entry.mjs'], []),
      /coverage-incomplete.json \(0 bytes\)/,
    );
    // A file becoming complete during the bounded read retry is admitted,
    // whereas the same missing bytes never satisfy the population gate.
    let retries = 0;
    const c = await readProjectCoverage(dir, raw, ['entry.mjs'], [0], async () => {
      retries++;
      await writeFile(incomplete, JSON.stringify({ result: [] }));
    });
    assert.equal(retries, 1);
    assert.equal(c.files().length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('separate actual V8 instrumented lanes merge complementary branches only when every planned entry is present', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-multilane-'));
  try {
    const raw = join(dir, 'raw');
    await mkdir(raw);
    await mkdir(join(dir, 'src'));
    await writeFile(
      join(dir, 'src', 'choose.mjs'),
      'export function choose(x) {\n  if (x) return 1;\n  return 2;\n}\n',
    );
    await writeFile(
      join(dir, 'worker.mjs'),
      "import {choose} from './src/choose.mjs'; choose(true);\n",
    );
    await writeFile(
      join(dir, 'ordinary.mjs'),
      "import {choose} from './src/choose.mjs'; choose(false);\n",
    );
    const lanes = [
      { name: 'worker', files: ['worker.mjs'] },
      { name: 'ordinary', files: ['ordinary.mjs'] },
    ];
    const run = (lane) =>
      spawnSync(process.execPath, lane.files, {
        cwd: dir,
        env: { ...process.env, NODE_V8_COVERAGE: raw },
        encoding: 'utf8',
      });
    assert.equal(runCoverageTestLanes(lanes.slice(0, 1), run).status, 0);
    await assert.rejects(
      readProjectCoverage(dir, raw, ['worker.mjs', 'ordinary.mjs']),
      /ordinary.mjs/,
    );
    assert.equal(runCoverageTestLanes(lanes.slice(1), run).status, 0);
    const coverage = await readProjectCoverage(
      dir,
      raw,
      lanes.flatMap((lane) => lane.files),
    );
    assert.deepEqual(checkProjectCoverage(coverage), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses inconsistent generated-script mapping across otherwise complete coverage reports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-map-conflict-'));
  try {
    const raw = join(dir, 'raw');
    await mkdir(raw);
    await mkdir(join(dir, 'src'));
    const source = join(dir, 'src', 'a.mjs');
    await writeFile(source, 'export const answer=42;\n');
    const url = (await import('node:url')).pathToFileURL(source).href;
    const data = { version: 3, sources: ['a.mjs'], names: [], mappings: 'AAAA' };
    const report = (lineLengths, mapping = data) => ({
      result: [],
      'source-map-cache': { [url]: { lineLengths, data: mapping } },
    });
    await writeFile(join(raw, 'coverage-a.json'), JSON.stringify(report([24])));
    await writeFile(join(raw, 'coverage-b.json'), JSON.stringify(report([25])));
    await assert.rejects(readProjectCoverage(dir, raw), /Conflicting project source maps/);
    await writeFile(
      join(raw, 'coverage-b.json'),
      JSON.stringify(report([24], { ...data, mappings: 'AACA' })),
    );
    await assert.rejects(readProjectCoverage(dir, raw), /Conflicting project source maps/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses mixed mapped and unmapped generated coordinates for the same source URL', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-coverage-map-presence-'));
  try {
    const raw = join(dir, 'raw');
    await mkdir(raw);
    await mkdir(join(dir, 'src'));
    const source = join(dir, 'src', 'a.mjs');
    await writeFile(source, 'export const answer=42;\n');
    const url = (await import('node:url')).pathToFileURL(source).href;
    const result = [{ url, scriptId: '1', functions: [] }];
    await writeFile(
      join(raw, 'coverage-a.json'),
      JSON.stringify({
        result,
        'source-map-cache': {
          [url]: {
            data: { version: 3, sources: ['a.mjs'], names: [], mappings: 'AAAA' },
            lineLengths: [24],
          },
        },
      }),
    );
    await writeFile(join(raw, 'coverage-b.json'), JSON.stringify({ result }));
    await assert.rejects(readProjectCoverage(dir, raw), /mixed mapped\/unmapped V8 coverage/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('complete native lane raw directories combine only the actual full planned population', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'coverage-isolated-lane-dirs-'));
  try {
    const a = join(dir, 'a'),
      b = join(dir, 'b');
    await mkdir(a);
    await mkdir(b);
    await mkdir(join(dir, 'src'));
    await writeFile(
      join(dir, 'src', 'choose.mjs'),
      'export function choose(x) {\n if (x) return 1;\n return 2;\n}\n',
    );
    await writeFile(
      join(dir, 'one.mjs'),
      "import {choose} from './src/choose.mjs'; choose(true);\n",
    );
    await writeFile(
      join(dir, 'two.mjs'),
      "import {choose} from './src/choose.mjs'; choose(false);\n",
    );
    for (const [file, raw] of [
      ['one.mjs', a],
      ['two.mjs', b],
    ]) {
      const result = spawnSync(process.execPath, [file], {
        cwd: dir,
        env: { ...process.env, NODE_V8_COVERAGE: raw },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
    }
    await assert.rejects(readProjectCoverage(dir, [a], ['one.mjs', 'two.mjs']), /two.mjs/);
    const combined = await readProjectCoverage(dir, [a, b], ['one.mjs', 'two.mjs']);
    assert.deepEqual(checkProjectCoverage(combined), []);
    await assert.rejects(
      readProjectCoverage(dir, [a, a], ['one.mjs', 'two.mjs']),
      /directory population/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
