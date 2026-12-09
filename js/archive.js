// Archive: every removed cage, mating or litter is copied here before it is deleted, and can be restored.
// Archive rows keep all original fields plus arc_* bookkeeping fields (collection, original id, date).
const ARC_TYPE={cages:"Cage",breeders:"Mating",litters:"Litter"};
async function archiveCopy(coll,id,r){
  const now=new Date();
  const body={...r,arc_from:coll,arc_id:id,arc_type:ARC_TYPE[coll]||coll,arc_on:fmtDate(now),arc_at:Date.now(),arc_created:r.createdAt||0,createdAt:Date.now(),
    label:coll==="litters"?String(r.breeder||"")+" litter "+String(r.litter||""):String(r.cage_id||"")};
  await db.doc("archive/"+newId()).set(body);
}
// Admin-only permanent delete. Two clicks: the first arms the button, the second (within 4 s) deletes.
async function purgeRow(id,btn){
  if(!canAdmin)return;
  if(!btn.dataset.arm){btn.dataset.arm="1";btn.textContent="Confirm delete";btn.classList.add("armed");
    setTimeout(()=>{if(btn.isConnected&&btn.dataset.arm){delete btn.dataset.arm;btn.textContent="Delete";btn.classList.remove("armed")}},4000);return}
  try{await db.doc("archive/"+id).delete();log("Permanently deleted "+((rows.get(id)||{}).label||"row")+" from the archive.","ok")}
  catch(e){log("Could not delete ("+(e.code||"error")+").","err")}
}
async function restoreRow(id){
  const r=rows.get(id);if(!r||!r.arc_from||!r.arc_id)return;
  try{
    const ref=db.doc(r.arc_from+"/"+r.arc_id);
    if((await ref.get()).exists){log((r.label||"This row")+" can't be restored: a row with the same ID already exists in "+(ARC_TYPE[r.arc_from]||r.arc_from)+"s.","err");return}
    const body={};for(const k of Object.keys(r))if(!k.startsWith("arc_")&&k!=="label")body[k]=r[k];
    body.createdAt=r.arc_created||Date.now();
    await ref.set(body);
    await db.doc("archive/"+id).delete();
    log("Restored "+(r.label||"row")+" to "+(r.arc_type||"")+"s.","ok");
  }catch(e){log("Could not restore ("+(e.code||"error")+").","err")}
}
