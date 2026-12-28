import { readFileSync } from 'node:fs';
import { searchRepetitionLayout } from '../src/research/repetition-layout.js';
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(searchRepetitionLayout)));
