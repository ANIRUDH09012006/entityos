import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commonsImage,queryAdditional} from './additional.mjs';
import {documentTarget,retrieveDocument} from './documents.mjs';
import {matchLead,cosine} from './matching.mjs';
import {normalize} from './research.mjs';

// Fixtures are used only for response-contract and failure-path tests, never at runtime.
const person='Ana Silva',orcid='0000-0002-1825-0097';
const args={name:person,depth:10,cursor:null,aff:''};
const make=(getJson)=>({getJson,normalize,readable:s=>String(s??''),tokenMatch:(a,b)=>normalize(a)===normalize(b),orcidId:s=>String(s||'').split('/').at(-1),record:(provider,url,title,name,fields,extra)=>({provider,url,title,name,fields,...extra})});

test('OpenAlex preserves its cursor and source-reported ORCID',async()=>{
  const out=await queryAdditional('OpenAlex',args,make(async u=>{assert.equal(u.searchParams.get('cursor'),'*');return {meta:{next_cursor:'next'},results:[{id:'https://openalex.org/A1',display_name:person,orcid:'https://orcid.org/'+orcid,last_known_institutions:[{display_name:'Example University'}]}]};}));
  assert.equal(out.next,'next');assert.equal(out.results[0].orcid,orcid);assert.equal(out.results[0].fields[0].text,'Example University');
});
test('Semantic Scholar uses the returned next offset and affiliation filter',async()=>{
  const data={next:20,data:[{authorId:'2',name:person,affiliations:['Example University']}]};
  const out=await queryAdditional('Semantic Scholar',{...args,cursor:'10',aff:'Elsewhere'},make(async u=>{assert.equal(u.searchParams.get('offset'),'10');return data;}));
  assert.equal(out.next,'20');assert.deepEqual(out.results,[]);
});
test('ORCID requests expanded results without retaining private contact fields',async()=>{
  const old=process.env.ORCID_ACCESS_TOKEN;process.env.ORCID_ACCESS_TOKEN='test-only';
  try{const out=await queryAdditional('ORCID',args,make(async(u,o)=>{assert.match(u.pathname,/expanded-search/);assert.equal(o.headers.Authorization,'Bearer test-only');return {'num-found':2,'expanded-result':[{'orcid-id':orcid,'given-names':'Ana','family-names':'Silva','institution-name':['Example University'],email:['x@example.test']}]};}));
    assert.equal(out.next,'1');assert.equal(out.results[0].url,'https://orcid.org/'+orcid);assert.doesNotMatch(JSON.stringify(out),/example\.test/);
  }finally{if(old===undefined)delete process.env.ORCID_ACCESS_TOKEN;else process.env.ORCID_ACCESS_TOKEN=old;}
});
test('PatentsView validates both names against the same inventor entry',async()=>{
  const old=process.env.PATENTSVIEW_API_KEY;process.env.PATENTSVIEW_API_KEY='test-only';
  try{const out=await queryAdditional('PatentsView',args,make(async(u,o)=>{assert.equal(o.method,'POST');assert.equal(JSON.parse(o.body).o.size,10);return {error:false,patents:[{patent_id:'100',inventors:[{inventor_name_first:'Ana',inventor_name_last:'Jones'},{inventor_name_first:'Sam',inventor_name_last:'Silva'}]},{patent_id:'101',patent_title:'Machine assembly',patent_date:'2020-01-02',inventors:[{inventor_name_first:'Ana',inventor_name_last:'Silva'}]}]};}));
    assert.equal(out.results.length,1);assert.equal(out.results[0].fields[0].year,2020);
  }finally{if(old===undefined)delete process.env.PATENTSVIEW_API_KEY;else process.env.PATENTSVIEW_API_KEY=old;}
});
test('Wikidata photos are drawn from the exact matching human entity P18',async()=>{
  const claim=value=>[{rank:'normal',mainsnak:{datavalue:{value}}}];
  const out=await queryAdditional('Wikidata',args,make(async u=>u.searchParams.get('action')==='wbsearchentities'?{search:[{id:'Q1'},{id:'Q2'}]}:{entities:{Q1:{labels:{en:{value:person}},descriptions:{en:{value:'research engineer'}},claims:{P31:claim({id:'Q5'}),P18:claim('Source portrait.jpg')}},Q2:{labels:{en:{value:person}},descriptions:{en:{value:'engineer'}},claims:{P31:claim({id:'Q2'})}}}}));
  assert.equal(out.results.length,1);assert.match(out.results[0].image.credit,/File:Source_portrait\.jpg$/);assert.equal(out.results[0].image.record,'https://www.wikidata.org/wiki/Q1');assert.equal(commonsImage('../wrong.png',''),null);
});
test('semantic review requires corroborating affiliation and rejects conflicting identifiers',()=>{
  const a={name:person,url:'https://example.test/a',provider:'A',fields:[{category:'Affiliations',text:'Example University'}]},b={...a,url:'https://example.test/b',provider:'B'};
  assert.deepEqual(matchLead(a,b).shared,['Example University']);assert.equal(matchLead(a,{...b,fields:[]}),null);
  assert.equal(matchLead({...a,orcid:'one'},{...b,orcid:'two'}),null);assert.equal(cosine([0,1],[1,0]),0);
});
test('document targets are fixed-source URLs, not arbitrary fetches',async()=>{
  assert.equal(documentTarget('https://arxiv.org.example.test/pdf/2301.01234'),null);
  assert.equal(documentTarget('https://arxiv.org/pdf/2301.01234.pdf').url,'https://export.arxiv.org/pdf/2301.01234');
  const w=documentTarget('https://en.wikipedia.org/wiki/Example_Researcher');assert.match(w.url,/explaintext=1/);
  const prev=globalThis.fetch;globalThis.fetch=async()=>new Response(null,{status:403});
  try{await assert.rejects(retrieveDocument(w),/HTTP 403/);}finally{globalThis.fetch=prev;}
});

test('local request handler serves the search UI and rejects unknown photo IDs',async()=>{
  const {handleRequest}=await import('./server.mjs');
  async function get(url){let status,body;await handleRequest({headers:{host:'127.0.0.1:'+(process.env.ENTITYOS_PORT||4173)},method:'GET',url},{setHeader(){},writeHead(n){status=n;},end(value){body=String(value);}});return {status,body};}
  const page=await get('/');assert.equal(page.status,200);assert.match(page.body,/Extract document text/);assert.match(page.body,/Review possible same-person matches/);
  assert.equal((await get('/api/photo?id=absent')).status,404);assert.ok(JSON.parse((await get('/api/sources')).body).connectors.some(x=>x.id==='GitHub'));
});

