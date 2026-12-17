import {normalize} from './research.mjs';
const orgs=row=>new Map((row.fields||[]).filter(f=>f.category==='Affiliations'&&normalize(f.text).length>=5).map(f=>[normalize(f.text),f.text]));
const context=row=>(row.fields||[]).map(f=>`${f.category}: ${f.text}`).join('\n').slice(0,1200);
const model=process.env.ENTITYOS_EMBED_MODEL?.trim();
export function matchLead(a,b){
  const name=normalize(a.name);
  if(!name.includes(' ')||name!==normalize(b.name)||a.url===b.url||a.provider===b.provider||a.orcid&&b.orcid)return null;
  const aa=orgs(a),bb=orgs(b),shared=[...aa].filter(([key])=>bb.has(key)).map(([,text])=>text);
  if(!shared.length)return null;
  return {id:b.id,name:b.name,url:b.url,provider:b.provider,shared,confidence:shared.length>1?'Moderate':'Limited'};
}
export function cosine(a,b){if(!a?.length||a.length!==b?.length)return null;let ab=0,aa=0,bb=0;for(let i=0;i<a.length;i++){ab+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}return aa&&bb&&Number.isFinite(ab)?Math.max(-1,Math.min(1,ab/Math.sqrt(aa*bb))):null;}
export async function compareCandidates(anchor,others){
  const leads=others.flatMap(row=>{const lead=matchLead(anchor,row);return lead?[{lead,row}]:[];}).sort((a,b)=>b.lead.shared.length-a.lead.shared.length).slice(0,12);
  if(!model||!leads.length)return {status:model?'ready':'off',leads:leads.map(x=>x.lead)};
  try{const r=await fetch('http://127.0.0.1:11434/api/embed',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,input:[context(anchor),...leads.map(x=>context(x.row))]}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error();const v=(await r.json()).embeddings;if(!Array.isArray(v)||v.length!==leads.length+1)throw Error();
    return {status:'ready',leads:leads.map(({lead},i)=>({...lead,similarity:cosine(v[0],v[i+1])})).sort((a,b)=>b.shared.length-a.shared.length||(b.similarity??-2)-(a.similarity??-2))};
  }catch{return {status:'unavailable',leads:leads.map(x=>x.lead)};}
}

