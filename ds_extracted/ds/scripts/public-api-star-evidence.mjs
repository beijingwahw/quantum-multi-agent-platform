import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { readExportManifest } from './public-api-evidence.mjs';
/** Expand only resolvable relative JS-specifier star exports. Detect cycles,
 * unknown external modules, and ambiguous star names instead of silently
 * treating a partial export list as complete. Explicit names take precedence. */
export async function expandPublicApiStarManifest(rootPath, sourceExtension) {
  const cache = new Map(),
    visiting = new Set(),
    issues = [];
  async function expand(path) {
    if (cache.has(path)) return cache.get(path);
    if (visiting.has(path)) {
      issues.push('star-cycle:' + path);
      return new Map();
    }
    visiting.add(path);
    let rows;
    try {
      rows = readExportManifest(await readFile(path, 'utf8'), path);
    } catch {
      issues.push('missing-star-module:' + path);
      visiting.delete(path);
      return new Map();
    }
    const explicit = new Map(),
      star = new Map();
    for (const row of rows)
      if (row.exported !== '*') {
        const origin =
          row.module && row.module.startsWith('.')
            ? resolve(dirname(path), row.module.replace(/\.js$/, sourceExtension)) +
              ':' +
              row.imported
            : path + ':' + row.imported;
        explicit.set(row.exported, { kind: row.kind, origin });
      }
    for (const row of rows)
      if (row.exported === '*') {
        if (!row.module?.startsWith('.') || !row.module.endsWith('.js')) {
          issues.push('unresolved-star:' + row.module);
          continue;
        }
        const target = resolve(dirname(path), row.module.replace(/\.js$/, sourceExtension)),
          nested = await expand(target);
        for (const [name, entry] of nested) {
          if (name === 'default' || explicit.has(name)) continue;
          const normalized = {
              kind: row.kind === 'type-star' ? 'type' : entry.kind,
              origin: entry.origin,
            },
            old = star.get(name);
          if (old && (old.origin !== normalized.origin || old.kind !== normalized.kind)) {
            issues.push('ambiguous-star-name:' + name);
            continue;
          }
          star.set(name, normalized);
        }
      }
    const all = new Map([...star, ...explicit]);
    cache.set(path, all);
    visiting.delete(path);
    return all;
  }
  const expanded = await expand(rootPath);
  const exports = [...expanded.entries()]
    .map(([name, entry]) => ({ name, kind: entry.kind }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { exports, issues: [...new Set(issues)].sort(), fullyResolved: issues.length === 0 };
}
/** Compare complete expanded public source and declaration names and kinds
 * against the actual loaded runtime value namespace. */
export function compareExpandedPublicApi(source, declarations, runtimeNames) {
  const exact =
      source.fullyResolved &&
      declarations.fullyResolved &&
      JSON.stringify(source.exports) === JSON.stringify(declarations.exports),
    expected = new Set(source.exports.filter((x) => x.kind === 'value').map((x) => x.name)),
    actual = new Set(runtimeNames),
    missing = [...expected].filter((x) => !actual.has(x)).sort(),
    extra = [...actual].filter((x) => !expected.has(x)).sort();
  return {
    status:
      exact && !missing.length && !extra.length
        ? 'verified-complete-local-public-api-stars'
        : 'public-api-star-expansion-withheld-or-mismatch',
    sourceExportCount: source.exports.length,
    declarationExportCount: declarations.exports.length,
    expectedValueCount: expected.size,
    runtimeValueCount: actual.size,
    missing,
    extra,
    sourceIssues: source.issues,
    declarationIssues: declarations.issues,
    completeLocalStarExpansionAuthenticated: exact && !missing.length && !extra.length,
  };
}
