// Separate structured reporter for named-test selection. Aggregate Node
// summaries can manufacture one successful file wrapper even if no named
// test ran; the per-entry-file summary is the actual executed population.
export default async function* report(source) {
  for await (const event of source) {
    if (event.type === 'test:summary' && typeof event.data.file === 'string') {
      yield JSON.stringify({ file: event.data.file, counts: event.data.counts }) + '\n';
    }
  }
}
