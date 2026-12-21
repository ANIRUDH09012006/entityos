import {additional,queryAdditional} from './additional.mjs';
const catalogueUrl='https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json';
export const providers={Crossref:{endpoint:'https://api.crossref.org/works',hosts:['crossref.org'],category:'Publications',auth:'Public',policy:'Public REST API; follows upstream rate limits'},DBLP:{endpoint:'https://dblp.org/search/author/api',hosts:['dblp.org'],category:'Academic authors',auth:'Public',policy:'Public author-search API'},Tavily:{endpoint:'https://api.tavily.com/search',hosts:['tavily.com'],category:'Indexed professional web',auth:'TAVILY_API_KEY',policy:'Indexed excerpts; provider quota applies'}};
const caches=new Map(), pending=new Map(), last=new Map();let generation=0;
export function clearResearch(){generation++;caches.clear();pending.clear();}
async function getJson(url,options={}){const r=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(14000)});if(!r.ok){const e=new Error(`HTTP ${r.status}`);e.status=r.status;throw e;}try { return await r.json(); }
  catch (cause) { throw new Error('Provider returned a non-JSON response', {cause}); }}
async function cached(id,tag,fn){const key=JSON.stringify([id,tag]);const hit=caches.get(key);if(hit&&Date.now()-hit.at<300000)return hit.value;if(pending.has(key))return pending.get(key);const now=Date.now(),slot=Math.max(now,(last.get(id)||0)+1000);if(slot-now>5000)throw new Error('Local rate limit; retry shortly');last.set(id,slot);const version=generation;
  const task=(async()=>{if(slot>now)await new Promise(r=>setTimeout(r,slot-now));const value=await fn();if(version===generation){caches.set(key,{at:Date.now(),value});while(caches.size>100)caches.delete(caches.keys().next().value);}return value;})();pending.set(key,task);try{return await task;}finally{if(pending.get(key)===task)pending.delete(key);}}
export const normalize=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tokenMatch=(value,query)=>normalize(query).split(' ').every(t=>normalize(value).split(' ').includes(t));
const orcidId=s=>/^(?:https:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i.exec(s||'')?.[1]?.toUpperCase();
const doiUrl=s=>/^10\.\d{4,9}\/\S+$/i.test(s||'')?'https://doi.org/'+s.split('/').map(encodeURIComponent).join('/'):null;
const readable=s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,450);
function record(provider,url,title,name,fields,extra={}){return {provider,type:provider,url,title:readable(title),name:readable(name),fields,verified:'Source-reported; not independently verified',retrievedAt:new Date().toISOString(),...extra};}
export function crossrefRows(works,{name,aff}){return works.flatMap(w=>{
  const url=doiUrl(w.DOI);if(!url)return [];
  return (w.author||[]).flatMap(a=>{const full=readable([a.given,a.family].filter(Boolean).join(' ')||a.name),org=(a.affiliation||[]).map(x=>readable(x.name)).filter(Boolean);if(!tokenMatch(full,name)||(aff&&!normalize(org.join(' ')).includes(normalize(aff))))return [];
    const title=readable(w.title?.[0])||w.DOI,year=w.published?.['date-parts']?.[0]?.[0];return [record('Crossref',url,title,full,[{category:'Publications',text:title,...(Number.isInteger(year)?{year}:{})},...org.map(text=>({category:'Affiliations',text}))],{orcid:orcidId(a.ORCID),relationships:(w.author||[]).filter(p=>p!==a).slice(0,12).map(p=>({type:'Co-authored',name:readable([p.given,p.family].filter(Boolean).join(' ')||p.name),work:title})).filter(p=>p.name),snippet:[title,...org].join(' · ')})];});});}
