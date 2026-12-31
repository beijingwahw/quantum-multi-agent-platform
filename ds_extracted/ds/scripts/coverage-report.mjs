/**
 * Project-scoped native V8 -> Istanbul coverage, using the same public
 * conversion libraries as the previous reporter without the glob filter.
 * Existing coverage thresholds are unchanged; malformed inputs fail closed.
 */
import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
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

/** Collection defects are distinguished from failed tests, source remapping
 * errors and real coverage threshold failures. No malformed artifact is
 * silently skipped. */
export class NativeCoverageArtifactError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'NativeCoverageArtifactError';
  }
}

async function readNativeCoverageReport(directory, name, retryDelays, waitForRetry) {
  let byteLength = 0,
    lastError;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const raw = await readFile(resolve(directory, name));
      byteLength = raw.byteLength;
      const report = JSON.parse(raw.toString('utf8'));
      if (!Array.isArray(report?.result))
        throw new NativeCoverageArtifactError(`Invalid V8 coverage report: ${name}`);
      return report;
    } catch (error) {
      if (error instanceof NativeCoverageArtifactError) throw error;
      if (!(error instanceof SyntaxError) && error?.code !== 'ENOENT') throw error;
      lastError = error;
      if (attempt < retryDelays.length) await waitForRetry(retryDelays[attempt]);
    }
  }
  throw new NativeCoverageArtifactError(
    `Malformed or incomplete V8 coverage report: ${name} (${byteLength} bytes)`,
    { cause: lastError },
  );
}
const reportNames = async (directory) =>
  (await readdir(directory)).filter((name) => /^coverage-.*\.json$/.test(name)).sort();

export async function readProjectCoverage(
  root,
  rawDirectory,
  expectedTestFiles = [],
  retryDelays = [100, 250, 500, 1000],
  waitForRetry = delay,
) {
  const expected = new Set(expectedTestFiles.map((file) => resolve(root, file)));
  if (expected.size !== expectedTestFiles.length)
    throw new Error('Duplicate expected coverage test file');
  const missing = new Set(expected);
  const sourceMaps = new Map();
  const unmappedScripts = new Set();
  const processReports = [];
  const directories = Array.isArray(rawDirectory) ? rawDirectory : [rawDirectory];
  if (
    !directories.length ||
    new Set(directories.map((x) => resolve(x))).size !== directories.length
  )
    throw new Error('Invalid complete native coverage directory population');
  const enumerate = async () =>
    (
      await Promise.all(
        directories.map(async (directory) =>
          (await reportNames(directory)).map((name) => ({ directory, name })),
        ),
      )
    ).flat();
  const names = await enumerate();
  for (const { directory, name } of names) {
    const report = await readNativeCoverageReport(directory, name, retryDelays, waitForRetry);
    const mappedHere = new Set();
    for (const [url, sourceMap] of Object.entries(report['source-map-cache'] ?? {})) {
      if (!url.startsWith('file://')) continue;
      const file = fileURLToPath(url);
      if (!isProjectSource(root, file) || sourceMap?.data == null) continue;
      const previous = sourceMaps.get(file);
      // V8 ranges are in generated-script coordinates. Merging coverage
      // across processes is legitimate only when their remapping metadata
      // describes the same generated positions and source mapping.
      if (
        previous !== undefined &&
        (!isDeepStrictEqual(previous.data, sourceMap.data) ||
          !isDeepStrictEqual(previous.lineLengths, sourceMap.lineLengths))
      )
        throw new Error(
          `Conflicting project source maps across V8 coverage processes: ${relative(root, file)}`,
        );
      sourceMaps.set(file, sourceMap);
      mappedHere.add(file);
    }
    const result = [];
    for (const script of report.result) {
      if (!script.url.startsWith('file://')) continue;
      const file = fileURLToPath(script.url);
      missing.delete(file);
      if (isProjectSource(root, file)) {
        if (!mappedHere.has(file)) unmappedScripts.add(file);
        result.push({ ...script, url: file });
      }
    }
    processReports.push({ result });
  }
  const finalNames = await enumerate();
  if (JSON.stringify(finalNames) !== JSON.stringify(names))
    throw new NativeCoverageArtifactError(
      'Native coverage report population changed while reading',
    );
  if (processReports.length === 0)
    throw new NativeCoverageArtifactError('No native V8 coverage reports were produced');
  if (missing.size > 0)
    throw new NativeCoverageArtifactError(
      `Incomplete native coverage test population: ${[...missing].map((file) => relative(root, file)).join(', ')}`,
    );
  for (const file of unmappedScripts) {
    if (sourceMaps.has(file))
      throw new Error(
        `Project source has mixed mapped/unmapped V8 coverage: ${relative(root, file)}`,
      );
  }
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
