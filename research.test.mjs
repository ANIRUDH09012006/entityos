import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crossrefRows,dblpRows,catalogueRows,groupEvidence} from './research.mjs';

test('only matching authors and their own affiliations contribute evidence',()=>{
  const works=[{DOI:'10.1234/a',title:['Example paper'],published:{'date-parts':[[2024]]},author:[{given:'Ana',family:'Silva',ORCID:'https://orcid.org/0000-0002-1825-0097',affiliation:[{name:'Example College'}]},{given:'Bea',family:'Silva',affiliation:[{name:'Other Research Lab'}]}]}];
  const [a]=crossrefRows(works,{name:'Ana Silva',aff:'Example College'});
  assert.equal(a.fields[0].year,2024);assert.equal(a.fields[1].text,'Example College');
  assert.equal(crossrefRows(works,{name:'Ana Silva',aff:'Other Research Lab'}).length,0);
  assert.equal(a.orcid,'0000-0002-1825-0097');
});

test('same names remain separate without a stable shared identifier',()=>{
  const [a,b]=dblpRows([{info:{author:'Ana Silva 0001',url:'https://dblp.org/pid/a/1'}},{info:{author:'Ana Silva 0002',url:'https://dblp.org/pid/b/2'}}],{name:'Ana Silva',aff:''});
  assert.equal(groupEvidence([a,a,b]).length,2);assert.equal(groupEvidence([a,a,b])[0].records.length,1);
  assert.equal(groupEvidence([a,b].map(x=>({...x,orcid:'0000-0002-1825-0097'}))).length,1);
});

test('catalogue keeps relevant approved domains but never grants automation permission',()=>{
  const rows=catalogueRows({name:'Root',children:[{name:'Publications',children:[{name:'Crossref',url:'https://crossref.org/',api:true}]},{name:'People search',children:[{name:'Excluded GitHub entry',url:'https://github.com/example'}]},{name:'Spoof',url:'https://crossref.org.example.com/'}]});
  assert.deepEqual(rows.map(r=>r.name),['Crossref']);assert.match(rows[0].automation,/Not authorized/);
});

