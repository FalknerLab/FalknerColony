// Split a cage: move some animals into a new cage.
// ---------- split a cage: move some animals into a new cage ----------
const SEX_RE=/^\s*(\d+)\s*([A-Za-z]*)\s*$/;   // "4F" -> count 4, sex "F"
function parseAnimals(s){return String(s||"").split(";").map(x=>x.trim()).filter(Boolean)}
function closeSplit(){
  const m=$("splitModal");m.style.display="none";m.textContent="";
  if(typeof splitResolve==="function"){const r=splitResolve;splitResolve=null;r()}   // a breeder dialog waiting on this closes as "cancelled"
}
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("splitModal").style.display!=="none")closeSplit()});
function fld(label,el){const w=document.createElement("label");w.className="fld";w.appendChild(document.createTextNode(label));w.appendChild(el);return w}
async function openSplit(id){
  if(!canWrite)return;
  clearTimeout(timers.get(id));await flush(id);          // save any edit in progress first
  const src=rows.get(id);if(!src)return;
  const entries=parseAnimals(src.animals);
  const sm=String(src.sex_num||"").match(SEX_RE);
  const modal=$("splitModal");modal.textContent="";modal.style.display="flex";
  modal.onclick=e=>{if(e.target===modal)closeSplit()};
  const box=document.createElement("div");box.className="box";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");modal.appendChild(box);
  const h=document.createElement("h2");h.textContent="Split cage "+(src.cage_id||"(no ID)");box.appendChild(h);
  const closeRow=()=>{const r=document.createElement("div");r.className="row";const c=document.createElement("button");c.textContent="Close";c.onclick=closeSplit;r.appendChild(c);box.appendChild(r)};
  const checks=[];let numIn=null;
  if(entries.length>=2){
    const p=document.createElement("p");p.className="mute";p.textContent="Tick the animals that move to a new cage. The rest stay in this one.";box.appendChild(p);
    const list=document.createElement("div");list.className="animals";
    entries.forEach(t=>{const lab=document.createElement("label");const cb=document.createElement("input");cb.type="checkbox";checks.push(cb);lab.appendChild(cb);lab.appendChild(document.createTextNode(" "+t));list.appendChild(lab)});
    box.appendChild(list);
  }else if(!entries.length&&sm&&+sm[1]>=2){
    const p=document.createElement("p");p.className="mute";p.textContent="This cage has no animal list, so choose how many move. The rest stay in this one.";box.appendChild(p);
    numIn=document.createElement("input");numIn.type="number";numIn.min="1";numIn.max=String(+sm[1]-1);numIn.value="1";
    box.appendChild(fld("Animals to move",numIn));
  }else{
    const p=document.createElement("p");p.className="mute";p.textContent="This cage needs at least two animals to split. Fill in Individual animal results (for example L +/-; R -/-) or Sex & # (for example 4F) first.";box.appendChild(p);
    closeRow();return;
  }
  const idIn=document.createElement("input");idIn.type="text";idIn.placeholder="e.g. C00010500";box.appendChild(fld("New cage ID",idIn));
  const three=document.createElement("div");three.className="three";
  const sels={};
  [["room","Room Location"],["rack","Rack Number"],["column","Column"]].forEach(([k,l])=>{
    const s=document.createElement("select");s.dataset.k=k;fillOptions(s,String(src[k]||""));sels[k]=s;three.appendChild(fld(l,s))});
  box.appendChild(three);
  const note=document.createElement("p");note.className="mute";note.style.marginTop="8px";
  note.textContent="Everything else (contact, strain, DOB, wean date, genotype, protocol) is copied to the new cage.";box.appendChild(note);
  const msg=document.createElement("div");msg.className="msg";box.appendChild(msg);
  const row=document.createElement("div");row.className="row";
  const go=document.createElement("button");go.className="primary";go.textContent="Split cage";
  const no=document.createElement("button");no.textContent="Cancel";no.onclick=closeSplit;
  row.appendChild(go);row.appendChild(no);box.appendChild(row);
  idIn.focus();
  go.onclick=async()=>{
    msg.textContent="";
    const cid=idIn.value.trim();
    if(!cid){msg.textContent="Enter a cage ID for the new cage.";return}
    const docId=safeId(cid)||newId();
    if(rows.has(docId)||[...rows.values()].some(r=>String(r.cage_id||"").toUpperCase()===cid.toUpperCase())){msg.textContent="A cage with that ID already exists.";return}
    const cur=rows.get(id);if(!cur){closeSplit();return}
    const sexLetters=sm?sm[2]:"";
    let moved,stay,movedAnimals="",stayAnimals=String(cur.animals||"");
    if(entries.length){
      const sel=entries.filter((_,i)=>checks[i].checked),rem=entries.filter((_,i)=>!checks[i].checked);
      if(!sel.length||!rem.length){msg.textContent="Tick at least one animal to move, and leave at least one behind.";return}
      moved=sel.length;stay=rem.length;movedAnimals=sel.join("; ");stayAnimals=rem.join("; ");
    }else{
      const n=parseInt(numIn.value,10),total=+sm[1];
      if(!(n>=1&&n<total)){msg.textContent="Enter a number from 1 to "+(total-1)+".";return}
      moved=n;stay=total-n;
    }
    const body={};BASE_COLS.forEach(([k])=>{if(k!=="age")body[k]=String(cur[k]??"")});
    body.cage_id=cid;body.room=sels.room.value;body.rack=sels.rack.value;body.column=sels.column.value;
    body.animals=movedAnimals;
    body.sex_num=sm?(moved+sexLetters):String(cur.sex_num||"");
    body.source="Split from "+(cur.cage_id||"another cage");
    body.createdAt=(cur.createdAt||Date.now())+0.5;      // lands right under the original
    go.disabled=true;
    try{
      await db.doc(COLL+"/"+docId).set(body);               // create the new cage first so no animal is ever lost
      await db.doc(COLL+"/"+id).update({animals:stayAnimals,sex_num:sm?(stay+sexLetters):String(cur.sex_num||"")});
      closeSplit();log("Split "+moved+" animal"+(moved==1?"":"s")+" from "+(cur.cage_id||"the cage")+" into "+cid+".","ok");
    }catch(e){go.disabled=false;msg.textContent="Could not finish the split ("+(e.code||"error")+"). Check both cages before trying again."}
  };
}
