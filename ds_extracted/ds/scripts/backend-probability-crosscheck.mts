import { readFileSync } from 'node:fs';
import { betaAdvantageProbability } from '../src/core/qpu/noise-aware-backend-selector.js';
const x = JSON.parse(readFileSync(0, 'utf8'));
console.log(
  JSON.stringify(x.map((s: number[]) => betaAdvantageProbability(s[0]!, s[1]!, s[2]!, s[3]!))),
);
