export const months = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i;
export function pageLines(content){
  const rows=[];
  for(const item of content.items){
    if(!item.str || !item.str.trim()) continue;
    const [, , , , x, y]=item.transform;
    let row=rows.find(r=>Math.abs(r.y-y)<2.3);
    if(!row){row={y,parts:[]};rows.push(row)}
    row.parts.push({x,text:item.str});
  }
  return rows.sort((a,b)=>b.y-a.y).map(r=>({x:Math.min(...r.parts.map(p=>p.x)),text:r.parts.sort((a,b)=>a.x-b.x).map(p=>p.text.trim()).join(' ').replace(/\s+/g,' ').trim(),y:r.y}));
}
const chapterRE=/^CHAPTER\s+(\d+)\s*[-–—:]\s*(.*)$/i;
const appendixRE=/^APPENDIX\s+([A-Z]\d+)\s*[-–—:]\s*(.*)$/i;
const ruleRE=/^(\d{1,2}(?:\.\d+){1,5})\.?\s+(.+)$/;
const clean=(s)=>s.replace(/\s+([,.;!?])/g,'$1').trim();
function joinLines(lines){return clean(lines.join(' ').replace(/([a-z])[-\u00ad]\s+([a-z])/g,'$1-$2'))}
export function buildIndex(pages, fileName){
  const cover=pages.slice(0,3).flatMap(p=>p.lines.map(l=>l.text)).join(' ');
  const edition=cover.match(months)?.[0]||'Edition not detected';
  if(!/USPSA\s+Competition\s+Rules/i.test(cover)) throw Error('This does not appear to be a USPSA Competition Rules PDF.');
  const chapters=[],appendices=[],rules=[],pageEntries=[];
  let chapter=null,appendix=null,rule=null,section=null,mode='front';
  const finish=()=>{if(rule){rule.text=joinLines(rule.lines);delete rule.lines;rules.push(rule);rule=null}};
  for(let i=0;i<pages.length;i++){
    const page=i+1;
    const lines=pages[i].lines.filter(l=>!(/^USPSA Competition Rules\b/i.test(l.text)&&months.test(l.text))&&!/^\d+$/.test(l.text));
    const text=joinLines(lines.map(l=>l.text));
    let isToc=lines.some(l=>/Table of Contents/i.test(l.text)) || lines.filter(l=>/\.{5,}/.test(l.text)).length>3;
    for(const l of lines){
      const t=l.text;
      if(isToc) continue;
      const ch=t.match(chapterRE), ap=t.match(appendixRE);
      if(ch && l.x<100){finish();mode='chapters';appendix=null;section=null;chapter={id:ch[1],title:ch[2],page,sections:[]};chapters.push(chapter);continue}
      if(ap && l.x<100){finish();mode='appendices';chapter=null;section=null;appendix={id:ap[1].toUpperCase(),title:ap[2],page,end:page};if(!appendices.some(a=>a.id===appendix.id))appendices.push(appendix);else appendix=appendices.find(a=>a.id===appendix.id);continue}
      if(/^INDEX\s*$/i.test(t)||/^NOTES\s*[-–—]/i.test(t)){finish();mode='back';appendix=null;continue}
      if(mode==='chapters'&&chapter){
        const m=t.match(ruleRE);
        if(m && m[1].split('.')[0]===chapter.id && (()=>{const n=m[1].split('.').length;const x=l.x;return n===2?x<95:n===3?x>=95&&x<125:n===4?x>=145&&x<185:x>=145&&x<240})()){
          finish();
          const id=m[1];
          if(id.split('.').length===2){section={id,title:m[2],page};chapter.sections.push(section)}
          rule={id,chapter:chapter.id,section:section?.id||id.split('.').slice(0,2).join('.'),page,end:page,lines:[m[2]]};
        }else if(rule){rule.lines.push(t);rule.end=page}
      }
      if(appendix)appendix.end=page;
    }
    if(!isToc)pageEntries.push({id:'p'+page,page,text,kind:mode,appendix:appendix?.id||null,title:appendix?.title||chapter?.title||'Original rulebook'});
  }
  finish();
  const seen=new Set(), dup=[];
  for(const r of rules){if(seen.has(r.id))dup.push(r.id);seen.add(r.id)}
  const warnings=[];
  if(chapters.length!==12)warnings.push('Detected '+chapters.length+' of the expected 12 chapters.');
  if(rules.length<250)warnings.push('Only '+rules.length+' numbered entries were detected.');
  if(dup.length)warnings.push('Duplicate rule numbers: '+dup.join(', '));
  if(edition==='Edition not detected')warnings.push('The edition date could not be read.');
  if(!appendices.find(a=>a.id==='A3'))warnings.push('Glossary appendix A3 was not detected.');
  if(appendices.length<15)warnings.push('Only '+appendices.length+' appendices detected.');
  if(chapters.length<8||rules.length<150||appendices.length<5)throw Error('The PDF could not be indexed reliably. The current rulebook has not been changed.');
  return {edition,fileName,pages:pages.length,chapters,appendices,rules,pageEntries,warnings,importedAt:new Date().toISOString()};
}
export function searchBook(book, query){
  const q=query.trim().toLowerCase();if(!q)return [];
  const phrases=[...q.matchAll(/"([^"]+)"|(\S+)/g)].map(m=>m[1]||m[2]);
  const scan=(text)=>phrases.every(p=>text.includes(p));
  const rr=book.rules.map(r=>{
    const title=book.chapters.find(c=>c.id===r.chapter)?.title||'';
    const corpus=(r.id+' '+r.text+' '+title).toLowerCase();
    if(!scan(corpus)&&!r.id.startsWith(q))return null;
    return {...r,type:'rule',title,score:r.id===q?1000:r.id.startsWith(q)?200:r.text.toLowerCase().includes(q)?100:40};
  }).filter(Boolean);
  const matchedPages=new Set(rr.flatMap(r=>Array.from({length:r.end-r.page+1},(_,i)=>r.page+i)));
  const pp=book.pageEntries.filter(p=>!matchedPages.has(p.page)).filter(p=>scan((p.title+' '+p.text+' '+(p.appendix||'')).toLowerCase())).map(p=>({...p,type:'page',score:20}));
  return [...rr,...pp].sort((a,b)=>b.score-a.score||a.page-b.page);
}
