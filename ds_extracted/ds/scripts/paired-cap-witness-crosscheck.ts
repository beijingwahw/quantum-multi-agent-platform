import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { constructPairedCapPunctures } from '../src/research/paired-cap-puncture.js';
const path = fileURLToPath(new URL('./paired-cap-witness-crosscheck.py', import.meta.url));
for (const r of [
  constructPairedCapPunctures(47, 10_000_000),
  constructPairedCapPunctures(47, 100_000_000, 1, 3),
  constructPairedCapPunctures(47, 250_000_000, 1, 4, 1_100_000, 3),
]) {
  const p = spawnSync(process.env.PYTHON ?? 'python', [path], {
    input: JSON.stringify(r),
    encoding: 'utf8',
    timeout: 90000,
  });
  if (p.status !== 0 || p.error)
    throw new Error('Paired-cap independent oracle failed: ' + (p.error?.message ?? p.stderr));
  const lines = p.stdout.trim().split('\n');
  const x = JSON.parse(lines[0]!) as {
    numpy: string;
    punctureRank: number;
    weightOneLogicalCount: number;
    witnessWeight: number | null;
  };
  if (
    x.punctureRank !== r.punctureRank ||
    x.weightOneLogicalCount !== 0 ||
    x.witnessWeight !== (r.lowWeightWitness?.weight ?? null)
  )
    throw new Error('Paired-cap independent witness disagreement');
  if (r.maxWeight >= 3 && !r.lowWeightWitness) {
    const y = JSON.parse(lines[1]!) as {
      quotientRank: number;
      weightTwoLogicalClasses: number;
      weightThreeLogicalClasses: number;
      pairEntries: number;
      weightFourLogicalCollisions: number;
    };
    if (
      y.quotientRank !== 46 ||
      y.weightTwoLogicalClasses !== 0 ||
      y.weightThreeLogicalClasses !== 0 ||
      r.zDistance.lower !== r.maxWeight + 1
    )
      throw new Error('Independent weight-three census mismatch');
    if (
      r.maxWeight === 4 &&
      (y.pairEntries !== r.pairEntries || y.weightFourLogicalCollisions !== 0)
    )
      throw new Error('Independent weight-four census mismatch');
  }
  const z = JSON.parse(lines.at(-1)!) as { lineWitnessWeight: number };
  if (z.lineWitnessWeight !== r.lineUpperWitness.weight)
    throw new Error('Independent affine-line witness mismatch');
  console.log(
    JSON.stringify({
      selectionSeed: r.selectionSeed,
      maxLineOccupancy: r.maxLineOccupancy,
      rows: lines.map((s) => JSON.parse(s) as unknown),
    }),
  );
}
