import { readFileSync } from 'node:fs';
import { compareRepetitionMeasurementOverhead } from '../src/research/repetition-measurement-overhead.js';
console.log(
  JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(compareRepetitionMeasurementOverhead)),
);
