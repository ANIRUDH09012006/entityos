import {githubAvatar} from './portraits.mjs';
export const additional={
  GitHub:{endpoint:'https://api.github.com/search/users',auth:'Optional GITHUB_TOKEN'},
  ORCID:{endpoint:'https://pub.orcid.org/v3.0/expanded-search/',auth:'ORCID_ACCESS_TOKEN'},
  OpenAlex:{endpoint:'https://api.openalex.org/authors',auth:'Optional OPENALEX_API_KEY'},
  'Semantic Scholar':{endpoint:'https://api.semanticscholar.org/graph/v1/author/search',auth:'Optional SEMANTIC_SCHOLAR_API_KEY'},
  PatentsView:{endpoint:'https://search.patentsview.org/api/v1/patent/',auth:'PATENTSVIEW_API_KEY'},
  Wikidata:{endpoint:'https://www.wikidata.org/w/api.php',auth:'Public'},
};
const oneOrList=x=>Array.isArray(x)?x:x?[x]:[];
const claims=(node,p)=>oneOrList(node.claims?.[p]).filter(x=>x.rank!=='deprecated').sort((a,b)=>Number(b.rank==='preferred')-Number(a.rank==='preferred')).map(x=>x.mainsnak?.datavalue?.value);
const professional=/\b(engineer(?:ing)?|academic|scientist|researcher|physicist|mathematician|professor|inventor|entrepreneur|executive|computer scientist|economist|architect|physician|chemist|biologist|historian|academic scholar|statistician)\b/i;
export function directProfileLink(value){try{const u=new URL(value);if(u.protocol!=='https:'||u.port||u.username||u.password)return null;
  if(!['www.linkedin.com','linkedin.com'].includes(u.hostname)||!/^\/in\/[a-z\d_.%-]+\/?$/i.test(u.pathname))return null;
  return 'https://www.linkedin.com'+u.pathname.replace(/\/$/,'').toLowerCase();
}catch{return null;}}
export function commonsImage(file,record){
  if(typeof file!=='string'||file.length>200||/[\\/\u0000-\u001f]/.test(file)||!(/\.(jpg|jpeg|png|webp)$/i.test(file)))return null;
  const f=encodeURIComponent(file.replaceAll(' ','_'));
  return {url:`https://commons.wikimedia.org/wiki/Special:Redirect/file/${f}?width=320`,credit:`https://commons.wikimedia.org/wiki/File:${f}`,record};
}
export async function queryAdditional(id,args,{getJson,record,readable,normalize,tokenMatch,orcidId}){
  const {name,aff,depth,cursor}=args,u=new URL(additional[id].endpoint);
  const offset=/^\d{1,7}$/.test(cursor||'')?Number(cursor):0;
  const affiliation=org=>!aff||normalize(org.join(' ')).includes(normalize(aff));
  const profile=(url,full,org,extra={},fields=[])=>tokenMatch(full,name)&&affiliation(org)?[record(id,url,full,full,[...org.map(text=>({category:'Affiliations',text})),...fields],{snippet:[...org,...fields.map(f=>f.text)].join(' · '),...extra})]:[];
  switch(id){
    case 'GitHub':{
      const q=normalize(name);if(!q.includes(' '))return {results:[],next:null};
      const page=offset||1,headers={Accept:'application/vnd.github+json','User-Agent':'EntityOSLocal/1.0'};const token=process.env.GITHUB_TOKEN?.trim();if(token)headers.Authorization='Bearer '+token;
      if(args.handle){const login=args.handle;if(!/^[a-z\d][a-z\d-]{0,38}$/i.test(login))return {results:[],next:null};
        const a=await getJson(new URL('https://api.github.com/users/'+encodeURIComponent(login)),{headers});if(a.type!=='User'||a.login?.toLowerCase()!==login.toLowerCase()||normalize(a.name)!==q)return {results:[],next:null};
        const org=readable(a.company);const direct=directProfileLink(a.blog);const url='https://github.com/'+a.login;
        return {results:profile(url,a.name,org&&(!aff||normalize(org).includes(normalize(aff)))?[org]:[],{directLinks:direct?[direct]:[],image:githubAvatar(a)}),next:null};
      }
      u.search=new URLSearchParams({q:'"'+q+'" in:fullname type:user',page,per_page:depth});
      const body=await getJson(u,{headers}),items=oneOrList(body.items),seen=new Set();
      const results=items.flatMap(a=>{
        if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(a.login||'')||seen.has(a.login))return [];
        seen.add(a.login);return [record(id,'https://github.com/'+a.login,a.login,'',[],{handle:a.login,image:githubAvatar(a),snippet:'Public GitHub name-search hit. Open the exact account to confirm the name and affiliation.',verified:'Search lead only; identity not corroborated'})];
      });return {results,next:page*depth<Math.min(1000,body.total_count)&&items.length?String(page+1):null};
    }
    case 'ORCID':{
      const token=process.env.ORCID_ACCESS_TOKEN?.trim();if(!token)throw Error('Set ORCID_ACCESS_TOKEN with read-public scope');
      const phrase=normalize(name);u.search=new URLSearchParams({q:`given-and-family-names:"${phrase}"`,start:offset,rows:depth});
      const body=await getJson(u,{headers:{Accept:'application/json',Authorization:`Bearer ${token}`}}),items=body['expanded-result']||[];
      const results=items.flatMap(a=>{const orcid=orcidId(a['orcid-id']);return orcid?profile('https://orcid.org/'+orcid,[a['given-names'],a['family-names']].filter(Boolean).join(' '),oneOrList(a['institution-name']).map(readable).filter(Boolean),{orcid}):[];});
      return {results,next:offset+items.length<Math.min(1000,Number(body['num-found']))&&items.length?String(offset+items.length):null};
    }
    case 'OpenAlex':{
      u.search=new URLSearchParams({search:name,cursor:cursor||'*',per_page:depth,select:'id,display_name,orcid,affiliations,last_known_institutions'});
      const key=process.env.OPENALEX_API_KEY?.trim();if(key)u.searchParams.set('api_key',key);
      const body=await getJson(u),items=body.results;
      const results=items.flatMap(a=>{if(!/^https:\/\/openalex\.org\/A\d+$/.test(a.id))return [];const org=[...new Set([...oneOrList(a.last_known_institutions),...oneOrList(a.affiliations).map(x=>x.institution)].map(x=>readable(x?.display_name)).filter(Boolean))];return profile(a.id,a.display_name,org,{orcid:orcidId(a.orcid)});});
      return {results,next:items.length?body.meta?.next_cursor||null:null};
    }
    case 'Semantic Scholar':{
      u.search=new URLSearchParams({query:name,offset,limit:depth,fields:'name,affiliations'});
      const key=process.env.SEMANTIC_SCHOLAR_API_KEY?.trim();const body=await getJson(u,key?{headers:{'x-api-key':key}}:{});
      const results=(body.data||[]).flatMap(a=>/^\d+$/.test(a.authorId)?profile('https://www.semanticscholar.org/author/'+a.authorId,a.name,oneOrList(a.affiliations).map(readable).filter(Boolean)):[]);
      return {results,next:Number.isInteger(body.next)?String(body.next):null};
    }
    case 'PatentsView':{
      const key=process.env.PATENTSVIEW_API_KEY?.trim();if(!key)throw Error('Set PATENTSVIEW_API_KEY');
      const words=name.trim().split(/\s+/);if(words.length<2)throw Error('Enter a first and last name for inventor search');
      const after=/^[A-Z0-9]+$/i.test(cursor||'')?[cursor]:null;
      const q={_and:[{'inventors.inventor_name_first':words[0]},{'inventors.inventor_name_last':words.at(-1)}]};
      const body=await getJson(u,{method:'POST',headers:{'X-Api-Key':key,'Content-Type':'application/json'},body:JSON.stringify({q,f:['patent_id','patent_title','patent_date','inventors.inventor_name_first','inventors.inventor_name_last'],s:[{patent_id:'asc'}],o:{size:depth,...(after?{after}:{})}})});
      if(body.error)throw Error('PatentSearch rejected the query');const items=body.patents||[];
      const results=items.flatMap(p=>{if(!/^[A-Z0-9]+$/i.test(p.patent_id))return [];const date=/^\d{4}-\d{2}-\d{2}$/.test(p.patent_date)?p.patent_date:null,title=readable(p.patent_title)||p.patent_id;const url='https://patents.google.com/patent/US'+p.patent_id.replace(/^US/i,'');return oneOrList(p.inventors).flatMap(a=>{const full=[a.inventor_name_first,a.inventor_name_last].filter(Boolean).join(' ');return tokenMatch(full,name)?[record(id,url,title,full,[{category:'Patents',text:title,...(date?{year:Number(date.slice(0,4))}:{})}],{snippet:title,verificationNote:aff?'Affiliation not checked for patent records.':''})]:[];});});
      return {results,next:items.length===depth?String(items.at(-1).patent_id):null};
    }
    case 'Wikidata':{
      const limit=Math.min(depth,20),headers={'User-Agent':'EntityOSLocal/1.0 (user-initiated public research)'},base={format:'json',maxlag:'5'};
      u.search=new URLSearchParams({...base,action:'wbsearchentities',search:name,language:'en',type:'item',limit,continue:offset});
      const found=await getJson(u,{headers});if(found.error)throw Error('Wikidata search temporarily unavailable');const ids=(found.search||[]).map(x=>x.id).filter(x=>/^Q\d+$/.test(x));
      if(!ids.length)return {results:[],next:null};
      u.search=new URLSearchParams({...base,action:'wbgetentities',ids:ids.join('|'),props:'labels|descriptions|claims',languages:'en'});
      const data=await getJson(u,{headers});if(data.error)throw Error('Wikidata entity lookup temporarily unavailable');
      const results=ids.flatMap(id=>{const e=data.entities?.[id];if(!e||!claims(e,'P31').some(x=>x?.id==='Q5'))return [];const full=e.labels?.en?.value,description=readable(e.descriptions?.en?.value);if(!tokenMatch(full,name)||!professional.test(description)||(aff&&!normalize(description).includes(normalize(aff))))return [];
        const url=`https://www.wikidata.org/wiki/${id}`,image=claims(e,'P18').map(x=>commonsImage(x,url)).find(Boolean)||null;return [record('Wikidata',url,full,full,[{category:'Professional overview',text:description}],{snippet:description,image,orcid:orcidId(claims(e,'P496')[0])})];});
      return {results,next:Number.isInteger(found['search-continue'])?String(found['search-continue']):null};
    }
    default:throw Error('Unknown connector');
  }
}

