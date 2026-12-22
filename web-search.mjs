import {normalize} from './research.mjs';
import {readFile} from 'node:fs/promises';
export const webDomains={LinkedIn:['linkedin.com'],Instagram:['instagram.com'],Facebook:['facebook.com'],Academic:['orcid.org','dblp.org','arxiv.org','doi.org','semanticscholar.org'],Projects:['github.com','gitlab.com'],Patents:['patents.google.com','patentscope.wipo.int']};
export const webSources=['Web',...Object.keys(webDomains)];
webSources.push('Framework');
let frameworkRegistry;
export async function frameworkHosts(){
  if(frameworkRegistry)return frameworkRegistry;
  frameworkRegistry=JSON.parse(await readFile(new URL('./source_registry.json',import.meta.url),'utf8'));
  const hosts=new Map();
  for(const resource of frameworkRegistry.resources){
    if(resource.pricing==='paid-only'||resource.use_status!=='eligible'||resource.india_profile_relevance!=='relevant')continue;
    try{
      const url=new URL(resource.url);
      if(url.protocol==='https:'||url.protocol==='http:'){
        const host=url.hostname.replace(/^www\./,'');
        if(host&&!hosts.has(host))hosts.set(host,{host,name:resource.name,url:resource.url});
      }
    }catch{}
  }
  return {registry:frameworkRegistry,hosts:[...hosts.values()]};
}
export function searchQuery(source,{name,aff='',focus=''}){
  const purpose={Web:'professional profile university company',LinkedIn:'professional profile',Instagram:'professional creator portfolio',Facebook:'professional creator portfolio',Academic:'research publication author',Projects:'technical project repository',Patents:'inventor patent'}[source];
  return [name,aff,focus].filter(Boolean).map(x=>JSON.stringify(x)).join(' ')+' '+(source==='Framework'?'public professional India profile organization':purpose);
}
const cache=new Map(),pending=new Map();let nextAllowed=0,epoch=0;
export function clearWeb(){epoch++;cache.clear();pending.clear();}
export async function searchWeb(source,args){
  const apiKey=process.env.TAVILY_API_KEY?.trim();if(!apiKey)return Promise.reject(Object.assign(Error('Tavily disabled: set TAVILY_API_KEY.'),{status:503,disabled:true}));
  const query=searchQuery(source,args),key=JSON.stringify([source,query,args.depth]);const old=cache.get(key);
  if(old&&Date.now()-old.at<300000)return Promise.resolve(old.value);if(pending.has(key))return pending.get(key);
  const now=Date.now(),slot=Math.max(nextAllowed,now);if(slot-now>8000)return Promise.reject(Object.assign(Error('Local Tavily rate limit'),{status:429}));nextAllowed=slot+1000;
  const generation=epoch;
  const task=(async()=>{
    if(slot>now)await new Promise(resolve=>setTimeout(resolve,slot-now));
    let includeDomains;
    if(source==='Framework'){
      const selected=await frameworkHosts();
      includeDomains=selected.hosts.map(x=>x.host).slice(0,1000);
    }
    const response=await fetch('https://api.tavily.com/search',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(18000),body:JSON.stringify({query,search_depth:'basic',max_results:Math.min(args.depth||20,20),include_raw_content:false,include_images:false,include_answer:false,...(includeDomains?{include_domains:includeDomains}:webDomains[source]?{include_domains:webDomains[source]}:{})})});
    if(!response.ok)throw Object.assign(Error(response.status===401||response.status===403?'Tavily rejected the credentials or request.':'Tavily returned HTTP '+response.status),{status:response.status});
    const {results=[]}=await response.json(),out=[];
    for(const r of results){try{const u=new URL(r.url);if(u.protocol!=='https:'||u.username||u.password||u.port)continue;u.hash='';for(const k of [...u.searchParams.keys()])if(/^(?:utm_|trk$|ref$|fbclid$)/i.test(k))u.searchParams.delete(k);const host=u.hostname.replace(/^www\./,'');
      const type=Object.keys(webDomains).find(k=>webDomains[k].some(d=>host===d||host.endsWith('.'+d)))||'Web';
      if(type==='LinkedIn'&&!/^\/in\//i.test(u.pathname))continue;
      if(['Instagram','Facebook'].includes(type)&&/^\/(p|reel|reels|stories|groups|share|watch|photo|people|profile\.php)(\/|$)/i.test(u.pathname))continue;
      const title=String(r.title||host).slice(0,250),snippet=String(r.content||'').split(/\n/).filter(line=>!/@[a-z\d.-]+\.[a-z]{2,}|\b(?:phone|address|mobile)\s*:/i.test(line)).join('\n').slice(0,1100);
      const a=normalize(args.name),t=normalize(title);
      if(!t.includes(a)&&!normalize(snippet).includes(a))continue;
      const displayed=title.split(/\s+(?:[-–—|]|·)\s+/)[0];
      const reportedName=type==='LinkedIn'&&a.includes(' ')&&normalize(displayed)===a?displayed:undefined;
      out.push({url:u.href,title,type,snippet,name:reportedName,provider:'Tavily',retrievedAt:new Date().toISOString(),verified:'Indexed excerpt; not independently verified'});
    }catch{}}
    const value={results:out,next:null};if(epoch===generation){cache.set(key,{at:Date.now(),value});while(cache.size>100)cache.delete(cache.keys().next().value);}return value;
  })().finally(()=>{if(pending.get(key)===task)pending.delete(key);});pending.set(key,task);return task;
}

