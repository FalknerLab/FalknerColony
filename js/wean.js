// Wean a litter: upload photos of the new cage cards, add those cages to Colony cages, and mark the litter weaned.
async function openWean(id){
  if(!canWrite)return;
  clearTimeout(timers.get(id));await flush(id);
  const lt=rows.get(id);if(!lt||lt.weaned_on)return;
  const modal=$("splitModal");modal.textContent="";modal.style.display="flex";splitResolve=null;
  modal.onclick=e=>{if(e.target===modal)closeSplit()};
  const box=document.createElement("div");box.className="box";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");modal.appendChild(box);
  const h=document.createElement("h2");h.textContent="Wean litter "+(lt.litter||"")+" of "+(lt.breeder||"mating");box.appendChild(h);
  const p=document.createElement("p");p.className="mute";
  p.textContent="Born "+(lt.dob||"?")+". Upload a photo of the new cage cards. Choose the date it was weaned. Claude reads the cards and the cages are added to Cages with this litter's DOB and that wean date.";box.appendChild(p);
  const dt=document.createElement("input");dt.type="date";dt.required=true;
  const t0=todayMid();dt.value=t0.getFullYear()+"-"+String(t0.getMonth()+1).padStart(2,"0")+"-"+String(t0.getDate()).padStart(2,"0");
  box.appendChild(fld("Date weaned",dt));                       // today by default; change it if the litter was weaned on another day
  const weanedDate=()=>{const m=String(dt.value||"").match(/^(\d{4})-(\d\d)-(\d\d)$/);return m?fmtDate(new Date(+m[1],+m[2]-1,+m[3])):""};
  const drop=document.createElement("div");drop.className="wdrop";drop.tabIndex=0;
  drop.innerHTML="<b>Drop photos of the new cage cards</b> or click to choose";
  const fi=document.createElement("input");fi.type="file";fi.accept="image/*";fi.multiple=true;fi.hidden=true;drop.appendChild(fi);box.appendChild(drop);
  const list=document.createElement("div");list.className="wlist";box.appendChild(list);
  const msg=document.createElement("div");msg.className="msg";box.appendChild(msg);
  const row=document.createElement("div");row.className="row";
  const add=document.createElement("button");add.className="primary";add.textContent="Add cages";add.disabled=true;
  const no=document.createElement("button");no.textContent="Cancel";no.onclick=closeSplit;
  row.appendChild(add);row.appendChild(no);box.appendChild(row);
  const skip=document.createElement("button");skip.className="linkbtn";skip.textContent="Mark weaned without adding cages";box.appendChild(skip);

  let existing=new Set();
  try{(await db.collection("cages").get()).docs.forEach(d=>existing.add(String((d.data()||{}).cage_id||"").trim().toUpperCase()))}
  catch(e){msg.textContent="Could not read the colony cages ("+(e.code||"error")+")."}
  const found=[];                        // {card, file, ok, note}
  const seen=new Set();
  function redraw(){
    list.textContent="";
    found.forEach(f=>{
      const d=document.createElement("div");if(!f.ok)d.className="skip";
      const c=f.card;d.textContent=(f.ok?"✓ ":"– ")+(c.cage_id||"(no cage ID)")+(c.sex_num?"  "+c.sex_num:"")+(c.genotype?"  "+c.genotype:"")+(f.note?"  ("+f.note+")":"");
      list.appendChild(d)});
    const n=found.filter(f=>f.ok).length;
    add.disabled=n===0;add.textContent=n?"Add "+n+" cage"+(n==1?"":"s")+" to Colony cages":"Add cages";
  }
  async function read(files){
    msg.textContent="";
    const sample=await getSample();
    if(!sample){msg.textContent="Reading photos needs Claude, which is unavailable in this view.";return}
    for(const f of files){
      if(!f.type.startsWith("image/"))continue;
      const tag=document.createElement("div");tag.className="skip";tag.textContent="Reading "+f.name+"…";list.appendChild(tag);
      try{
        const blob=await shrink(f);
        const res=await sample(PROMPT,{images:[blob],cache:false});
        let t=(res.text||"").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
        const a=t.indexOf("["),b=t.lastIndexOf("]");if(a<0||b<0)throw new Error("no data returned");
        JSON.parse(t.slice(a,b+1)).forEach(o=>{
          const cid=String(o.cage_id||"").trim(),u=cid.toUpperCase();let ok=true,note="";
          if(!cid){ok=false;note="no cage ID read"}
          else if(existing.has(u)){ok=false;note="already in Colony cages, skipped"}
          else if(seen.has(u)){ok=false;note="repeated, skipped"}
          if(ok)seen.add(u);
          found.push({card:o,file:f.name,ok,note});
        });
      }catch(e){msg.textContent=f.name+": could not read ("+(e.message||e.code||"error")+")."}
    }
    redraw();
  }
  drop.onclick=()=>fi.click();
  drop.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();fi.click()}};
  fi.onchange=()=>{const f=[...fi.files];fi.value="";if(f.length)read(f)};
  ["dragenter","dragover"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add("over")}));
  ["dragleave","drop"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove("over")}));
  drop.addEventListener("drop",e=>{const f=[...e.dataTransfer.files];if(f.length)read(f)});

  const label=(lt.breeder||"breeder")+" litter "+(lt.litter||"");
  const markWeaned=async ids=>{await db.doc("litters/"+id).update({weaned_on:weanedDate(),weaned_cages:ids.join(", ")})};
  add.onclick=async()=>{
    const todo=found.filter(f=>f.ok);if(!todo.length)return;
    if(!weanedDate()){msg.textContent="Choose the date the litter was weaned.";dt.focus();return}
    add.disabled=true;msg.textContent="";
    const loc=await askLocation("The "+todo.length+" new cage"+(todo.length==1?"":"s")+" from this litter.");   // optional; replaces this window
    try{
      const ids=[];let i=0;
      for(const f of todo){
        const c=f.card,body={};
        BASE_COLS.forEach(([k])=>{if(k!=="age")body[k]=String(c[k]??"")});
        body.cage_id=String(c.cage_id).trim();
        body.dob=body.dob||String(lt.dob||"");                              // blanks come from the litter
        body.wean=weanedDate();                                             // the date chosen in this window
        for(const k of ["contact","strain","genotype"])if(!body[k])body[k]=String(lt[k]||"");
        for(const k of ["room","rack","column"])if(loc[k])body[k]=loc[k];
        body.source="Weaned from "+label+" ("+f.file+")";
        body.createdAt=Date.now()+(i++);
        await db.doc("cages/"+(safeId(body.cage_id)||newId())).set(body);   // cages first, then mark the litter
        ids.push(body.cage_id);
      }
      await markWeaned(ids);
      closeSplit();log(label+" weaned: "+ids.length+" cage"+(ids.length==1?"":"s")+" added to Colony cages ("+ids.join(", ")+").","ok");
    }catch(e){log("Could not finish weaning "+label+" ("+(e.code||"error")+"). Check Colony cages before trying again.","err")}
  };
  skip.onclick=async()=>{
    if(!weanedDate()){msg.textContent="Choose the date the litter was weaned.";dt.focus();return}
    skip.disabled=true;
    try{await markWeaned([]);closeSplit();log(label+" marked weaned. No cages were added.","ok")}
    catch(e){skip.disabled=false;msg.textContent="Could not update the litter ("+(e.code||"error")+")."}
  };
}
