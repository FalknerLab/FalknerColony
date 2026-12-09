// Top-of-page "Last updated" line. Every save or delete in Cages, Matings or Litters records the time and the
// person (opaque id only) in one shared doc, meta/last. Names are looked up when the line is drawn.
const STAMPED=new Set(["cages","breeders","litters"]);
let LAST=null;                                           // {updated_at, updated_by} from meta/last
const NAMES=new Map();                                   // id -> display name ("" if the viewer can't see it)
function stampDb(raw){
  const now=()=>({updated_at:Date.now(),updated_by:ME_ID||""});
  const touch=async()=>{try{await raw.doc("meta/last").set(now())}catch(e){}};
  const wrapDoc=(ref,on)=>({id:ref.id,path:ref.path,get:(...a)=>ref.get(...a),onSnapshot:(...a)=>ref.onSnapshot(...a),
    set:async(d,...r)=>{const x=await ref.set(d,...r);if(on)touch();return x},
    update:async(d,...r)=>{const x=await ref.update(d,...r);if(on)touch();return x},
    delete:async()=>{const x=await ref.delete();if(on)touch();return x}});
  const wrapCol=(col,name)=>({doc:id=>wrapDoc(col.doc(id),STAMPED.has(name)),get:(...a)=>col.get(...a),where:(...a)=>col.where(...a),
    orderBy:(...a)=>col.orderBy(...a),limit:(...a)=>col.limit(...a),onSnapshot:(...a)=>col.onSnapshot(...a)});
  return{doc:p=>wrapDoc(raw.doc(p),STAMPED.has(String(p).split("/")[0])),collection:n=>wrapCol(raw.collection(n),n),
    watchLast:(next,err)=>raw.doc("meta/last").onSnapshot(s=>next(s.exists?(s.data()||null):null),err)};
}
function fmtStamp(ms){const d=new Date(+ms);if(!ms||isNaN(d))return "";
  return fmtDate(d)+" at "+d.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}
async function renderLast(){
  const el=$("lastUpdate");if(!el)return;
  if(!LAST||!LAST.updated_at){el.textContent="";return}
  let who="";
  const id=LAST.updated_by;
  if(id){
    if(!NAMES.has(id)&&userNs){try{const ps=await userNs.profiles([id]);NAMES.set(id,(ps[id]&&ps[id].name)||"")}catch(e){NAMES.set(id,"")}}
    who=NAMES.get(id)||"someone";
  }
  el.textContent="Last updated "+fmtStamp(LAST.updated_at)+(who?" by "+who:"");
}
