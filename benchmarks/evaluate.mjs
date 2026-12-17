import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import { matchLead } from '../matching.mjs';
import { normalize } from '../research.mjs';
import { groupClaims, newRun, executeRun } from '../frontier.mjs';

const providers=['Crossref','DBLP','OpenAlex'];
const makeRows=(entities)=>{
 const rows=[];
 for(let i=0;i<entities;i++){
  // Four distinct synthetic people share each displayed name. Their organizations
  // sometimes overlap, including 20% of groups with a deliberate same-name,
  // same-organization collision. Some records omit affiliation or abbreviate the name.
  const base='Synthetic Scholar '+String(Math.floor(i/4)).padStart(6,'0');
  const nameGroup=Math.floor(i/4), slot=(nameGroup%5===0&&i%4===1)?0:i%4;
  const org='Example Institute '+String((nameGroup*7+slot*13)%97);
  for(let j=0;j<3;j++){
   const name=(j===2&&i%17===0)?'S Scholar '+String(Math.floor(i/4)).padStart(6,'0'):base;
   const fields=(j===1&&i%7===0)||(j===2&&i%11===0)?[]:[{category:'Affiliations',text:org}];
   if(j===2&&i%19===0)fields[0]={category:'Affiliations',text:'Example Institute alternate '+i};
   rows.push({id:i+':'+j,truth:i,name,provider:providers[j],url:'https://example.test/'+j+'/'+i,fields});
  }
 }
 return rows;
};
function metrics(tp,fp,fn){
 const precision=tp/(tp+fp)||0,recall=tp/(tp+fn)||0;
 return {tp,fp,fn,precision,recall,f1:2*precision*recall/(precision+recall)||0};
}
function evaluateMatching(rows){
 const byName=new Map();for(const r of rows){const key=normalize(r.name);if(!byName.has(key))byName.set(key,[]);byName.get(key).push(r);}
 let tp=0,fp=0,baselineTP=0,baselineFP=0,comparisons=0;
 const positives=new Set();for(const r of rows)positives.add(r.truth);
 const totalPositive=positives.size*3; // three cross-provider pairs per synthetic entity
 for(const bucket of byName.values())for(let i=0;i<bucket.length;i++)for(let j=i+1;j<bucket.length;j++){
  const a=bucket[i],b=bucket[j];if(a.provider===b.provider)continue;
  comparisons++;if(a.truth===b.truth)baselineTP++;else baselineFP++;
  if(matchLead(a,b)){if(a.truth===b.truth)tp++;else fp++;}
 }
 return {records:rows.length,entities:positives.size,candidatePairs:comparisons,positivePairs:totalPositive,
  nameOnly:metrics(baselineTP,baselineFP,totalPositive-baselineTP),
  affiliationLead:metrics(tp,fp,totalPositive-tp)};
}
function measure(fn,reps=5){
 fn();const ms=[];for(let i=0;i<reps;i++){const start=performance.now();fn();ms.push(performance.now()-start);}
 ms.sort((a,b)=>a-b);return {medianMs:ms[Math.floor(ms.length/2)],p95Ms:ms[Math.ceil(.95*ms.length)-1],repetitions:reps};
}
function claimFixture(n){
 const rows=[];
 for(let i=0;i<n;i++){
  const name='Synthetic Scholar '+i,orcid='synthetic-'+i;
  for(let j=0;j<3;j++)rows.push({id:i+':'+j,name,orcid,provider:providers[j],url:'https://'+providers[j].toLowerCase()+'.example.test/'+i,
    fields:[{category:'Affiliations',text:'Example Institute '+i},{category:'Publications',text:'Example Paper '+i,year:j===2&&i%5===0?2021:2020}]});
 }
 return rows;
}
function evaluateClaims(rows,n){
 const groups=groupClaims(rows);let claims=0,conflicts=0,multi=0;
 for(let i=0;i<n;i++){
  const list=groups['orcid:synthetic-'+i];
  const flagged=list.filter(c=>c.status==='Conflicting dates reported');
  assert.equal(flagged.length,i%5===0?2:0, 'conflict flags must match injected dates');
  for(const c of list){claims++;if(c.status==='Conflicting dates reported')conflicts++;if(c.status==='Multiple source domains report this')multi++;}
 }
 assert.equal(Object.keys(groups).length,n);assert.equal(conflicts,2*Math.ceil(n/5));assert.equal(claims,2*n+Math.ceil(n/5));
 return {groups:n,claims,conflicts,multi};
}
async function mockRun(serial){
 const run=newRun({name:'Synthetic Scholar',mode:'deep',budget:16,iterations:1,depth:20});
 let chain=Promise.resolve(),calls=0;
 const search=async()=>{const work=async()=>{calls++;await new Promise(r=>setTimeout(r,20));return {results:[],next:null};};
  if(!serial)return work();const task=chain.then(work);chain=task.catch(()=>{});return task;};
 const start=performance.now();await executeRun(run,{search,register:r=>r,available:()=>true,prioritize:async(_,l)=>l});
 return {calls,attempts:run.attempts,elapsedMs:performance.now()-start,status:run.status};
}
const matchingRows=makeRows(1000);
const matching=evaluateMatching(matchingRows);
assert.equal(matching.affiliationLead.tp+matching.affiliationLead.fn,matching.positivePairs);
const small=claimFixture(1000);const claims=evaluateClaims(small,1000);
const scalability=[];
for(const n of [1000,10000,100000]){
 // One record per entity for scale, with bounded claim payload.
 const rows=Array.from({length:n},(_,i)=>({id:String(i),orcid:'synthetic-'+i,name:'Synthetic Scholar '+i,provider:'Crossref',url:'https://example.test/'+i,
 fields:[{category:'Affiliations',text:'Example Institute '+i},{category:'Publications',text:'Example Paper '+i,year:2020}]}));
 const perf=measure(()=>{const g=groupClaims(rows);assert.equal(Object.keys(g).length,n);},3);
 scalability.push({records:n,...perf});
}
const matchingTiming=measure(()=>evaluateMatching(matchingRows),5);
const sequential=await mockRun(true),concurrent=await mockRun(false);
assert.equal(sequential.calls,concurrent.calls);assert.equal(sequential.status,'complete');assert.equal(concurrent.status,'complete');
const result={node:process.version,matching,matchingTiming,claims,scalability,
 mockIO:{description:'20 ms injected search delay, same task count, one run each; local simulation only',sequential,concurrent,speedup:sequential.elapsedMs/concurrent.elapsedMs}};
writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