export function dblpRows(hits,{name,aff}){return hits.flatMap(({info:a})=>{const full=String(a?.author||'').replace(/ \d{4}$/,'');if(!tokenMatch(full,name)||!/^https:\/\/dblp\.org\/pid\/[\w/-]+(?:\.html)?$/.test(a?.url||''))return [];const notes=Array.isArray(a.notes?.note)?a.notes.note:[a.notes?.note];const org=notes.filter(x=>x?.['@type']==='affiliation').map(x=>readable(x.text)).filter(Boolean);if(aff&&!normalize(org.join(' ')).includes(normalize(aff)))return [];return [record('DBLP',a.url,full,full,org.map(text=>({category:'Affiliations',text})),{orcid:orcidId(a.orcid),snippet:org.join(' · ')})];});}
export async function searchProvider(id,args){return cached(id,args,async()=>{
  if(Object.hasOwn(additional,id))return queryAdditional(id,args,{getJson,record,readable,normalize,tokenMatch,orcidId});
  const u=new URL(providers[id].endpoint);let results,next=null;
  if(id==='Crossref'){
    const offsetToken = /^offset:(\d{1,4})$/.exec(args.cursor || '');
    const offset = offsetToken ? Number(offsetToken[1]) : 0;
    const cursor = args.cursor && !offsetToken ? args.cursor : null;
    if (!cursor && offset >= 1000) return {results: [], next: null};
    u.search=new URLSearchParams({
      'query.author':args.name, ...(args.focus?{'query.bibliographic':args.focus}:{}),
      rows:args.depth, ...(cursor ? {cursor} : {offset}), select:'DOI,title,author,published',
    });
    const message=(await getJson(u)).message;
    results=crossrefRows(message.items,args);
    if(message.items.length===args.depth){
      if (cursor) next=message['next-cursor']||null;
      else if (offset+args.depth<Math.min(1000,Number(message['total-results']))) next='offset:'+(offset+args.depth);
    }
  }
  if(id==='DBLP'){const offset=Math.max(0,Number(args.cursor)||0);u.search=new URLSearchParams({q:args.name,h:args.depth,f:offset,format:'json'});const h=(await getJson(u)).result.hits;results=dblpRows(h.hit||[],args);if(offset+Number(h['@sent'])<Number(h['@total']))next=String(offset+Number(h['@sent']));}
  return {results,next};
});}
export function catalogueRows(root){const map=new Map(),stack=[{node:root,path:[]}];while(stack.length){const {node,path}=stack.pop();if(!node||typeof node!=='object')continue;const label=String(node.name||'');const trail=label?[...path,label]:path;for(const child of Array.isArray(node.children)?node.children:[])stack.push({node:child,path:trail});if(!node.url)continue;try{const u=new URL(node.url),host=u.hostname.replace(/^www\./,'');if(u.protocol!=='https:'||!/(^|\.)(crossref\.org|dblp\.org|orcid\.org|openalex\.org|semanticscholar\.org|github\.com|scholar\.google\.com|patents\.google\.com)$/.test(host))continue;if(/leak|breach|people search|reverse|phone|address|password|dork/i.test(trail.join(' ')))continue;map.set(u.href,{name:label,url:u.href,category:trail.slice(1,-1).join(' / '),api:node.api??null,registration:node.registration??null,status:node.status||'Not reported',automation:'Not authorized by catalogue listing alone'});}catch{}}
  return [...map.values()];}
export const loadCatalogue=()=>cached('Catalogue','v1',async()=>catalogueRows(await getJson(catalogueUrl)));
const excluded=/leak|breach|people search|reverse (?:phone|image)|phone number|address lookup|password|dork|dark web|tracking|data broker|deanonym/i;
export function analyseCatalogue(root){
  const stack=[{node:root,trail:[]}],seen=new Set(),resources=[];let discovered=0,excludedCount=0,unreviewed=0;
  const professionalHosts=/(?:^|\.)(?:orcid\.org|openalex\.org|dblp\.org|semanticscholar\.org|github\.com|gitlab\.com|crossref\.org|wikidata\.org|arxiv\.org|patentsview\.org|patents\.google\.com|scholar\.google\.com|data\.gov|researchgate\.net|acm\.org|ieee\.org|wipo\.int)$/i;
  while(stack.length){const {node,trail}=stack.pop();if(!node||typeof node!=='object')continue;const path=[...trail,String(node.name||'')];for(const child of node.children||[])stack.push({node:child,trail:path});if(!node.url||seen.has(node.url))continue;seen.add(node.url);discovered++;
    if(excluded.test(path.join(' '))||node.googleDork){excludedCount++;continue;}
    try{const u=new URL(node.url);if(u.protocol!=='https:'||!professionalHosts.test(u.hostname)){unreviewed++;continue;}
      resources.push({name:path.at(-1),url:u.href,category:path.slice(1,-1).join(' / '),information:node.output||node.description||'Not documented',parameters:node.input||'Not documented',api:node.api??null,registration:node.registration??null,authentication:node.invitationOnly?'Invitation required':node.registration?'Registration indicated':'Not verified',status:node.status||'Not reported',rateLimits:'Not verified from the catalogue',automation:'Unreviewed unless a separately configured connector exists'});
    }catch{unreviewed++;}
  }return {discovered,excluded:excludedCount,unreviewed,resources};
}
export const loadCatalogueReport=()=>cached('Catalogue','complete-report',async()=>analyseCatalogue(await getJson(catalogueUrl)));
export function groupEvidence(rows){const groups=new Map();for(const r of rows){const key=r.orcid?'orcid:'+r.orcid:r.url+'|'+normalize(r.name);if(!groups.has(key))groups.set(key,{key,name:r.name||r.title,orcid:r.orcid,records:[]});const group=groups.get(key);if(!group.records.some(x=>x.url===r.url&&x.provider===r.provider))group.records.push(r);}return [...groups.values()];}

