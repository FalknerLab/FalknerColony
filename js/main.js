// Start-up, view switching (tabs) and live subscription to shared data.
// ---------- start ----------
document.addEventListener("visibilitychange",()=>{if(!document.hidden)renderAll()}); // refresh ages if the date changed while the tab sat open
function updateViewUI(){
  const b=COLL==="breeders",L=COLL==="litters",O=COLL==="overview",A=COLL==="archive",G=COLL==="lineage",P=O||G;
  document.body.classList.toggle("breeders",b);document.body.classList.toggle("litters",L);document.body.classList.toggle("overview",O);document.body.classList.toggle("archive",A);$("viewArchive").classList.toggle("on",A);$("viewLineage").classList.toggle("on",G);document.body.classList.toggle("lineage",G);
  $("modeGt").style.display=COLL==="cages"?"":"none";if(mode==="gt"&&COLL!=="cages")setMode("add");
  if(mode==="add")$("dropSub").textContent=addSub();
  $("viewOverview").classList.toggle("on",O);$("viewColony").classList.toggle("on",COLL==="cages");$("viewBreeders").classList.toggle("on",b);$("viewLitters").classList.toggle("on",L);
  // Overview shows its own summary table; litters has no photo box or manual add.
  $("drop").style.display=(L||P||A)?"none":"";$("modeBar").style.display=(L||P||A)?"none":"";$("addRow").style.display=(L||P||A)?"none":"";$("dlX").style.display=$("dlC").style.display=G?"none":"";
  $("clear").style.display=(P||A)?"none":"";$("count").style.display=P?"none":"";
  $("filters").style.display=P?"none":"";$("legend").style.display=P?"none":"";$("tableWrap").style.display=P?"none":"";
  $("overview").style.display=O?"block":"none";$("lineage").style.display=G?"block":"none";
  $("viewSub").textContent=G?"Lineage. Search a cage ID to see its ancestors and progeny. Built live from Cages, Matings and Litters.":A?"Archive. Cages, matings and litters that were removed are kept here. Restore puts one back where it came from.":O?"Overview. Mice, cages, matings and litters for each contact, counted live from the other tabs.":L?"New litters. Add one from the Matings tab with the New litter button. Wean date is DOB + "+WEAN_DAYS+" days: green on the day, red once it has passed.":b?"Matings. Drop photos of mating cage cards. Each mating is also listed in Colony cages, where its room, rack and column are kept.":"Drop photos of cage cards. Claude reads each card and adds a row. Everyone with access sees the same table, live.";
}
function resetFilters(){F.q="";F.min="";F.max="";FSEL.forEach(([k])=>F[k]="");$("fq").value="";$("f_min").value="";$("f_max").value=""}
applyCols();buildFilters();header();updateViewUI();renderAll();
(async()=>{
  const user=await claude.use("user");userNs=user;
  if(user){try{ME_ID=(await user.id())||""}catch(e){}}
  if(user){try{const w=await user.can("data.write");if(w===false)canWrite=false}catch(e){}try{canAdmin=!!(await user.canEdit())}catch(e){}}
  const rawDb=await claude.use("db");db=rawDb?stampDb(rawDb):null;
  if(!db){$("conn").textContent="Shared storage isn't available in this view. Sign in to Claude and open the page again.";canWrite=false;canAdmin=false;renderAll();return}
  if(db.watchLast)db.watchLast(v=>{LAST=v;renderLast()},()=>{});          // top-of-page "Last updated" line
  let unsubs=[],timer=null;
  function subscribe(){
    unsubs.forEach(u=>u());unsubs=[];
    clearTimeout(timer);$("conn").textContent="Connecting…";
    timer=setTimeout(()=>{$("conn").textContent="Can't reach shared data yet. Showing what's loaded; it may be out of date."},10000);
    const mine=COLL;
    const lost=e=>{clearTimeout(timer);$("conn").textContent="Lost connection to shared data ("+(e.code||"error")+"). Reload the page to reconnect."};
    if(mine==="overview"||mine==="lineage"){            // overview and lineage read all three tables at once
      const draw=mine==="lineage"?renderLineage:renderOverview;draw();
      for(const c of ["cages","breeders","litters"]){
        unsubs.push(db.collection(c).onSnapshot(snap=>{
          if(mine!==COLL)return;
          OV[c].clear();snap.docs.forEach(d=>OV[c].set(d.id,d.data()||{}));
          if(!snap.metadata.fromCache){clearTimeout(timer);$("conn").textContent="Live. Counts update as people add and change cages."}
          draw();
        },lost));
      }
      return;
    }
    if(mine==="cages")unsubs.push(db.collection("breeders").onSnapshot(snap=>{       // mating details for the per-animal lines
      if(mine!==COLL)return;OV.breeders.clear();snap.docs.forEach(d=>OV.breeders.set(d.id,d.data()||{}));renderAll();
    },lost));
    if(mine==="breeders")unsubs.push(db.collection("litters").onSnapshot(snap=>{   // litter counts for the breeder table
      if(mine!==COLL)return;OV.litters.clear();snap.docs.forEach(d=>OV.litters.set(d.id,d.data()||{}));renderAll();
    },lost));
    unsubs.push(colRef().onSnapshot(snap=>{
      if(mine!==COLL)return;
      if(!snap.metadata.fromCache){clearTimeout(timer);$("conn").textContent=canWrite?"Live. Changes sync for everyone.":"Live, view only. You can read and download but not edit."}
      rows.clear();snap.docs.forEach(d=>rows.set(d.id,d.data()||{}));
      for(const [id,f] of pending){const r=rows.get(id);if(r)Object.assign(r,f)}
      renderAll();
    },lost));
  }
  async function switchView(name){
    if(name===COLL)return;
    // Save anything typed but not yet written to the table it belongs to, then swap tables.
    for(const id of [...pending.keys()]){clearTimeout(timers.get(id));await flush(id)}
    COLL=name;rows.clear();for(const tr of trs.values())tr.remove();trs.clear();pending.clear();
    hideConfirm();$("status").textContent="";resetFilters();applyCols();header();updateViewUI();renderAll();subscribe();
  }
  const go=name=>{switchView(name);try{location.hash=name==="overview"?"overview":name==="breeders"?"breeders":name==="litters"?"litters":name==="archive"?"archive":name==="lineage"?"lineage":"colony"}catch(e){}};
  $("viewOverview").onclick=()=>go("overview");$("viewColony").onclick=()=>go("cages");$("viewBreeders").onclick=()=>go("breeders");$("viewLitters").onclick=()=>go("litters");$("viewArchive").onclick=()=>go("archive");$("viewLineage").onclick=()=>go("lineage");
  window.addEventListener("hashchange",()=>switchView(viewFromHash()));
  subscribe();
})();
