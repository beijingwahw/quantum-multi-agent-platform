import { createHash } from 'node:crypto';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const schema = 'local-execution-identity-v1';
const cache = new Map();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const digest = (x) => createHash('sha256').update(x).digest('hex');
const identityOf = (stat) => ({
  dev: stat.dev,
  ino: stat.ino,
  size: stat.size,
  mtime: stat.mtimeMs,
  ctime: stat.ctimeMs,
});
async function hashedFile(path, maxBytes = 256000000) {
  if (!existsSync(path)) return null;
  const resolved = realpathSync(path),
    before = statSync(resolved),
    id = identityOf(before);
  if (!before.isFile() || before.size > maxBytes)
    throw new RangeError('Local execution identity file exceeds cap');
  const old = cache.get(resolved);
  if (old && same(old.identity, id)) return old.result;
  const hash = createHash('sha256');
  let read = 0;
  for await (const chunk of createReadStream(resolved)) {
    read += chunk.length;
    if (read > maxBytes) throw new RangeError('Local execution identity file exceeds cap');
    hash.update(chunk);
  }
  if (read !== before.size || !same(id, identityOf(statSync(resolved))))
    throw new RangeError('Local execution identity file changed while hashing');
  const result = { bytes: read, sha256: hash.digest('hex') };
  cache.set(resolved, { identity: id, result });
  return result;
}
/** Binds runtime executable bytes, Node/V8 ABI, tracked-package inputs
 * and the installed lock metadata. Does not attest dependency file bytes,
 * machine load, calibration, or the identity of a remote CI runner. */
export async function captureLocalExecutionIdentity(root, env = process.env) {
  const executable = await hashedFile(process.execPath),
    modulesPath = join(root, 'node_modules');
  const fields = [
    'CI',
    'NODE_OPTIONS',
    'NODE_PATH',
    'TSX_TSCONFIG_PATH',
    'TS_NODE_PROJECT',
    'TZ',
    'LANG',
    'LC_ALL',
    'UV_THREADPOOL_SIZE',
  ];
  const environmentDigest = digest(JSON.stringify(fields.map((key) => [key, env[key] ?? null])));
  return {
    schema,
    node: process.versions.node,
    v8: process.versions.v8,
    modules: process.versions.modules,
    platform: process.platform,
    arch: process.arch,
    executable,
    packageJson: await hashedFile(join(root, 'package.json'), 16000000),
    packageLock: await hashedFile(join(root, 'package-lock.json'), 16000000),
    installedLock: await hashedFile(join(root, 'node_modules', '.package-lock.json'), 16000000),
    installedDirectory: existsSync(modulesPath) ? realpathSync(modulesPath) : null,
    environmentDigest,
  };
}
const validHash = (x) =>
  x === null ||
  (typeof x === 'object' &&
    Number.isSafeInteger(x.bytes) &&
    x.bytes >= 0 &&
    /^[a-f0-9]{64}$/.test(x.sha256));
export function validLocalExecutionIdentity(x) {
  return (
    x !== null &&
    typeof x === 'object' &&
    x.schema === schema &&
    typeof x.node === 'string' &&
    typeof x.v8 === 'string' &&
    typeof x.modules === 'string' &&
    typeof x.platform === 'string' &&
    typeof x.arch === 'string' &&
    x.executable !== null &&
    validHash(x.executable) &&
    validHash(x.packageJson) &&
    validHash(x.packageLock) &&
    validHash(x.installedLock) &&
    (x.installedDirectory === null || typeof x.installedDirectory === 'string') &&
    /^[a-f0-9]{64}$/.test(x.environmentDigest)
  );
}
export function assertMatchingLocalExecutionIdentity(expected, current) {
  if (
    !validLocalExecutionIdentity(expected) ||
    !validLocalExecutionIdentity(current) ||
    !same(expected, current)
  )
    throw new RangeError(
      'Local execution identity differs (Node/V8, package locks, dependency location or execution configuration)',
    );
}
function gitPaths(root, args) {
  const g = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 16000000,
  });
  if (g.status !== 0 || g.error)
    throw new RangeError('Cannot inspect original tracked test population');
  return g.stdout.split('\0').filter(Boolean);
}
/** Require every declared test name to be tracked, even if an ignored
 * file would otherwise enter a recursive coverage census. Ordinary
 * generated outputs and Python bytecode are outside the test source. */
export function assertFrozenCoverageInputs(root, manifest) {
  const planned = [...manifest.timing, ...manifest.lanes.flatMap((x) => x.files)];
  const tracked = new Set(gitPaths(root, ['ls-files', '-z', '--', 'tests']));
  if (planned.some((file) => !tracked.has(file) || !file.endsWith('.test.ts')))
    throw new RangeError('Coverage plan names an untracked or ignored test file');
  const external = gitPaths(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (
    external.some(
      (file) =>
        file !== 'node_modules' && !file.startsWith('coverage/') && !file.startsWith('dist/'),
    )
  )
    throw new RangeError('Untracked non-output files are not allowed in resumable coverage');
  const ignored = gitPaths(root, [
    'ls-files',
    '-z',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--',
    'src',
    'tests',
    'scripts',
    'examples',
    'experiments',
  ]);
  if (ignored.some((file) => !/(^|\/)__pycache__\/[^/]+\.pyc$/.test(file)))
    throw new RangeError('Ignored non-bytecode files in tested input tree are not allowed');
}
