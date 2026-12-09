// Reading and writing rows in shared storage: edit, save, delete, add, upsert.
// ---------- writes ----------
function edit(id,k,v){
  const r=rows.get(id);if(!r)return;r[k]=v;
  if(k==="genotype"){const g=trs.get(id)?.querySelector('[data-k="genotype"]');if(g)paintGeno(g,v);renderLegend()}
  if(k==="dob"||k==="start"||k==="cage_id"){trs.get(id)?.querySelectorAll("input").forEach(i=>{if(isCalc(i.dataset.k))paintCalc(i,r)})}
  (pending.get(id)||pending.set(id,{}).get(id))[k]=v;
  clearTimeout(timers.get(id));timers.set(id,setTimeout(()=>flush(id),600));
}
async function flush(id){
  const f=pending.get(id);if(!f)return;
  await (inflight.get(id)||Promise.resolve());
  const fields=pending.get(id);if(!fields)return;pending.delete(id);
  const p=db.doc(COLL+"/"+id).update(fields).catch(e=>{log("Could not save an edit ("+(e.code||"error")+").","err")});
  inflight.set(id,p);await p;if(inflight.get(id)===p)inflight.delete(id);
}
async function removeRow(id){
  clearTimeout(timers.get(id));pending.delete(id);
  if(COLL==="archive")return;                                        // archived rows are kept
  try{
    const r=rows.get(id)||{};
    if(Object.keys(r).some(k=>k!=="createdAt"))await archiveCopy(COLL,id,r);   // keep a copy first; blank rows aren't worth archiving
    await db.doc(COLL+"/"+id).delete();
    if(COLL==="cages"&&r.mating){                                    // a mating's colony row was removed: remove the mating too
      const key=String(r.cage_id||"").trim().toUpperCase();
      if(key){const snap=await db.collection("breeders").get();
        for(const d of snap.docs){const m=d.data()||{};
          if(String(m.cage_id||"").trim().toUpperCase()===key){await archiveCopy("breeders",d.id,m);await db.doc("breeders/"+d.id).delete()}}}
    }
  }catch(e){log("Could not remove ("+(e.code||"error")+"). Nothing was deleted.","err")}
}
async function addBlank(){
  try{await colRef().doc(newId()).set({createdAt:Date.now()})}catch(e){log("Could not add row ("+(e.code||"error")+").","err")}
}
async function upsert(rec){
  const dup=[...rows.entries()].find(([,r])=>rec.cage_id&&String(r.cage_id||"").toUpperCase()===rec.cage_id.toUpperCase());
  const id=dup?dup[0]:(safeId(rec.cage_id)||newId());
  const body={...rec,createdAt:dup?(dup[1].createdAt||Date.now()):Date.now()};
  // Typed-in fields (not printed on the card) survive a re-read of the same cage.
  if(dup)for(const k of ["room","rack","column","start","male_genotype","female_genotype","male_dob","female_dob"])body[k]=rec[k]||dup[1][k]||"";
  await db.doc(COLL+"/"+id).set(body);
  return !!dup;
}

// A mating also appears in Colony cages (flagged mating:"1"). Room / rack / column live only on that colony copy.
async function mirrorToColony(body){
  const id=safeId(body.cage_id);if(!id)return;
  const ref=db.doc("cages/"+id),snap=await ref.get();
  const rec={};BASE_COLS.forEach(([k])=>{if(k!=="age")rec[k]=String(body[k]??"")});
  rec.male_dob=String(body.male_dob||"");rec.female_dob=String(body.female_dob||"");
  rec.male_genotype=String(body.male_genotype||"");rec.female_genotype=String(body.female_genotype||"");   // used for the per-animal lines in Cages
  rec.mating="1";rec.createdAt=Date.now();
  if(snap.exists){const cur=snap.data()||{};for(const k of ["room","rack","column"])rec[k]=rec[k]||cur[k]||"";rec.createdAt=cur.createdAt||rec.createdAt}
  await ref.set(rec);
}
