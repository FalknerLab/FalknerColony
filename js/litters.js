// New litter: record a litter born in a breeder cage.
// ---------- new litter: record a litter born in a breeder cage (goes to the New Litters tab) ----------
async function openLitter(id){
  if(!canWrite)return;
  clearTimeout(timers.get(id));await flush(id);
  const br=rows.get(id);if(!br)return;
  const cid=String(br.cage_id||"").trim();
  const modal=$("splitModal");modal.textContent="";modal.style.display="flex";splitResolve=null;
  modal.onclick=e=>{if(e.target===modal)closeSplit()};
  const box=document.createElement("div");box.className="box";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");modal.appendChild(box);
  const h=document.createElement("h2");h.textContent="New litter";box.appendChild(h);
  const p=document.createElement("p");p.className="mute";box.appendChild(p);
  if(!cid){
    p.textContent="This mating has no cage ID yet. Fill in its Cage ID first so the litter can be linked to it.";
    const r=document.createElement("div");r.className="row";const c=document.createElement("button");c.textContent="Close";c.onclick=closeSplit;r.appendChild(c);box.appendChild(r);return;
  }
  p.textContent="Mating "+cid+". When was the litter born? The wean date will be "+WEAN_DAYS+" days after the date of birth.";
  const iso=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  const dateIn=document.createElement("input");dateIn.type="date";dateIn.value=iso(todayMid());dateIn.max=iso(todayMid());
  box.appendChild(fld("Litter date of birth (DOB)",dateIn));
  const msg=document.createElement("div");msg.className="msg";box.appendChild(msg);
  const row=document.createElement("div");row.className="row";
  const go=document.createElement("button");go.className="primary";go.textContent="Add litter";
  const no=document.createElement("button");no.textContent="Cancel";no.onclick=closeSplit;
  row.appendChild(go);row.appendChild(no);box.appendChild(row);dateIn.focus();
  go.onclick=async()=>{
    msg.textContent="";
    const d=parseDate(dateIn.value);
    if(!d){msg.textContent="Pick the litter's date of birth.";return}
    if(d>todayMid()){msg.textContent="The date of birth can't be in the future.";return}
    go.disabled=true;
    try{
      const snap=await db.collection("litters").where("breeder","==",cid).get();
      let n=0;snap.docs.forEach(x=>{n=Math.max(n,parseInt((x.data()||{}).litter,10)||0)});n+=1;
      const body={breeder:cid,litter:String(n),dob:fmtDate(d),contact:String(br.contact||""),strain:String(br.strain||""),genotype:String(br.genotype||""),createdAt:Date.now()};
      await db.collection("litters").doc(newId()).set(body);
      closeSplit();
      log("Litter "+n+" added for "+cid+": DOB "+body.dob+", wean date "+weanInfo(body.dob).wean+". See the New Litters tab.","ok");
    }catch(e){go.disabled=false;msg.textContent="Could not add the litter ("+(e.code||"error")+")."}
  };
}
