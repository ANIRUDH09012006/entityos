import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEvidence,SourceEngine} from './source-engine.mjs';
import {deterministicReport,validateReport} from './ai-report.mjs';
import {frameworkHosts,searchQuery} from './web-search.mjs';

test('source engine normalizes evidence and isolates source failures',async()=>{
  const engine=new SourceEngine({timeoutMs:20,retries:0});
  const rows=await engine.execute('Example',async()=>[{provider:'Example',url:'https://example.org/a',name:'Ana Silva',fields:[{category:'Publications',text:'Public work'}],verified:'Source-reported'}],{name:'Ana Silva'});
  assert.equal(rows[0].name,'Ana Silva');
  assert.equal(rows[0].verificationStatus,'Source-reported');
  await assert.rejects(engine.execute('Broken',async()=>{throw new Error('provider unavailable');}),/provider unavailable/);
  assert.equal(engine.health.get('Broken').status,'degraded');
});

test('evidence normalization strips oversized fields and keeps provenance',()=>{
  const row=normalizeEvidence({provider:'Crossref',url:'https://doi.org/10.1/test',title:'x'.repeat(1000),fields:[{category:'Publications',text:'y'.repeat(2000)}],retrievedAt:'2026-12-01T00:00:00Z'});
  assert.equal(row.title.length,500);
  assert.equal(row.fields[0].text.length,1200);
  assert.equal(row.retrievedAt,'2026-12-01T00:00:00Z');
});

test('deterministic report preserves citations and never invents identity merges',()=>{
  const evidence=[{provider:'Crossref',url:'https://doi.org/10.1/test',name:'Ana Silva',verified:'Source-reported',fields:[{category:'Publications',text:'Public work'}]}];
  const report=deterministicReport(evidence);
  assert.deepEqual(report.citations,['https://doi.org/10.1/test']);
  assert.equal(report.summary.includes('no identity merge'),true);
  assert.equal(validateReport({summary:'Summary',verifiedFacts:['Fact'],unverifiedClaims:[],conflicts:[],missingInformation:[],citations:['https://doi.org/10.1/test']},evidence).citations.length,1);
  assert.equal(validateReport({summary:42},evidence),null);
});

test('framework selection excludes paid sources and builds an India-profile query',async()=>{
  const selected=await frameworkHosts();
  assert.ok(selected.hosts.length>0);
  assert.ok(selected.hosts.every(item=>item.host&&!/\.(onion)$/i.test(item.host)));
  assert.match(searchQuery('Framework',{name:'Anirudh',aff:'India'}),/India|Anirudh/);
  assert.ok(selected.registry.resources.some(resource=>resource.pricing==='paid-only'));
});
