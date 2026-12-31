import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Real packed consumer outside the source tree. Install exactly the declared
 * runtime dependency closure from local installed tarballs plus TypeScript,
 * without inheriting the source project's dev-only ambient declarations. */
const root = resolve(process.cwd());
const temporary = await mkdtemp(join(tmpdir(), 'qma-pack-consumer-'));
const packages = join(temporary, 'tarballs'),
  consumer = join(temporary, 'consumer');
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run the packed consumer gate through npm');
const env = {
  ...process.env,
  npm_config_cache: join(temporary, 'npm-cache'),
  npm_config_offline: 'true',
};
delete env.NODE_PATH;
delete env.NODE_OPTIONS;
const run = (args, cwd) => {
  const result = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 16000000,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      'Packed consumer command failed: ' +
        args.slice(0, 3).join(' ') +
        '\n' +
        (result.error?.message ?? '') +
        '\n' +
        result.stdout +
        '\n' +
        result.stderr,
    );
  return result.stdout;
};
const parsePackage = async (dir) => JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
const packageName = (name) =>
  typeof name === 'string' &&
  /^(?:@[a-zA-Z0-9_.-]+\/)?[a-zA-Z0-9_.-]+$/.test(name) &&
  !name.includes('..');
try {
  await mkdir(packages);
  await mkdir(consumer);
  const main = await parsePackage(root);
  const closure = new Map();
  async function visit(name) {
    if (!packageName(name)) throw new RangeError('Invalid packed dependency name');
    if (closure.has(name)) return;
    const dir = join(root, 'node_modules', name),
      meta = await parsePackage(dir);
    if (meta.name !== name)
      throw new Error('Installed runtime dependency identity differs: ' + name);
    closure.set(name, dir);
    for (const child of Object.keys(meta.dependencies ?? {})) await visit(child);
  }
  for (const name of Object.keys(main.dependencies ?? {})) await visit(name);
  const pack = (dir) => {
    const result = JSON.parse(
      run(
        [npmCli, 'pack', dir, '--ignore-scripts', '--json', '--pack-destination', packages],
        root,
      ),
    );
    if (
      !Array.isArray(result) ||
      result.length !== 1 ||
      typeof result[0].filename !== 'string' ||
      !/^[a-zA-Z0-9_.-]+\.tgz$/.test(result[0].filename)
    )
      throw new Error('Invalid npm pack evidence');
    return join(packages, result[0].filename);
  };
  const tarballs = [
    pack(root),
    ...[...closure.values()].map(pack),
    pack(join(root, 'node_modules', 'typescript')),
  ];
  await writeFile(
    join(consumer, 'package.json'),
    JSON.stringify({ name: 'isolated-qma-consumer', private: true, type: 'module' }),
  );
  run(
    [npmCli, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs],
    consumer,
  );
  await writeFile(
    join(consumer, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        target: 'ES2022',
        strict: true,
        skipLibCheck: false,
        typeRoots: ['./node_modules/@types'],
        noEmit: true,
      },
      include: ['consumer.ts'],
    }),
  );
  await writeFile(
    join(consumer, 'consumer.ts'),
    [
      "import { QuantumMultiAgentPlatform, QuantumScheduler, compileCssDistanceProofAdmission, compileBoundedMultiMappingPlanningArtifact, compileCategoricalPhysicalShotMappingArtifact } from 'quantum-multi-agent-platform';",
      'declare const platform: QuantumMultiAgentPlatform;',
      "platform.on('error', (error: Error) => void error);",
      'void [QuantumScheduler, compileCssDistanceProofAdmission, compileBoundedMultiMappingPlanningArtifact, compileCategoricalPhysicalShotMappingArtifact];',
    ].join('\n'),
  );
  run(
    [join(consumer, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'],
    consumer,
  );
  run(
    [
      '--input-type=module',
      '-e',
      "const m=await import('quantum-multi-agent-platform'); for(const name of ['QuantumMultiAgentPlatform','QuantumScheduler','compileCssDistanceProofAdmission','compileBoundedMultiMappingPlanningArtifact','compileCategoricalPhysicalShotMappingArtifact']) if(typeof m[name]!=='function') throw new Error('Missing packed runtime export '+name);",
    ],
    consumer,
  );
  console.log(
    JSON.stringify({
      kind: 'verified-isolated-packed-consumer',
      runtimeDependencyClosure: [...closure.keys()].sort(),
      strict: true,
      skipLibCheck: false,
      scope: 'real local npm tarball installed outside repository; no publish or network',
    }),
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
