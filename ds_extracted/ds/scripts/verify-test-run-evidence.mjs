import { readFile, stat } from 'node:fs/promises';
import { replayShardRunEvidence } from './shard-run-evidence-replay.js';
import { replayCoverageRunEvidence } from './coverage-run-evidence-replay.mjs';
const [kind, file, ...extra] = process.argv.slice(2);
if (!['shards', 'coverage'].includes(kind) || !file || extra.length) {
  console.error('Usage: npm run verify:test-run-evidence -- shards|coverage LOGFILE');
  process.exitCode = 2;
} else {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 50000000)
      throw new Error('Invalid or over-size test run log');
    const raw = await readFile(file, 'utf8'),
      report = kind === 'shards' ? replayShardRunEvidence(raw) : replayCoverageRunEvidence(raw);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode =
      report.status === 'verified-complete-success'
        ? 0
        : report.status === 'verified-complete-failure'
          ? 1
          : 2;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 2;
  }
}
