import { readFileSync } from 'node:fs';
import { evaluateSyndromeWeightedCutBound } from '../src/research/syndrome-weighted-cut.js';
const requests = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(requests.map(evaluateSyndromeWeightedCutBound)));
