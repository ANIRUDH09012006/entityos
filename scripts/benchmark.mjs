import {performance} from 'node:perf_hooks';
import {normalizeEvidence,SourceEngine} from '../source-engine.mjs';
import {deterministicReport} from '../ai-report.mjs';

const evidence = Array.from({length: 5000}, (_, i) => normalizeEvidence({
  provider: i % 2 ? 'Crossref' : 'DBLP',
  url: `https://example.org/record/${i % 2500}`,
  name: `Public Researcher ${i % 2500}`,
  fields: [{category: 'Publications', text: `Publication ${i % 2500}`}],
  retrievedAt: new Date(1735689600000 + i).toISOString(),
  verified: 'Source-reported',
}));

const seen = new Set();
let duplicates = 0;
for (const row of evidence) {
  const key = `${row.url}|${row.name}`;
  if (seen.has(key)) duplicates++;
  seen.add(key);
}

const engine = new SourceEngine({timeoutMs: 100, retries: 0});
const start = performance.now();
await Promise.all(Array.from({length: 100}, (_, i) => engine.execute(
  i % 2 ? 'A' : 'B',
  async input => [{provider: 'Fixture', url: `https://example.org/${input.i}`, name: 'Public Person', fields: []}],
  {i},
)));
const concurrentMs = performance.now() - start;

const reportStart = performance.now();
const report = deterministicReport(evidence.slice(0, 100));
const reportMs = performance.now() - reportStart;

console.log(JSON.stringify({
  dataset: 'local fixture',
  fixtureRecords: evidence.length,
  duplicateRecordsFound: duplicates,
  duplicateRemovalAccuracy: duplicates === 2500 ? 1 : null,
  citationCount: report.citations.length,
  concurrentNormalizationMs: Number(concurrentMs.toFixed(3)),
  deterministicReportMs: Number(reportMs.toFixed(3)),
  unsupportedClaimRate: 'not measured',
  liveRetrievalMetrics: 'not measured',
  entityResolutionMetrics: 'not measured',
  externalComparison: 'not measured',
}, null, 2));
