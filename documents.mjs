import {spawn} from 'node:child_process';
const headers={'User-Agent':'EntityOSLocal/1.0 (user-initiated public research)'};
export function documentTarget(value){
  try{const u=new URL(value);if(u.protocol!=='https:'||u.port||u.username||u.password)return null;
    if(u.hostname==='en.wikipedia.org'&&/^\/wiki\/[^/:]+$/.test(u.pathname)){const title=decodeURIComponent(u.pathname.slice(6));if(!title||/[:|/]/.test(title))return null;const api=new URL('https://en.wikipedia.org/w/api.php');api.search=new URLSearchParams({action:'query',prop:'extracts|pageprops',explaintext:'1',titles:title,ppprop:'disambiguation',format:'json',formatversion:'2',maxlag:'5'});return {kind:'Wikipedia text',url:api.href,credit:'https://en.wikipedia.org'+u.pathname};}
    if(!['arxiv.org','export.arxiv.org','www.arxiv.org'].includes(u.hostname))return null;
    const id=/^\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?$/i.exec(u.pathname)?.[1];
    if(id)return {kind:'arXiv PDF',url:'https://export.arxiv.org/pdf/'+id,credit:'https://arxiv.org/pdf/'+id};
  }catch{}
  return null;
}
async function bounded(r,max){const reader=r.body?.getReader();if(!reader)throw Error('No document body');const chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Document exceeds the local size limit');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}return Buffer.concat(chunks);}
function pdfText(bytes){return new Promise((resolve,reject)=>{
  const child=spawn('pdftotext',['-f','1','-l','12','-enc','UTF-8','-','-'],{windowsHide:true,timeout:15000});let output='',overflow=false;
  child.once('error',e=>reject(Error(e.code==='ENOENT'?'Install Poppler and add pdftotext to PATH to extract PDFs.':'Could not start the PDF reader.')));
  child.stdin.on('error',()=>{});child.stdout.setEncoding('utf8');child.stderr.resume();child.stdout.on('data',chunk=>{if(output.length+chunk.length>180000){overflow=true;child.kill();}else output+=chunk;});child.once('close',code=>code===0&&!overflow?resolve(output):reject(Error('PDF parsing failed or reached its resource limit.')));child.stdin.end(bytes);
});}
let pdfPending=false,lastPdf=0;
export async function retrieveDocument(target){
  const pdf=target.kind==='arXiv PDF';if(pdf&&(pdfPending||Date.now()-lastPdf<3000))throw Error('PDF source is cooling down. Try again in a few seconds.');if(pdf){pdfPending=true;lastPdf=Date.now();}
  try{const r=await fetch(target.url,{headers,redirect:'error',signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error(`Document source returned HTTP ${r.status}`);
    const bytes=await bounded(r,pdf?10*1024*1024:2*1024*1024);let text;
    if(pdf){if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Source did not return a PDF');text=await pdfText(bytes);}
    else{const page=JSON.parse(bytes.toString('utf8')).query?.pages?.[0];if(!page||Object.hasOwn(page.pageprops||{},'disambiguation'))throw Error('No readable article text');text=page.extract||'';}
    const blocks=text.split(/\n\s*\n|\f/).map(s=>s.replace(/\s+/g,' ').trim()).filter(s=>s.length>=35&&!/\b(born|birth|married|spouse|children|lives in|family life|personal life|correspondence)\b|\S+@\S+|\b(?:phone|mobile)\s*:/i.test(s));
    const relevant=pdf?blocks:blocks.filter(s=>/\b(research|university|professor|career|degree|award|engineer|publication|founded|worked|patent|laboratory)\b/i.test(s));
    return {kind:target.kind,url:target.credit,retrievedAt:new Date().toISOString(),excerpts:relevant.slice(0,8).map(s=>s.slice(0,500)),status:'Source text, not verified biographical claims'};
  }finally{if(pdf)pdfPending=false;}
}

