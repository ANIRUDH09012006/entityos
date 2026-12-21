/** Verify one explicitly selected public academic provider without saving records. */
import assert from 'node:assert/strict';
import {searchProvider} from '../research.mjs';

const provider = process.argv[2];
const targets = {
  Crossref: {name:'Albert Einstein', focus:''},
  DBLP: {name:'Alan Turing', focus:''},
};
if (!Object.hasOwn(targets, provider)) throw new Error('Choose Crossref or DBLP');
const start = performance.now();
let response;
try {
  response = await searchProvider(provider, {...targets[provider], aff:'', depth:10});
} catch (error) {
  console.error(JSON.stringify({provider, checked:false, reason:error.message, status:error.status ?? null}));
  process.exit(1);
}
const {results, next} = response;
assert.ok(Array.isArray(results), 'Missing result list');
for (const row of results) {
  assert.equal(row.provider, provider);
  assert.ok(row.name && Array.isArray(row.fields));
  const url = new URL(row.url);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.hostname, provider === 'Crossref' ? 'doi.org' : 'dblp.org');
}
console.log(JSON.stringify({provider, records:results.length, nextPageAvailable:next != null,
  elapsedMs:Math.round(performance.now()-start)}, null, 2));
