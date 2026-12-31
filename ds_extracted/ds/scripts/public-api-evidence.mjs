import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
/** Deterministic public API export-declaration manifest, independent of
 * generated whitespace. Each explicit name is classified from syntax. */
export function readExportManifest(content, fileName) {
  const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.ESNext, true);
  const entries = [];
  const local = (name, kind) =>
    entries.push({ module: null, imported: name, exported: name, kind });
  for (const s of source.statements) {
    if (ts.isExportAssignment(s) && !s.isExportEquals) {
      local('default', 'value');
      continue;
    }
    if (ts.isExportDeclaration(s)) {
      const module =
        s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : null;
      if (!s.exportClause) {
        entries.push({
          module,
          imported: '*',
          exported: '*',
          kind: s.isTypeOnly ? 'type-star' : 'star',
        });
        continue;
      }
      if (ts.isNamespaceExport(s.exportClause)) {
        entries.push({
          module,
          imported: '*',
          exported: s.exportClause.name.text,
          kind: s.isTypeOnly ? 'type' : 'value',
        });
        continue;
      }
      for (const e of s.exportClause.elements)
        entries.push({
          module,
          imported: e.propertyName?.text ?? e.name.text,
          exported: e.name.text,
          kind: s.isTypeOnly || e.isTypeOnly ? 'type' : 'value',
        });
      continue;
    }
    if (!s.modifiers?.some((x) => x.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (s.modifiers.some((x) => x.kind === ts.SyntaxKind.DefaultKeyword)) {
      local('default', 'value');
      continue;
    }
    if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) {
      local(s.name.text, 'type');
      continue;
    }
    if (ts.isClassDeclaration(s) || ts.isFunctionDeclaration(s) || ts.isEnumDeclaration(s)) {
      if (s.name) local(s.name.text, 'value');
      continue;
    }
    if (ts.isVariableStatement(s))
      for (const d of s.declarationList.declarations)
        if (ts.isIdentifier(d.name)) local(d.name.text, 'value');
  }
  entries.sort((a, b) =>
    JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0,
  );
  return entries;
}
export function comparePublicApiManifests(source, declarations, runtimeNames) {
  const expected = source,
    actual = declarations,
    sourceValues = new Set(source.filter((x) => x.kind === 'value').map((x) => x.exported)),
    declarationNames = new Set(
      declarations.filter((x) => x.exported !== '*').map((x) => x.exported),
    ),
    actualRuntime = new Set(runtimeNames),
    hasStar = declarations.some((x) => x.kind === 'star'),
    missingRuntime = [...sourceValues].filter((x) => !actualRuntime.has(x)).sort(),
    undocumentedRuntime = hasStar
      ? []
      : [...actualRuntime].filter((x) => !declarationNames.has(x)).sort(),
    identicalManifest = JSON.stringify(expected) === JSON.stringify(actual);
  const manifestDigest = createHash('sha256').update(JSON.stringify(expected)).digest('hex');
  return {
    status:
      identicalManifest && !missingRuntime.length && !undocumentedRuntime.length
        ? 'verified-public-api-explicit-manifest'
        : 'public-api-manifest-mismatch',
    manifestDigest,
    identicalManifest,
    explicitExports: expected.filter((x) => x.exported !== '*').length,
    starExports: expected.filter((x) => x.exported === '*').length,
    runtimeExports: actualRuntime.size,
    missingRuntime,
    undocumentedRuntime,
    starExpansionFullyAuthenticated: !hasStar,
  };
}
export async function verifyPublicApiBuild(packageDirectory) {
  const root = resolve(packageDirectory),
    sourcePath = resolve(root, 'src/index.ts'),
    declarationPath = resolve(root, 'dist/index.d.ts'),
    source = readExportManifest(await readFile(sourcePath, 'utf8'), sourcePath),
    declarations = readExportManifest(await readFile(declarationPath, 'utf8'), declarationPath),
    missingFiles = [];
  for (const module of new Set(
    declarations.flatMap((x) => (x.module?.startsWith('.') ? [x.module] : [])),
  )) {
    const artifact = resolve(dirname(declarationPath), module),
      types = artifact.replace(/\.js$/, '.d.ts');
    for (const path of [artifact, types]) {
      try {
        if (!(await stat(path)).isFile()) missingFiles.push(path.slice(root.length + 1));
      } catch {
        missingFiles.push(path.slice(root.length + 1));
      }
    }
  }
  const runtimeModule = await import(pathToFileURL(resolve(root, 'dist/index.js')).href),
    report = comparePublicApiManifests(source, declarations, Object.keys(runtimeModule));
  return {
    ...report,
    status: missingFiles.length ? 'public-api-manifest-mismatch' : report.status,
    missingFiles,
  };
}
