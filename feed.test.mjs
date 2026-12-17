import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {photoResult,socialPortrait,resolveCommonsThumbnail} from './enrich.mjs';

test('the feed mounts every candidate in order, without a separate results list',async()=>{
  class Node{
    constructor(tag){this.tag=tag;this.children=[];this.textContent='';}
    append(x){this.children.push(x);x.parent=this;}
    before(x){const parent=this.parent;parent.children=parent.children.filter(n=>n!==x);parent.children.splice(parent.children.indexOf(this),0,x);x.parent=parent;}
    replaceChildren(...nodes){this.children=[];for(const n of nodes)this.append(n);}
    setAttribute(k,v){this[k]=v;}
  }
  const body=new Node('body'), ids=Object.fromEntries(['search','status','results','source'].map(id=>[id,new Node(id)]));
  for(const n of Object.values(ids))body.append(n);
  const observed=[];
  class Observer{observe(item){observed.push(item);}unobserve(){}disconnect(){}}
  const html=await readFile(new URL('./dist/tavily.html',import.meta.url),'utf8');
  const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const {st}=runInNewContext(code+`;
    const makeRow=(id,name)=>({id,name,title:name,type:'DBLP',url:'https://dblp.org/pid/'+id,fields:[{category:'Affiliations',text:'Example University'}],verified:'Source reported',retrievedAt:'2026-12-01T00:00:00Z'});
    const st={coverage:new Map(),rows:new Map([['a',makeRow('a','First Candidate')],['b',makeRow('b','Second Candidate')]])};
    redraw(st);redraw(st);({st});`,{document:{body,getElementById:k=>ids[k],createElement:tag=>new Node(tag)},window:{IntersectionObserver:Observer},IntersectionObserver:Observer});
  const cards=st.feed.children.filter(n=>n.tag==='article');
  assert.equal(cards.length,2);assert.equal(observed.length,2,'progress updates do not reload existing cards');
  assert.deepEqual(cards.map(card=>card.children[0].children[1].children[1].textContent),['First Candidate','Second Candidate']);
  assert.equal(ids.results.children.some(n=>n.tag==='nav'),false);
});

test('exact LinkedIn portrait metadata works even with generic page type',()=>{
  const source=new URL('https://www.linkedin.com/in/example/'),platform={cdn:['licdn.com']};
  const page=(url,image)=>`<meta property="og:type" content="website"><meta property="og:url" content="${url}"><meta property="og:image" content="${image}">`;
  const portrait='https://media.licdn.com/dms/image/v2/X/profile-displayphoto-shrink_200_200/file';
  assert.equal(socialPortrait(page(source,portrait),source,platform).url,portrait);
  assert.equal(socialPortrait(page('https://www.linkedin.com/in/other/',portrait),source,platform),null);
  assert.equal(socialPortrait(page(source,'https://media.licdn.com/dms/image/some-banner'),source,platform),null);
});

test('photo route diagnostics distinguish an inaccessible profile from missing metadata',async()=>{
  const original=globalThis.fetch;
  try{
    const row={url:'https://www.instagram.com/example/'};
    globalThis.fetch=async()=>new Response(null,{status:302,headers:{location:'/accounts/login/'}});
    assert.equal((await photoResult(row)).status,'inaccessible');
    globalThis.fetch=async()=>new Response('<head></head>',{headers:{'content-type':'text/html'}});
    assert.equal((await photoResult(row)).status,'not-published');
    globalThis.fetch=async u=>{assert.equal(u.hostname,'commons.wikimedia.org');return Response.json({query:{pages:[{imageinfo:[{thumburl:'https://upload.wikimedia.org/test/thumb.jpg'}]}]}});};
    const image=await resolveCommonsThumbnail({credit:'https://commons.wikimedia.org/wiki/File:Example.jpg',url:'https://commons.wikimedia.org/original'});
    assert.equal(image.url,'https://upload.wikimedia.org/test/thumb.jpg');assert.match(image.fallback,/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/Example\.jpg$/);
  }finally{globalThis.fetch=original;}
});

