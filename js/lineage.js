// Lineage tab: type a cage ID, see its ancestors (up) and progeny (down).
// Built live from the three tables; nothing is stored. Links followed:
//   mating  <- MOC (male) and FOC (female) cages          (matings: moc, foc)
//   mating  -> litters born in it                          (litters: breeder)
//   litter  -> cages it was weaned into                    (litters: weaned_cages)
//   cage    -> cages split out of it                       (cages: source "Split from X")
const LN_MAX=12;
let LQ="";
const lnKey=s=>String(s||"").trim().toUpperCase();
function lineageGraph(){
  const up=new Map(),down=new Map(),info=new Map();
  const edge=(from,to,rel)=>{
    if(!from||!to||from===to)return;
    if(!up.has(to))up.set(to,[]);if(!down.has(from))down.set(from,[]);
    if(!up.get(to).some(e=>e.id===from&&e.rel===rel))up.get(to).push({id:from,rel});
    if(!down.get(from).some(e=>e.id===to&&e.rel===rel))down.get(from).push({id:to,rel});
  };
  const setInfo=(id,type,r,disp)=>{if(!id)return;const cur=info.get(id);if(cur&&cur.type==="Mating"&&type!=="Mating")return;info.set(id,{type,r,disp:disp||id})};
  for(const r of OV.cages.values()){const id=lnKey(r.cage_id);if(!id)continue;setInfo(id,r.mating?"Mating":"Cage",r,String(r.cage_id).trim());
    const m=String(r.source||"").match(/^Split from\s+(\S+)/i);if(m)edge(lnKey(m[1]),id,"Split from "+m[1])}
  for(const r of OV.breeders.values()){const id=lnKey(r.cage_id);if(!id)continue;setInfo(id,"Mating",r,String(r.cage_id).trim());
    edge(lnKey(r.moc),id,"Male (MOC)");edge(lnKey(r.foc),id,"Female (FOC)")}
  for(const [docId,l] of OV.litters){const lid="LITTER:"+docId,b=lnKey(l.breeder);
    info.set(lid,{type:"Litter",r:l,disp:(l.breeder||"?")+" litter "+(l.litter||"")});
    edge(b,lid,"Born in mating");
    String(l.weaned_cages||"").split(/[,;]/).map(lnKey).filter(Boolean).forEach(c=>edge(lid,c,"Weaned from litter"))}
  return{up,down,info};
}
function lnNodeEl(g,id,rel){
  const n=g.info.get(id),d=document.createElement("div");d.className="ln-node";
  const t=document.createElement("b");t.textContent=n?n.disp:id;d.appendChild(t);
  const tag=document.createElement("span");tag.className="ln-tag t-"+(n?n.type.toLowerCase():"missing");tag.textContent=n?n.type:"Not in tables";d.appendChild(tag);
  if(rel){const s=document.createElement("span");s.className="ln-rel";s.textContent=rel;d.appendChild(s)}
  if(n){const r=n.r,bits=[];
    if(n.type==="Litter"){if(r.dob)bits.push("DOB "+r.dob);bits.push(r.weaned_on?"Weaned "+r.weaned_on:weanInfo(r.dob).status)}
    else{if(r.contact)bits.push(r.contact);if(r.sex_num)bits.push(r.sex_num);if(r.strain)bits.push(r.strain);
      const gt=r.genotype||[r.male_genotype&&"M: "+r.male_genotype,r.female_genotype&&"F: "+r.female_genotype].filter(Boolean).join("; ");if(gt)bits.push(gt);if(r.dob)bits.push("DOB "+r.dob)}
    const x=bits.filter(Boolean).join(" · ");if(x){const m=document.createElement("div");m.className="ln-meta";m.textContent=x;d.appendChild(m)}}
  return d;
}
function lnTree(g,map,id,seen,depth){
  const kids=map.get(id)||[];if(!kids.length)return null;
  const ul=document.createElement("ul");
  for(const k of kids){
    const li=document.createElement("li");li.appendChild(lnNodeEl(g,k.id,k.rel));
    if(seen.has(k.id)){const c=document.createElement("div");c.className="ln-meta";c.textContent="(already shown above)";li.appendChild(c)}
    else if(depth>=LN_MAX){const c=document.createElement("div");c.className="ln-meta";c.textContent="(more generations not shown)";li.appendChild(c)}
    else{seen.add(k.id);const sub=lnTree(g,map,k.id,seen,depth+1);if(sub)li.appendChild(sub)}
    ul.appendChild(li);
  }
  return ul;
}
function buildLineage(){
  const box=$("lineage");box.textContent="";
  const form=document.createElement("div");form.className="ln-form";
  const lab=document.createElement("label");lab.textContent="Cage ID";lab.htmlFor="lnIn";
  const inp=document.createElement("input");inp.id="lnIn";inp.type="search";inp.placeholder="e.g. C00010500";inp.setAttribute("list","lnList");inp.autocomplete="off";
  const dl=document.createElement("datalist");dl.id="lnList";
  const go=document.createElement("button");go.className="primary";go.textContent="Search";
  form.append(lab,inp,dl,go);box.appendChild(form);
  const out=document.createElement("div");out.id="lnOut";box.appendChild(out);
  const run=()=>{LQ=inp.value;renderLineage()};
  go.onclick=run;inp.addEventListener("keydown",e=>{if(e.key==="Enter")run()});inp.addEventListener("change",run);
}
function renderLineage(){
  if(!$("lnIn"))buildLineage();
  const g=lineageGraph(),out=$("lnOut"),dl=$("lnList");
  const ids=[...g.info.entries()].filter(([k])=>!k.startsWith("LITTER:")).map(([,v])=>v.disp).sort();
  dl.textContent="";ids.forEach(v=>{const o=document.createElement("option");o.value=v;dl.appendChild(o)});
  out.textContent="";
  const q=lnKey(LQ);
  if(!q){const p=document.createElement("div");p.className="mute";p.textContent="Type a cage ID to see where it came from and everything descended from it. Matings, litters, weaned cages and split cages are all followed.";out.appendChild(p);return}
  if(!g.info.has(q)&&!g.up.has(q)&&!g.down.has(q)){const p=document.createElement("div");p.className="mute";p.textContent="No cage with the ID "+LQ.trim()+" in Cages, Matings or Litters.";out.appendChild(p);return}
  const head=document.createElement("div");head.className="ln-focus";head.appendChild(lnNodeEl(g,q,""));out.appendChild(head);
  const sec=(title,map,empty)=>{
    const h=document.createElement("h3");h.textContent=title;out.appendChild(h);
    const t=lnTree(g,map,q,new Set([q]),1);
    if(t){t.className="ln-root";out.appendChild(t)}else{const p=document.createElement("div");p.className="mute";p.textContent=empty;out.appendChild(p)}
  };
  sec("Ancestors",g.up,"No ancestors recorded. This cage wasn't made from a mating, split or weaned litter that is in the tables.");
  sec("Progeny",g.down,"No progeny recorded yet.");
}
