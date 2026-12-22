import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {classify,retryPhoto} from './enrich.mjs';
import {searchProvider,loadCatalogueReport,clearResearch,normalize} from './research.mjs';
import {additional} from './additional.mjs';
import {compareCandidates} from './matching.mjs';
import {documentTarget,retrieveDocument} from './documents.mjs';
import {webSources,searchWeb,clearWeb,frameworkHosts} from './web-search.mjs';
import {newRun,publicRun,executeRun} from './frontier.mjs';
import {SourceEngine} from './source-engine.mjs';
import {synthesizeReport} from './ai-report.mjs';
const sourceEngine=new SourceEngine();
const key=process.env.TAVILY_API_KEY?.trim();
if(!key)console.warn('Tavily is disabled: TAVILY_API_KEY is not set. Academic connectors remain available.');
const host='127.0.0.1',port=Number(process.env.ENTITYOS_PORT||4173);
const candidates=new Map(),runs=new Map();let session=0;
const official=['Crossref','DBLP',...Object.keys(additional)],sources=[...webSources,...official];
const lookup=(source,args)=>webSources.includes(source)?searchWeb(source,args):searchProvider(source,args);
const available=source=>webSources.includes(source)?!!process.env.TAVILY_API_KEY:source==='ORCID'?!!process.env.ORCID_ACCESS_TOKEN:source==='PatentsView'?!!process.env.PATENTSVIEW_API_KEY:true;
function remember(record,generation){if(generation!==session)return null;const result={...record,id:randomUUID(),documentAvailable:!!documentTarget(record.url)};candidates.set(result.id,{...result});while(candidates.size>4000)candidates.delete(candidates.keys().next().value);return result;}
export async function handleRequest(req,res){
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
  if(req.headers.host!==`${host}:${port}`||req.headers['sec-fetch-site']==='cross-site')return json(403,{error:`Open EntityOS at http://${host}:${port}.`});
  const u=new URL(req.url,`http://${host}:${port}`);
  const localWrite=req.method==='POST'&&req.headers.origin===`http://${host}:${port}`;
  if(localWrite&&u.pathname==='/api/clear'){session++;for(const r of runs.values())r.cancelled=true;runs.clear();candidates.clear();clearResearch();clearWeb();return json(200,{ok:true});}
  if(localWrite&&u.pathname==='/api/research/start'){
    const name=u.searchParams.get('name')?.trim()||'',aff=u.searchParams.get('aff')?.trim()||'',source=u.searchParams.get('source')||'All professional sources',section=u.searchParams.get('section')||'';
    const anchorId=u.searchParams.get('anchor'),anchor=anchorId?candidates.get(anchorId):null;
    if(!normalize(name)||name.length>100||aff.length>100||(!sources.includes(source)&&source!=='All professional sources')||(anchorId&&!anchor)||!['','Publications','Projects','Patents'].includes(section))return json(400,{error:'Invalid research parameters or expired candidate.'});
    for(const r of runs.values())if(r.status==='running')r.cancelled=true;
    const run=newRun({name,aff,source,section,anchor,mode:u.searchParams.get('mode'),budget:u.searchParams.get('budget'),iterations:u.searchParams.get('iterations'),depth:u.searchParams.get('depth')});
    runs.set(run.id,run);while(runs.size>6)runs.delete(runs.keys().next().value);const generation=session;
    void executeRun(run,{search:lookup,available,register:r=>remember(r,generation),document:r=>retrieveDocument(documentTarget(r.url))});
    return json(202,{id:run.id});
  }
  if(u.pathname==='/api/research/run'){
    const run=runs.get(u.searchParams.get('id'));if(!run)return json(404,{error:'Research run not found.'});
    if(localWrite){run.cancelled=true;return json(202,{status:'stopping'});}
    if(req.method==='GET')return json(200,publicRun(run));
  }
  if(req.method!=='GET')return json(405,{error:'Method not allowed.'});
  if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(await readFile(new URL('./dist/tavily.html',import.meta.url)));}
  if(u.pathname==='/api/catalogue'){
    const tasks=[...runs.values()].flatMap(r=>r.tasks).filter(t=>sources.includes(t.source)),connectors={implemented:official.length+1,operational:new Set(tasks.filter(t=>t.state==='done').map(t=>webSources.includes(t.source)?'Tavily':t.source)).size,failed:new Set(tasks.filter(t=>t.state==='failed').map(t=>webSources.includes(t.source)?'Tavily':t.source)).size,disabled:official.filter(s=>!available(s)).length+Number(!available('Web'))};
    try{return json(200,{...await loadCatalogueReport(),connectors});}catch(e){return json(200,{resources:[],discovered:null,excluded:null,unreviewed:null,connectors,error:'Catalogue unavailable: '+e.message});}
  }
  if(u.pathname==='/api/sources')return json(200,{connectors:Object.entries(additional).map(([id,x])=>({id,auth:x.auth})),embedding:!!process.env.ENTITYOS_EMBED_MODEL});
  if(u.pathname==='/api/source-coverage'){const coverage=await sourceEngine.coverage();const framework=await frameworkHosts();return json(200,{...coverage,selectedHosts:framework.hosts.length});}
  if(u.pathname==='/api/framework-sources'){
    const selected=await frameworkHosts();
    return json(200,{discovered:selected.registry.resources.length,selectedHosts:selected.hosts.length,hosts:selected.hosts});
  }
  if(u.pathname==='/api/report'){
    const candidate=candidates.get(u.searchParams.get('id'));
    if(!candidate)return json(404,{error:'Run the search again to refresh this result.'});
    const evidence=[candidate,...[...candidates.values()].filter(row=>row.associationKey&&row.associationKey===candidate.associationKey).slice(0,100)];
    return json(200,await synthesizeReport(evidence));
  }
  if(['/api/photo','/api/document','/api/matches'].includes(u.pathname)){
    const candidate=candidates.get(u.searchParams.get('id'));
    if(!candidate)return json(404,{error:'Run the search again to refresh this result.'});
    if(u.pathname==='/api/photo'){
      const now=Date.now();
      if(!candidate.photo||now>=candidate.photo.expires||(u.searchParams.get('refresh')==='1'&&candidate.photo.status==='found'&&now-candidate.photo.completed>=10000)){
        const entry={expires:now+60000,promise:retryPhoto(candidate)};candidate.photo=entry;
        entry.promise.then(result=>{entry.status=result.status;entry.completed=Date.now();entry.expires=entry.completed+Math.max(result.retryAfterMs||0,result.retryable?30000:300000);});
      }
      return json(200,await candidate.photo.promise);
    }
    if(u.pathname==='/api/document'){
      const target=documentTarget(candidate.url);if(!target)return json(422,{error:'No approved full-text connector for this source.'});
      try{candidate.document??=retrieveDocument(target);return json(200,await candidate.document);}
      catch(e){candidate.document=null;return json(502,{error:e.message});}
    }
    const ids=[...new Set((u.searchParams.get('ids')||'').slice(0,16000).split(','))];
    try{return json(200,await compareCandidates(candidate,ids.map(id=>candidates.get(id)).filter(Boolean)));}catch{return json(502,{error:'Candidate comparison failed.'});}
  }
  if(u.pathname==='/api/detail'){
    const candidate=candidates.get(u.searchParams.get('id'));
    if(!candidate)return json(404,{error:'Run the search again to refresh this result.'});
    candidate.detail??=candidate.fields?.length?Promise.resolve({facts:[],status:'structured'}):classify(candidate);
    return json(200,{ai:await candidate.detail});
  }
  if(u.pathname!=='/api/search')return json(404,{error:'Not found.'});
  const name=u.searchParams.get('name')?.trim()||'',aff=u.searchParams.get('aff')?.trim()||'',source=u.searchParams.get('source')||'Web';
  const depth=Number(u.searchParams.get('depth')||20),cursor=u.searchParams.get('cursor');
  if(!normalize(name)||name.length>100||aff.length>100||!sources.includes(source)||![10,20,40].includes(depth)||cursor?.length>1500)return json(400,{error:'Invalid search parameters.'});
  const generation=session;
  try{const data=await lookup(source,{name,aff,depth,cursor});return json(200,{results:data.results.map(x=>remember(x,generation)).filter(Boolean),next:data.next,...(data.sourceCoverage?{sourceCoverage:data.sourceCoverage}:{})});}
  catch(e){return json(e.disabled?503:502,{error:source+' unavailable: '+e.message});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=createServer((req,res)=>{void handleRequest(req,res).catch(error=>{console.error(error?.stack||error);if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Local request failed.'}));});});
  server.listen(port,host,()=>console.log(`EntityOS: http://${host}:${port}`));
}

