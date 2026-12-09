// New mating: split a male out of the MOC cage and a female out of the FOC cage.
// If a parent cage isn't in the colony table, the breeder cage is still created and the lineage is still recorded.
// ---------- new mating: split one male out of the MOC cage and one female out of the FOC cage ----------
const BREEDER_PROMPT=`The attached photo shows mouse BREEDER cage paperwork, often a BLUE breeding card and a white printed cage card for the same cage lying side by side (sometimes only one of them). Treat a blue card and the white card that has the same cage number as ONE cage. If several different breeder cages are visible, return one object per cage. Return ONLY a JSON array of objects with string fields:
cage_id (this breeder cage's ID: "Cage #" on the blue card or "Cage id" on the white card, e.g. 0000206182 or 206182),
male_genotype and female_genotype (on the blue card there is one line starting "F:" and one starting "M:", each with a "Strain:" label followed by handwriting. Copy ALL the handwriting after "Strain:" on the M line into male_genotype, including any wrapped second line such as -/-, and the F line into female_genotype. If the blue card is absent, use the white card's handwritten Genotype lines marked M: and F:),
male_dob and female_dob (the DOB written on the blue card's "M:" line and "F:" line, as written, "" if absent), start (the date written after "Start:" on the blue card, as written; "" if nothing is written after "Start:" or it is not legible),
moc (the cage ID written after "MOC:", the male's original cage), foc (the cage ID written after "FOC:", the female's original cage), moc_animal (the specific male's animal ID such as L, R, B, L2 or R2, only if the card says which one, else ""), foc_animal (same for the female),
contact (the handwritten name after "Contact:" on the white card; else the investigator on the blue card), strain, dob (as written), wean (the Wean date as written), location, protocol, genotype, tbg ("Checked" or "Unchecked").
Use "" for anything not legible or not present. Do not guess hidden text. No prose, no markdown fences.`;
// Cage IDs are stored as C + 8 digits. Cards also show them as 206182 or 0000206182, so those are converted.
function normCageId(s){const t=String(s||"").trim();const m=t.match(/^C?0*(\d{1,8})$/i);return m?"C"+m[1].padStart(8,"0"):t}
let splitResolve=null;
function findCage(list,cid){const u=String(cid||"").trim().toUpperCase();return u?list.find(d=>String(d.data.cage_id||"").trim().toUpperCase()===u):null}
function breederDialog(o,srcName){
  o={...o,cage_id:normCageId(o.cage_id),moc:normCageId(o.moc),foc:normCageId(o.foc)};
  return new Promise(async resolve=>{
    const finish=(cls,text)=>{splitResolve=null;closeSplit();resolve({cls,text})};
    let colony;
    try{colony=(await db.collection("cages").get()).docs.map(d=>({id:d.id,data:d.data()||{}}))}
    catch(e){resolve({cls:"err",text:"Could not read the colony cages ("+(e.code||"error")+")."});return}
    const moc=findCage(colony,o.moc),foc=findCage(colony,o.foc);   // null when that parent isn't in the colony table
    const label=o.cage_id||"new mating";
    if(moc&&foc&&moc.id===foc.id){resolve({cls:"err",text:label+": MOC and FOC are the same cage ("+o.moc+")."});return}
    const modal=$("splitModal");modal.textContent="";modal.style.display="flex";
    splitResolve=()=>resolve({cls:"mute",text:label+": cancelled, nothing changed."});
    modal.onclick=e=>{if(e.target===modal)closeSplit()};
    const box=document.createElement("div");box.className="box";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");modal.appendChild(box);
    const h=document.createElement("h2");h.textContent="New mating";box.appendChild(h);
    const p=document.createElement("p");p.className="mute";p.textContent="One male moves out of the MOC cage and one female out of the FOC cage into the new mating. A parent cage that isn't in the colony table is recorded for lineage and no animal is taken from it.";box.appendChild(p);
    const idIn=document.createElement("input");idIn.type="text";idIn.value=o.cage_id||"";idIn.placeholder="e.g. C00010500";box.appendChild(fld("New mating ID",idIn));
    const sides=[];
    [["Male","MOC",moc,o.moc,o.moc_animal],["Female","FOC",foc,o.foc,o.foc_animal]].forEach(([who,tag,src,givenId,want])=>{
      const sec=document.createElement("div");sec.className="fld";
      const t=document.createElement("div");t.style.color="var(--ink)";t.style.fontWeight="bold";sec.appendChild(t);
      if(!src){
        t.textContent=who+" from "+tag+" "+(givenId?givenId:"(not on the card)");
        const n=document.createElement("div");n.style.cssText="font-size:12px;color:var(--ink)";
        n.textContent=givenId?"Not in the colony table. No animal is taken. "+givenId+" is still recorded as the "+tag+" for lineage.":"The card doesn't list a "+tag+" cage ID, so none is recorded.";
        sec.appendChild(n);box.appendChild(sec);sides.push({src:null,entries:[],sm:null,radios:[],tag,who,givenId});return;
      }
      const entries=parseAnimals(src.data.animals);
      const sm=String(src.data.sex_num||"").match(SEX_RE);
      t.textContent=who+" from "+tag+" "+src.data.cage_id+(src.data.sex_num?" ("+src.data.sex_num+")":"");
      const radios=[];
      if(entries.length){
        const wantU=String(want||"").trim().toUpperCase();
        entries.forEach(txt=>{
          const lab=document.createElement("label");lab.style.cssText="display:flex;gap:6px;align-items:center;font-size:13px;color:var(--ink)";
          const r=document.createElement("input");r.type="radio";r.name="pick_"+tag;
          if(wantU&&txt.split(/\s+/)[0].toUpperCase()===wantU)r.checked=true;
          radios.push(r);lab.appendChild(r);lab.appendChild(document.createTextNode(txt));sec.appendChild(lab)});
        if(entries.length===1){radios[0].checked=true}
      }else{
        const n=document.createElement("div");n.style.fontSize="13px";n.textContent="No animal list on this cage. One animal will be taken from its count.";sec.appendChild(n);
      }
      if((entries.length||(sm?+sm[1]:0))<=1){
        const w=document.createElement("div");w.style.cssText="font-size:12px;color:var(--err)";w.textContent="Only animal in this cage. The cage will be left empty.";sec.appendChild(w)}
      box.appendChild(sec);sides.push({src,entries,sm,radios,tag,who,givenId});
    });
    const three=document.createElement("div");three.className="three";const sels={};
    [["room","Room Location"],["rack","Rack Number"],["column","Column"]].forEach(([k,l])=>{
      const s=document.createElement("select");s.dataset.k=k;fillOptions(s,String(o[k]||""));sels[k]=s;three.appendChild(fld(l,s))});
    box.appendChild(three);
    const msg=document.createElement("div");msg.className="msg";box.appendChild(msg);
    const row=document.createElement("div");row.className="row";
    const go=document.createElement("button");go.className="primary";go.textContent="Create mating";
    const no=document.createElement("button");no.textContent="Cancel";no.onclick=closeSplit;
    row.appendChild(go);row.appendChild(no);box.appendChild(row);idIn.focus();
    go.onclick=async()=>{
      msg.textContent="";
      const cid=idIn.value.trim();
      if(!cid){msg.textContent="Enter an ID for the new mating.";return}
      const docId=safeId(cid)||newId();
      if(rows.has(docId)||[...rows.values()].some(r=>String(r.cage_id||"").toUpperCase()===cid.toUpperCase())){msg.textContent="A mating with that ID already exists.";return}
      const picks=[];
      for(const s of sides){
        if(!s.src){picks.push({s,entry:"",rest:null});continue}                 // parent not in colony: nothing to split
        if(s.entries.length){
          const i=s.radios.findIndex(r=>r.checked);
          if(i<0){msg.textContent="Choose which "+s.who.toLowerCase()+" moves from "+s.tag+" "+s.src.data.cage_id+".";return}
          picks.push({s,entry:s.entries[i],rest:s.entries.filter((_,j)=>j!==i)});
        }else picks.push({s,entry:"",rest:null});
      }
      const upd=pk=>{const u={};
        if(pk.rest)u.animals=pk.rest.join("; ");
        if(pk.s.sm)u.sex_num=Math.max(0,+pk.s.sm[1]-1)+pk.s.sm[2];
        return u};
      const parentId=(s)=>s.src?String(s.src.data.cage_id||s.givenId||""):String(s.givenId||"");
      const body={};BASE_COLS.forEach(([k])=>{if(k!=="age")body[k]=String(o[k]??"")});
      body.cage_id=cid;body.moc=parentId(sides[0]);body.foc=parentId(sides[1]);
      const fb=(moc||foc)?(moc||foc).data:{};                                    // fill blanks from whichever parent exists
      for(const k of ["strain","contact","protocol"])if(!body[k])body[k]=String(fb[k]||"");
      body.room=sels.room.value;body.rack=sels.rack.value;body.column=sels.column.value;
      body.sex_num="1M 1F";                                                      // a breeding pair, whether or not the parent records exist
      body.animals=[picks[0].entry?"M: "+picks[0].entry:"",picks[1].entry?"F: "+picks[1].entry:""].filter(Boolean).join("; ");
      // Lineage note: where each parent came from and whether an animal was actually split out of a colony cage.
      body.lineage=picks.map(({s,entry},i)=>{
        const sx=i===0?"M":"F",id=parentId(s);
        if(!id)return sx+": "+s.tag+" not on the card";
        if(!s.src)return sx+" from "+s.tag+" "+id+" (not in colony table, no animal split)";
        return sx+" from "+s.tag+" "+id+(entry?" ("+entry.split(/\s+/)[0]+")":"");
      }).join("; ");
      body.start=String(o.start??"").trim();                  // blank if the card has no date after "Start:"
      const gOf=pk=>pk.s.src?String(pk.s.src.data.genotype||"").trim()+(pk.entry?" ("+pk.entry.split(/\s+/)[0]+")":""):"";
      body.male_dob=String(o.male_dob??"").trim();body.female_dob=String(o.female_dob??"").trim();
      body.male_genotype=String(o.male_genotype??"").trim()||gOf(picks[0]);body.female_genotype=String(o.female_genotype??"").trim()||gOf(picks[1]);   // card first, then the parent cage
      body.source=srcName;body.createdAt=Date.now();
      go.disabled=true;
      try{
        const mat={...body};delete mat.room;delete mat.rack;delete mat.column;
        await db.doc("breeders/"+docId).set(mat);
        await mirrorToColony(body);                    // create first so no animal is ever lost
        for(const pk of picks){if(pk.s.src)await db.doc("cages/"+pk.s.src.id).update(upd(pk))}
        const missing=picks.filter(pk=>!pk.s.src&&parentId(pk.s)).map(pk=>pk.s.tag+" "+parentId(pk.s));
        finish("ok",cid+": created. "+body.lineage+"."+(missing.length?" "+missing.join(" and ")+" not found in Colony cages, so nothing was split from "+(missing.length>1?"them":"it")+".":""));
      }catch(e){go.disabled=false;msg.textContent="Could not finish ("+(e.code||"error")+"). Check the breeder table and the original cages before trying again."}
    };
  });
}
