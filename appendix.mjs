// Extract semantic structure from the user's own tagged PDF; no rule content is bundled.
const compact = s => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?%)\]])/g,'$1').replace(/([([])\s+/g,'$1').trim();
const children = node => node?.children || [];
const containers = new Set(['Root','Document','Part','Sect','Div','Art','THead','TBody','TFoot']);
const wrappers = new Set(['P','Span','Quote','Reference','Link','LBody','Lbl','H','H1','H2','H3','H4','H5','H6','Caption','Note']);
function walk(node, callback){if(!node)return;callback(node);for(const child of children(node))walk(child,callback)}
function markedItems(content){
  const map=new Map(),stack=[];
  for(const item of content.items){
    if(item.type==='beginMarkedContent'||item.type==='beginMarkedContentProps'){stack.push(item.id||null);continue}
    if(item.type==='endMarkedContent'){stack.pop();continue}
    if(typeof item.str!=='string'||!item.str.trim())continue;
    const id=[...stack].reverse().find(Boolean);
    if(!id)continue;
    if(!map.has(id))map.set(id,[]);
    map.get(id).push(item);
  }
  return map;
}
function joinSpans(items){
  let s='',last=null;
  for(const item of items){
    const str=item.str;
    if(last){
      const x=item.transform?.[4], y=item.transform?.[5], lx=last.transform?.[4], ly=last.transform?.[5];
      // Preserve PDF.js's explicit spaces and spacing between adjoining text fragments.
      if(last.hasEOL||Math.abs(y-ly)>2||x-lx-last.width>0.4||(!Number.isFinite(x)))s+=' ';
    }
    s+=str;last=item;
  }
  return compact(s);
}
function pageReader(content,tree){
  const map=markedItems(content),used=new Set(),referenced=new Set();
  walk(tree,n=>{if(n.type==='content'&&n.id)referenced.add(n.id)});
  const read = node => {
    const items=[],seen=new Set();
    walk(node,n=>{if(n.type==='content'&&n.id&&!seen.has(n.id)){seen.add(n.id);used.add(n.id);items.push(...(map.get(n.id)||[]))}});
    return joinSpans(items);
  };
  function cellText(node){
    // Paragraphs and list items within a cell remain separate.
    const parts=[];
    function gather(n){
      if(n.role==='L'){for(const li of children(n))gather(li);return}
      if(n.role==='LI'){const t=read(n);if(t)parts.push(t);return}
      if(n.role==='P'||n.role==='LBody'||n.type==='content'){const t=read(n);if(t)parts.push(t);return}
      if(n.role==='Figure')return;
      if(n.role==='Reference'||n.role==='Link'||n.role==='Span'){const t=read(n);if(t)parts.push(t);return}
      for(const c of children(n))gather(c);
    }
    gather(node);
    return parts.join('\n');
  }
  return {map,used,referenced,read,cellText};
}
function tableRows(node){const rows=[];function visit(n){if(n.role==='TR')rows.push(n);else for(const c of children(n))visit(c)}visit(node);return rows}
export function decodeTaggedPage(tree,content,page){
  const reader=pageReader(content,tree),blocks=[];
  let hasFigure=false,unknown=false;
  if(!tree)return {page,blocks:[],figure:false,fallback:true};
  walk(tree,n=>{if(n.role==='Figure'&&children(n).length)hasFigure=true});
  function visit(n){
    if(containers.has(n.role)){for(const c of children(n))visit(c);return}
    if(n.role==='Table'){
      const source=tableRows(n),signature=source.map(r=>children(r).map(c=>c.role).join(',')).join('|');
      const rows=source.map((r,index)=>({index,page,end:page,cells:children(r).map(c=>({text:reader.cellText(c),header:c.role==='TH'}))})).filter(r=>r.cells.some(c=>c.text));
      const columns=Math.max(0,...source.map(r=>children(r).length));
      if(rows.length&&columns>0)blocks.push({kind:'table',signature,columns,rows,page,end:page});
      return;
    }
    if(n.role==='Figure')return;
    if(n.role==='L'){
      const items=children(n).map(li=>reader.read(li)).filter(Boolean);
      if(items.length)blocks.push({kind:'list',items,page,end:page});
      return;
    }
    if(wrappers.has(n.role)||n.type==='content'){
      const t=reader.read(n);if(t)blocks.push({kind:/^H[1-6]?$/.test(n.role)?'heading':'paragraph',text:t,page,end:page});return;
    }
    if(n.type==='object')return;
    const t=reader.read(n);if(t){unknown=true;blocks.push({kind:'paragraph',text:t,page,end:page})}
  }
  visit(tree);
  // An untagged, image-only or poorly tagged page should always be read in the original layout.
  const missing=[...reader.map.keys()].filter(id=>!reader.used.has(id)&&!reader.referenced.has(id));
  const partial=[...reader.map.keys()].filter(id=>!reader.used.has(id)&&reader.referenced.has(id));
  const hasMissing=missing.some(id=>reader.map.get(id).some(x=>x.str.trim()))||(!hasFigure&&partial.length>0);
  return {page,blocks,figure:hasFigure,fallback:unknown||hasMissing||!blocks.length};
}
function mergeRows(a,b){
  for(const row of b.rows){
    const older=a.rows.find(r=>r.index===row.index);
    if(!older){a.rows.push(row);continue}
    if(older.cells.length!==row.cells.length){a.rows.push(row);continue}
    for(let i=0;i<row.cells.length;i++){
      const t=row.cells[i].text;
      if(t&&t!==older.cells[i].text)older.cells[i].text=[older.cells[i].text,t].filter(Boolean).join('\n');
    }
    older.end=Math.max(older.end,row.end);
  }
  a.end=b.end;
}
function isSameTable(prev,current){return prev?.kind==='table'&&current.kind==='table'&&prev.end+1===current.page&&prev.signature===current.signature&&prev.columns===current.columns}
export function combinePages(pages){
  const blocks=[];
  for(const p of pages){
    // Preserve every visual page exactly, and do not imply malformed tables are authoritative.
    for(const b of p.blocks){
      if(b.kind==='heading'&&/^APPENDIX\s+[A-Z]\d+\b/i.test(b.text))continue;
      const previous=blocks.at(-1);
      if(isSameTable(previous,b))mergeRows(previous,b);
      else blocks.push(b.kind==='table'?{...b,rows:b.rows.map(r=>({...r,cells:r.cells.map(c=>({...c}))}))}:b);
    }
    if(p.figure||p.fallback)blocks.push({kind:'original',page:p.page,end:p.page,reason:p.figure?'diagram':'layout'});
  }
  return blocks;
}
export async function extractAppendix(doc,appendix){
  const pages=[];
  for(let i=appendix.page;i<=appendix.end;i++){
    const p=await doc.getPage(i);
    try{
      const [tree,content]=await Promise.all([p.getStructTree(),p.getTextContent({includeMarkedContent:true})]);
      pages.push(decodeTaggedPage(tree,content,i));
    }catch(e){console.warn('Appendix structure unavailable on page '+i,e);pages.push({page:i,blocks:[],figure:false,fallback:true})}
  }
  return {blocks:combinePages(pages),pages};
}
export function glossaryFromStructure(structure){
  const entries=[],intro=[];
  let valid=true,previous=null;
  for(const p of structure.pages){
    if(p.fallback&&!p.figure)valid=false;
    for(const block of p.blocks){
      if(block.kind==='paragraph'&&!entries.length)intro.push(block.text);
      if(block.kind!=='table')continue;
      for(const row of block.rows){
        const cells=row.cells.map(c=>c.text.trim());
        if(cells.length===2&&cells[0]&&cells[1]){
          const same=entries.find(e=>e.term===cells[0]);
          if(same){if(same.definition!==cells[1])same.definition+=' '+cells[1];same.end=Math.max(same.end,row.end);previous=same}
          else{previous={term:cells[0],definition:cells[1],page:row.page,end:row.end};entries.push(previous)}
        }else if(cells.length===1&&cells[0]&&previous&&row.page>previous.page){
          previous.definition+=' '+cells[0];previous.end=Math.max(previous.end,row.end);
        }else if(cells.length===2&&!cells[0]&&cells[1]&&previous&&row.page>previous.page){
          previous.definition+=' '+cells[1];previous.end=Math.max(previous.end,row.end);
        }else valid=false;
      }
    }
  }
  entries.sort((a,b)=>a.term.localeCompare(b.term,'en',{sensitivity:'base'}));
  return {entries,intro,valid:valid&&entries.length>0};
}
