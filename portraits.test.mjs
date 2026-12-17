import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {approvedInstitution,institutionalPortrait,githubAvatar,classifyPhotoHttp} from './portraits.mjs';
import {photoResult,retryPhoto} from './enrich.mjs';
import {associateRows,groupClaims} from './frontier.mjs';

test('GitHub avatar is explicitly scoped to its source account',()=>{
  assert.deepEqual(githubAvatar({type:'User',login:'example',avatar_url:'https://avatars.githubusercontent.com/u/123'}),{url:'https://avatars.githubusercontent.com/u/123',credit:'https://github.com/example',kind:'account-avatar'});
  assert.equal(githubAvatar({type:'Organization',login:'example',avatar_url:'https://avatars.githubusercontent.com/u/123'}),null);
  assert.equal(githubAvatar({type:'User',login:'example',avatar_url:'https://avatars.githubusercontent.com.example.org/u/123'}),null);
});
test('institution portrait requires approval, exact source page, and published person metadata',()=>{
  const url='https://engineering.example.edu/faculty/example';
  assert.equal(approvedInstitution(url,'engineering.example.edu'),true);
  assert.equal(approvedInstitution(url,''),false);
  assert.equal(approvedInstitution('https://engineering.example.edu.evil.test/profile','engineering.example.edu'),false);
  const make=(person)=>`<html><head><script type="application/ld+json">${JSON.stringify(person)}</script></head></html>`;
  const p={'@type':'Person',name:'Example Scholar',url,image:'https://engineering.example.edu/img/scholar.jpg'};
  assert.equal(institutionalPortrait(make(p),url,'Example Scholar | Faculty').url,p.image);
  assert.equal(institutionalPortrait(make({...p,url:'https://engineering.example.edu/faculty/other'}),url,'Example Scholar'),null);
  assert.equal(institutionalPortrait(make({...p,image:'https://other.edu/person.jpg'}),url,'Example Scholar'),null);
  assert.equal(institutionalPortrait(make({...p,name:'Other Scholar'}),url,'Example Scholar'),null);
});
test('transient lookup retries once, access restrictions and cooldowns do not retry automatically',async()=>{
  const row={url:'https://github.com/example'};let calls=0;
  const recovered=await retryPhoto(row,async()=>++calls===1?{status:'timeout'}:{status:'found',image:{url:'https://avatars.githubusercontent.com/u/123'}},async()=>{});
  assert.equal(recovered.status,'found');assert.equal(calls,2);
  for(const status of ['inaccessible','rate-limited','not-published','unsupported']){calls=0;await retryPhoto(row,async()=>{calls++;return {status};},async()=>{});assert.equal(calls,1);}
  calls=0;await retryPhoto(row,async()=>{calls++;return {status:'source-error',retryAfterMs:60000};},async()=>{});assert.equal(calls,1);
  assert.equal(classifyPhotoHttp(503),'source-error');assert.equal(classifyPhotoHttp(403),'inaccessible');
});
test('Wikipedia selects an explicitly linked human P18 instead of a page banner',async()=>{
  const previous=globalThis.fetch,claim=value=>({rank:'normal',mainsnak:{datavalue:{value}}});
  globalThis.fetch=async u=>{
    if(u.hostname==='en.wikipedia.org')return Response.json({query:{pages:[{pageprops:{wikibase_item:'Q123'},thumbnail:{source:'https://thumb.wikimedia.org/banner.jpg'}}]}});
    if(u.hostname==='www.wikidata.org')return Response.json({entities:{Q123:{claims:{P31:[claim({id:'Q5'})],P18:[claim('Exact portrait.jpg')]}}}});
    return Response.json({query:{pages:[{imageinfo:[{thumburl:'https://thumb.wikimedia.org/exact.jpg'}]}]}});
  };
  try{const p=await photoResult({url:'https://en.wikipedia.org/wiki/Example_Scholar'});assert.equal(p.status,'found');assert.equal(p.image.url,'https://thumb.wikimedia.org/exact.jpg');assert.match(p.image.credit,/Exact_portrait\.jpg$/);}finally{globalThis.fetch=previous;}
});
test('same-name records are separate unless an explicit association was actually reported',()=>{
  const linkedin={id:'a',type:'LinkedIn',provider:'Tavily',name:'Example Scholar',url:'https://www.linkedin.com/in/example/',fields:[]};
  const github={id:'b',provider:'GitHub',name:'Example Scholar',url:'https://github.com/example',fields:[]};
  assert.equal(Object.keys(groupClaims(associateRows([linkedin,github]))).length,2);
  const rows=associateRows([linkedin,{...github,directLinks:['https://www.linkedin.com/in/example']}]);
  assert.equal(rows[0].associationKey,rows[1].associationKey);assert.equal(Object.keys(groupClaims(rows)).length,1);
});
test('portrait references survive a tab reload but cannot attach to another name on the same source',async()=>{
  class N{constructor(tag){this.tag=tag;this.children=[];}append(x){this.children.push(x);x.parent=this;}before(x){this.parent.append(x);}setAttribute(){}replaceChildren(){this.children=[];}}
  const data=new Map(),sessionStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const html=await readFile(new URL('./dist/tavily.html',import.meta.url),'utf8'),code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const run=tail=>{const body=new N('body'),ids=Object.fromEntries(['search','status','results','source'].map(id=>[id,new N(id)]));for(const n of Object.values(ids))body.append(n);return runInNewContext(code+'\n'+tail,{document:{body,getElementById:k=>ids[k],createElement:t=>new N(t)},window:{},sessionStorage});};
  const row={url:'https://github.com/example',name:'Example Scholar'},image={url:'https://avatars.githubusercontent.com/u/123',credit:row.url};
  run(`rememberPhoto(${JSON.stringify(row)},${JSON.stringify(image)});`);
  assert.equal(run(`cachedPhoto(${JSON.stringify(row)}).url;`),image.url);
  assert.equal(run(`cachedPhoto(${JSON.stringify({...row,name:'Different Scholar'})});`),null);
  run('clearPhotoCache();');assert.equal(run(`cachedPhoto(${JSON.stringify(row)});`),null);
});

