import assert from 'node:assert/strict';
import test from 'node:test';
import {selectClaims} from './synthesis.mjs';

test('summary selection only exposes original claims and their citations', async t => {
  const claims = [
    {category:'Education', text:'Synthetic University', support:[{url:'https://example.test/a'}]},
    {category:'Publications', text:'Synthetic Article', support:[{url:'https://example.test/b'}]},
  ];
  const mock = t.mock.method(globalThis, 'fetch', async () => ({
    ok:true, json:async () => ({response:'{"ids":[1,0]}'})
  }));
  assert.deepEqual(await selectClaims(claims, 'fixture'), {status:'ready', claims:[claims[1], claims[0]]});
  mock.mock.mockImplementation(async () => ({
    ok:true, json:async () => ({response:'{"ids":[1,200], "text":"unsupported"}'})
  }));
  assert.deepEqual(await selectClaims(claims, 'fixture'), {status:'unavailable', claims});
  assert.deepEqual(await selectClaims(claims, ''), {status:'off', claims});
});
