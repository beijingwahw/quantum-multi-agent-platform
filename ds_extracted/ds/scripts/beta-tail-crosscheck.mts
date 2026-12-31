import { readFileSync } from 'node:fs';
import { betaQuantile, betaCdf } from '../src/proactive-intelligence/beta-distribution.js';
const cases = JSON.parse(readFileSync(0, 'utf8'));
console.log(
  JSON.stringify(
    cases.map(([p, a, b]: number[]) => {
      const x = betaQuantile(p!, a!, b!);
      return { x, cdf: betaCdf(x, a!, b!) };
    }),
  ),
);
