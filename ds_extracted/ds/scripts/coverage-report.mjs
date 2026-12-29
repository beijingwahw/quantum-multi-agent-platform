/**
 * Project-scoped native V8 -> Istanbul coverage, using the same public
 * conversion libraries as the previous reporter without the glob filter.
 * Existing coverage thresholds are unchanged; malformed inputs fail closed.
 */
import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import v8Coverage from '@bcoe/v8-coverage';
import convertV8 from 'v8-to-istanbul';
import libCoverage from 'istanbul-lib-coverage';
import libReport from 'istanbul-lib-report';
import reports from 'istanbul-reports';

const thresholds = Object.freeze({ statements: 92, branches: 82, functions: 92, lines: 92 });

export function isProjectSource(root, file) {
  const rel = relative(resolve(root, 'src'), file);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith('..' + sep) &&
    !isAbsolute(rel) &&
    /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) &&
    !/\.d\.[cm]?ts$/.test(file)
  );
}

function mapSources(entry) {
  if (!entry?.data) return {};
  return {
    sourceMap: { sourcemap: entry.data },
    ...(entry.lineLengths
      ? { source: entry.lineLengths.map((length) => '.'.repeat(length) + '\n').join('') }
      : {}),
  };
}

export async function readProjectCoverage(root, rawDirectory, expectedTestFiles = []) {
  const expected = new Set(expectedTestFiles.map((file) => resolve(root, file)));
  if (expected.size !== expectedTestFiles.length)
    throw new Error('Duplicate expected coverage test file');
  const missing = new Set(expected);
  const sourceMaps = new Map();
  const processReports = [];
  for (const name of (await readdir(rawDirectory)).sort()) {
    if (!/^coverage-.*\.json$/.test(name)) continue;
    const report = JSON.parse(await readFile(resolve(rawDirectory, name), 'utf8'));
    if (!Array.isArray(report.result)) throw new Error(`Invalid V8 coverage report: ${name}`);
    for (const [url, sourceMap] of Object.entries(report['source-map-cache'] ?? {})) {
      if (url.startsWith('file://')) sourceMaps.set(fileURLToPath(url), sourceMap);
    }
    const result = [];
    for (const script of report.result) {
      if (!script.url.startsWith('file://')) continue;
      const file = fileURLToPath(script.url);
      missing.delete(file);
      if (isProjectSource(root, file)) result.push({ ...script, url: file });
    }
    processReports.push({ result });
  }
  if (processReports.length === 0) throw new Error('No native V8 coverage reports were produced');
  if (missing.size > 0)
    throw new Error(
      `Incomplete native coverage test population: ${[...missing].map((file) => relative(root, file)).join(', ')}`,
    );
  const merged = v8Coverage.mergeProcessCovs(processReports);
  const coverage = libCoverage.createCoverageMap({});
  for (const script of merged.result) {
    const converter = convertV8(script.url, 0, mapSources(sourceMaps.get(script.url)));
    await converter.load();
    converter.applyCoverage(script.functions);
    const converted = converter.toIstanbul();
    for (const [file, data] of Object.entries(converted)) {
      if (!isProjectSource(root, file))
        throw new Error(`Coverage source remapped outside src: ${file}`);
      coverage.merge({ [file]: data });
    }
  }
  if (coverage.files().length === 0) throw new Error('No project coverage could be converted');
  return coverage;
}

export function checkProjectCoverage(coverage) {
  const summary = coverage.getCoverageSummary().toJSON();
  const failures = [];
  for (const [metric, threshold] of Object.entries(thresholds)) {
    const value = summary[metric];
    if (!value || value.total <= 0 || !Number.isFinite(value.pct) || value.pct < threshold) {
      failures.push(`${metric}: ${value?.pct ?? 'missing'}% < ${threshold}% or empty coverage`);
    }
  }
  return failures;
}

export function writeProjectCoverage(coverage, reportsDirectory) {
  const context = libReport.createContext({ dir: reportsDirectory, coverageMap: coverage });
  for (const reporter of ['text', 'text-summary', 'json-summary']) {
    reports.create(reporter, { skipEmpty: false, skipFull: false }).execute(context);
  }
}
