const validHttps=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null;}catch{return null;}};
const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();

export function githubAvatar(user){
  if(user?.type!=='User'||!/^[a-z\d][a-z\d-]{0,38}$/i.test(user.login||''))return null;
  const img=validHttps(user.avatar_url);if(img?.hostname!=='avatars.githubusercontent.com')return null;
  return {url:img.href,credit:'https://github.com/'+encodeURIComponent(user.login),kind:'account-avatar'};
}

// An institution must be approved explicitly before the connector requests its pages.
// No arbitrary hosts, redirects, credentials, or name-based image search are used.
export function approvedInstitution(value,hosts=process.env.ENTITYOS_PROFILE_HOSTS||''){
  const url=validHttps(value);if(!url)return false;
  return String(hosts).split(',').map(x=>x.trim().toLowerCase()).filter(Boolean).includes(url.hostname)&&/\.(?:edu(?:\.[a-z]{2})?|ac\.[a-z]{2})$/i.test(url.hostname);
}
export function institutionalPortrait(html,source,title){
  const page=validHttps(source);if(!page)return null;
  const strip=u=>u.pathname.replace(/\/$/,'');
  const samePage=value=>{const u=validHttps(value);return u&&u.hostname===page.hostname&&strip(u)===strip(page)&&!u.search;};
  for(const tag of html.matchAll(/<script\b[^>]*\btype\s*=\s*(["'])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script>/gi)){
    let raw;try{raw=JSON.parse(tag[2]);}catch{continue;}
    const nodes=[...(Array.isArray(raw)?raw:[raw])];let count=0;
    while(nodes.length&&count++<100){const node=nodes.shift();if(!node||typeof node!=='object')continue;
      if(Array.isArray(node['@graph']))nodes.push(...node['@graph']);
      const type=Array.isArray(node['@type'])?node['@type']:[node['@type']];
      if(!type.some(t=>t==='Person'||t==='https://schema.org/Person')||!samePage(node.url||node['@id']))continue;
      const name=normalize(node.name),label=normalize(title);
      if(!name.includes(' ')||!(label===name||label.startsWith(name+' ')))continue;
      const value=typeof node.image==='string'?node.image:node.image?.contentUrl||node.image?.url;
      const image=validHttps(value);if(image?.hostname!==page.hostname)continue;
      if(/default|placeholder|logo|banner/i.test(image.pathname))continue;
      return {url:image.href,credit:page.href,kind:'institutional-portrait'};
    }
  }
  return null;
}

export function classifyPhotoHttp(status){
  if(status===401||status===403||status===451||(status>=300&&status<400))return 'inaccessible';
  if(status===429)return 'rate-limited';
  if(status>=500)return 'source-error';
  if(status===404||status===410)return 'not-published';
  return 'unavailable';
}
export const transientPhotoStatus=s=>['network-error','timeout','source-error','rate-limited'].includes(s);

