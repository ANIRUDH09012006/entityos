import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {executeRun, newRun} from './frontier.mjs';

const target = 'Synthetic Scholar';
const hooks = {register: row => row, prioritize: async (_, leads) => leads};

test('research reaches eight rounds while limiting concurrent requests to three', async () => {
  const run = newRun({name: target, mode: 'deep', iterations: 99, budget: 60});
  const rounds = new Set();
  let active = 0;
  let maxActive = 0;
  let calls = 0;

  await executeRun(run, {...hooks, search: async provider => {
    const round = run.iteration;
    const id = String(++calls);
    rounds.add(round);
    maxActive = Math.max(maxActive, ++active);
    try {
      await setImmediate();
      // One new institution per round yields three distinct follow-up tasks.
      return {results: [{
        id, provider, name: target, url: 'https://example.test/' + id,
        fields: [{category: 'Affiliations', text: 'Synthetic University ' + round}],
      }]};
    } finally {
      active--;
    }
  }});

  assert.equal(run.status, 'complete');
  assert.equal(run.reason, 'Iteration limit reached');
  assert.deepEqual([...rounds], [1,2,3,4,5,6,7,8]);
  assert.equal(maxActive, 3);
  assert.equal(calls, run.attempts);
});

test('empty results and quick mode stop after one round', async () => {
  const empty = newRun({name: target, mode: 'deep', iterations: 8});
  await executeRun(empty, {...hooks, search: async () => ({results: []})});
  assert.equal(empty.iteration, 1);
  assert.equal(empty.reason, 'No new source records in the last iteration');

  const quick = newRun({name: target, mode: 'quick', source: 'Crossref', iterations: 8});
  await executeRun(quick, {...hooks, search: async () => ({results: []})});
  assert.equal(quick.iteration, 1);
  assert.equal(quick.attempts, 1);
  assert.equal(quick.reason, 'Iteration limit reached');
});
