/** Timing assertions must run without concurrent application suites. */
const isolated = [
  'tests/bench/bench-harness.test.ts',
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
];

/** Every discovered test appears exactly once; missing timing fixtures fail. */
export function buildFullTestLanes(files) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
  if (new Set(normalized).size !== normalized.length) throw new Error('duplicate test file');
  if (isolated.some((file) => !normalized.includes(file))) {
    throw new Error('missing required isolated timing suite');
  }
  const ordinary = normalized.filter((file) => !isolated.includes(file));
  if (ordinary.length === 0) throw new Error('missing ordinary tests');
  return [
    { name: 'ordinary', files: ordinary },
    ...isolated.map((file) => ({ name: file, files: [file] })),
  ];
}
