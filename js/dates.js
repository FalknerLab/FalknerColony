// Dates: age in weeks, wean date (DOB + 21 days), and the calculated (read-only) cells.
// Age is calculated from DOB and today's date every time rows are drawn; it is never stored.
function ageWeeks(dob){
  const s=String(dob||"").trim();let y,m,d,x;
  if(x=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)){m=+x[1];d=+x[2];y=+x[3]}
  else if(x=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)){y=+x[1];m=+x[2];d=+x[3]}
  else return "";
  const b=new Date(y,m-1,d);if(b.getFullYear()!==y||b.getMonth()!==m-1||b.getDate()!==d)return "";
  const n=new Date(),t=new Date(n.getFullYear(),n.getMonth(),n.getDate());
  const days=Math.round((t-b)/864e5);if(days<0)return "";
  return (days/7).toFixed(1);
}
// ---------- dates, wean date and calculated cells ----------
function parseDate(s){
  s=String(s||"").trim();let x,y,m,d;
  if(x=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)){m=+x[1];d=+x[2];y=+x[3]}
  else if(x=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)){y=+x[1];m=+x[2];d=+x[3]}
  else return null;
  const b=new Date(y,m-1,d);return(b.getFullYear()===y&&b.getMonth()===m-1&&b.getDate()===d)?b:null;
}
const fmtDate=d=>(d.getMonth()+1)+"/"+d.getDate()+"/"+d.getFullYear();
function todayMid(){const n=new Date();return new Date(n.getFullYear(),n.getMonth(),n.getDate())}
const WEAN_DAYS=21;
// Wean date = DOB + 21 days. state: "before" (not yet), "today" (wean day), "past" (overdue).
function weanInfo(dob){
  const b=parseDate(dob);if(!b)return{wean:"",status:"",state:""};
  const w=new Date(b.getFullYear(),b.getMonth(),b.getDate()+WEAN_DAYS);
  const days=Math.round((w-todayMid())/864e5);
  const pl=n=>n+" day"+(n==1?"":"s");
  return{wean:fmtDate(w),state:days>0?"before":days===0?"today":"past",
    status:days>0?"Weans in "+pl(days):days===0?"Wean today":pl(-days)+" past wean date"};
}
const BREEDER_CALC=["set_weeks","since_litter","litter_count"];
function weeksSince(d){if(!d)return "";const days=Math.round((todayMid()-d)/864e5);return days<0?"":(days/7).toFixed(1)}
// Litters of one breeder cage (matched by cage ID): how many, and weeks since the most recent DOB.
function litterStats(cid){
  const key=String(cid||"").trim().toUpperCase();let n=0,last=null;
  if(key)for(const l of OV.litters.values()){
    if(String(l.breeder||"").trim().toUpperCase()!==key)continue;n++;
    const d=parseDate(l.dob);if(d&&(!last||d>last))last=d;
  }
  return{n,last};
}
function isCalc(k){return k==="age"||(COLL==="litters"&&(k==="wean"||k==="status"))||(COLL==="breeders"&&BREEDER_CALC.includes(k))}
function calcVal(r,k){
  if(COLL==="breeders"&&(k==="parents"||k==="pair_geno"))return dispVal(r,k);
  if(k==="age")return ageWeeks(r.dob);
  if(COLL==="breeders"&&k==="set_weeks")return weeksSince(parseDate(r.start));
  if(COLL==="breeders"&&k==="litter_count")return String(litterStats(r.cage_id).n);
  if(COLL==="breeders"&&k==="since_litter")return weeksSince(litterStats(r.cage_id).last);
  if(COLL==="litters"&&k==="status"&&r.weaned_on)return "Weaned "+r.weaned_on;
  if(COLL==="litters"&&(k==="wean"||k==="status"))return weanInfo(r.dob)[k];
  return String(r[k]??"");
}
function paintCalc(inp,r){
  const k=inp.dataset.k,v=calcVal(r,k);if(inp.value!==v)inp.value=v;
  if(COLL==="litters"&&k==="wean")inp.className="calc wd-"+(r.weaned_on?"before":(weanInfo(r.dob).state||"before"));   // already weaned: no color
  else if(COLL==="litters"&&k==="status")inp.className="calc wd-before";
}
