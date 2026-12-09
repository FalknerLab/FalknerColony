// Update genotype: read a photo of a genotype chart and update genotype info in existing cages (Cages tab).
const GT_PROMPT=`The attached photo shows a chart of mouse genotyping results. Return ONLY a JSON array with one object per row or result in the chart, with string fields: cage_id (format like C00010456, "" if not shown), animal (the individual animal's ID such as L, R, B, L2, R2, or an ear-tag/mark, "" if the row is for the whole cage), genotype (the genotype result as written, e.g. "+/-", "-/-", "Cre/+"). Use "" for anything you cannot read clearly. Do not guess. No prose, no markdown fences.`;
const gtSplit=s=>String(s||"").split(";").map(x=>x.trim()).filter(Boolean);
const gtLabel=e=>e.split(/\s+/)[0].replace(/:$/,"").toUpperCase();
// Work out the field changes for one cage from the chart rows that name it.
function gtChanges(r,list){
  const ch={};
  const cage=list.filter(x=>!x.animal&&x.genotype).map(x=>x.genotype);
  if(cage.length&&cage[cage.length-1]!==String(r.genotype||""))ch.genotype=cage[cage.length-1];
  const per=list.filter(x=>x.animal&&x.genotype);
  if(per.length){
    const ents=gtSplit(r.animals);
    for(const x of per){
      const ent=x.animal+" "+x.genotype,i=ents.findIndex(e=>gtLabel(e)===x.animal.toUpperCase());
      if(i>=0)ents[i]=ent;else ents.push(ent);
    }
    const v=ents.join("; ");if(v!==String(r.animals||""))ch.animals=v;
  }
  return ch;
}
function showGenotypeConfirm(changes,unmatched,nochange){
  const c=$("confirm");c.textContent="";c.classList.add("gt");
  const h=document.createElement("div");h.style.fontWeight="bold";
  h.textContent=changes.length?"Update genotype in "+changes.length+" cage"+(changes.length==1?"":"s")+" for everyone?":"No genotype changes to make.";c.appendChild(h);
  if(changes.length){const ul=document.createElement("ul");
    for(const {cid,old,ch} of changes){const li=document.createElement("li");
      li.textContent=cid+": "+Object.keys(ch).map(k=>(k==="genotype"?"Genotype":"Individual animals")+" "+(old[k]?old[k]:"(blank)")+" → "+ch[k]).join("; ");ul.appendChild(li)}
    c.appendChild(ul)}
  const note=(t)=>{const p=document.createElement("div");p.className="mute";p.style.margin="6px 0 10px";p.textContent=t;c.appendChild(p)};
  if(nochange.length)note("Already up to date: "+nochange.join(", "));
  if(unmatched.length)note("Not in the table, skipped: "+unmatched.join(", "));
  const row=document.createElement("div");row.className="row";
  if(changes.length){const ok=document.createElement("button");ok.className="primary";ok.textContent="Update "+changes.length;
    ok.onclick=async()=>{ok.disabled=true;let n=0;
      for(const {id,ch} of changes){try{await db.doc("cages/"+id).update(ch);n++}catch(e){log("Could not update a cage ("+(e.code||"error")+").","err")}}
      hideConfirm();log("Updated genotype in "+n+" cage"+(n==1?"":"s")+".","ok")};row.appendChild(ok)}
  const no=document.createElement("button");no.textContent=changes.length?"Cancel":"Close";no.onclick=hideConfirm;row.appendChild(no);
  c.appendChild(row);c.style.display="block";
}
async function handleGenotype(files){
  if(COLL!=="cages"){log("Update genotype works on the Cages tab.","err");return}
  const sample=await getSample();
  if(!sample){log("Reading photos needs Claude, which is unavailable in this view.","err");return}
  let lim={};try{lim=await sample.limits()}catch(e){}
  if(lim&&lim.images===false){log("Image reading is not enabled for this page.","err");return}
  const byCage=new Map();let noId=0;
  for(const f of files){
    if(!f.type.startsWith("image/")){log(f.name+": not an image, skipped.","err");continue}
    const line=log("Reading "+f.name+"…");
    try{
      const blob=await shrink(f);
      const res=await sample(GT_PROMPT,{images:[blob],cache:false});
      let t=(res.text||"").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
      const a=t.indexOf("["),b=t.lastIndexOf("]");if(a<0||b<0)throw new Error("no results returned");
      const arr=JSON.parse(t.slice(a,b+1));let n=0;
      for(const o of arr){
        const cid=String(o.cage_id||"").trim(),gt=String(o.genotype||"").trim();
        if(!gt)continue;if(!cid){noId++;continue}
        const k=cid.toUpperCase();if(!byCage.has(k))byCage.set(k,{cid,list:[]});
        byCage.get(k).list.push({animal:String(o.animal||"").trim(),genotype:gt});n++;
      }
      line.className="ok";line.textContent=f.name+": read "+n+" genotype result"+(n==1?"":"s")+".";
    }catch(e){line.className="err";line.textContent=f.name+": could not read ("+(e.message||e.code||"error")+").";}
  }
  const changes=[],unmatched=[],nochange=[];
  for(const [k,{cid,list}] of byCage){
    const m=[...rows.entries()].find(([,r])=>String(r.cage_id||"").toUpperCase()===k);
    if(!m){unmatched.push(cid);continue}
    const ch=gtChanges(m[1],list);
    if(Object.keys(ch).length){const old={};Object.keys(ch).forEach(x=>old[x]=m[1][x]||"");changes.push({id:m[0],cid:m[1].cage_id,old,ch})}else nochange.push(m[1].cage_id);
  }
  if(noId)unmatched.push(noId+" result"+(noId==1?"":"s")+" with no cage ID");
  if(changes.length||unmatched.length||nochange.length)showGenotypeConfirm(changes,unmatched,nochange);
  else log("No genotype results found in the photo.","err");
}
