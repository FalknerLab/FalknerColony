// Column definitions, shared state, view (colony / breeders / litters) and small helpers.
// Breeder cages get two extra columns (MOC and FOC: the male's and female's original cages). COLS is edited in place when the view changes.
const BASE_COLS=[["cage_id","Cage ID"],["contact","Contact"],["sex_num","Sex & #"],["strain","Strain"],["dob","DOB"],["wean","Wean Date"],["age","Age (weeks)"],["location","Location"],["room","Room Location"],["rack","Rack Number"],["column","Column"],["protocol","Protocol"],["animals","[Sex, DOB, Age]"],["genotype","Genotype"],["tbg","TBG"],["source","Source photo"]];
const COLS=[];
const LITTER_COLS=[["breeder","Mating Cage"],["litter","Litter #"],["dob","DOB"],["wean","Wean Date"],["status","Status"],["weaned_cages","Weaned Cages"],["contact","Contact"],["strain","Strain"],["genotype","Genotype"]];
const CAGE_HIDDEN=["location","age","wean","dob"];                // stored, but not shown in the Cages tab
const BREEDER_COLS=[["cage_id","Cage ID"],["start","Start Date"],["set_weeks","Weeks Since Start"],["parents","[Sex, DOB, Age, Original Cage]"],["pair_geno","Genotypes"],["since_litter","Weeks Since Last Litter"],["litter_count","Number of Litters"],["contact","Contact"]];
const ARCHIVE_COLS=[["arc_type","Type"],["label","Cage ID"],["contact","Contact"],["sex_num","Sex & #"],["strain","Strain"],["dob","DOB"],["genotype","Genotype"],["animals","Individual animal results"],["arc_on","Archived on"]];
function applyCols(){COLS.length=0;if(COLL==="overview"||COLL==="lineage")return;if(COLL==="archive"){COLS.push(...ARCHIVE_COLS);return}if(COLL==="litters"){COLS.push(...LITTER_COLS);return}if(COLL==="breeders"){COLS.push(...BREEDER_COLS);return}COLS.push(...BASE_COLS.filter(c=>!CAGE_HIDDEN.includes(c[0])))}
const $=id=>document.getElementById(id);
let ME_ID="",userNs=null,db=null, canWrite=true, canAdmin=false;
const rows=new Map();      // docId -> row object (includes createdAt)
const trs=new Map();       // docId -> <tr>
const timers=new Map();    // docId -> debounce timer
const pending=new Map();   // docId -> fields typed but not yet saved
const inflight=new Map();  // docId -> promise (one write at a time per doc)

function log(msg,cls){const d=document.createElement("div");d.className=cls||"mute";d.textContent=msg;$("status").appendChild(d);return d}
// Two separate tables in the same app: "cages" (colony) and "breeders". Everything below works on whichever is showing.
const viewFromHash=()=>location.hash==="#overview"?"overview":location.hash==="#breeders"?"breeders":location.hash==="#litters"?"litters":location.hash==="#archive"?"archive":location.hash==="#lineage"?"lineage":"cages";
let COLL=viewFromHash();
const colRef=()=>db.collection(COLL);
function newId(){return "r"+Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
function safeId(cid){const s=String(cid||"").replace(/[^A-Za-z0-9_\-]/g,"");return s?"c-"+s.slice(0,60):null}
