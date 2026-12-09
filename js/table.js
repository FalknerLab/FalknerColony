// Table rendering: header, dropdown cells, keyed row rendering.
// ---------- rendering (keyed, never clobbers a field being typed in) ----------
// Litters can be sorted by wean date: click the Wean Date header (soonest first, latest first, back to entry order).
let SORT_DIR=0;                                            // 0 = entry order, 1 = soonest first, -1 = latest first
const weanTime=r=>{const b=parseDate(r.dob);return b?new Date(b.getFullYear(),b.getMonth(),b.getDate()+WEAN_DAYS).getTime():null};
function sortedIds(list){                                  // list: [[id,row]...] already in entry order
  if(COLL!=="litters"||!SORT_DIR)return list;
  return list.slice().sort((a,b)=>{const x=weanTime(a[1]),y=weanTime(b[1]);
    if(x===null&&y===null)return 0;if(x===null)return 1;if(y===null)return -1;return (x-y)*SORT_DIR});
}
function header(){
  if(COLL!=="litters")SORT_DIR=0;
  const th=$("tbl").tHead;th.innerHTML="";const hr=th.insertRow();
  COLS.forEach(c=>{const e=document.createElement("th");e.textContent=c[1];if(isMulti(c[0]))e.className=c[0]==="parents"?"wide wider":"wide";
    if(COLL==="litters"&&c[0]==="wean"){
      const arrow=SORT_DIR===1?" ▲":SORT_DIR===-1?" ▼":" ↕";
      e.textContent=c[1]+arrow;e.className="sortable";e.tabIndex=0;e.setAttribute("role","button");
      e.setAttribute("aria-sort",SORT_DIR===1?"ascending":SORT_DIR===-1?"descending":"none");
      e.title="Sort by wean date";
      const flip=()=>{SORT_DIR=SORT_DIR===0?1:SORT_DIR===1?-1:0;header();renderAll()};
      e.onclick=flip;e.onkeydown=ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();flip()}};
    }
    hr.appendChild(e)});hr.appendChild(document.createElement("th"));
}
// Cages tab: "Individual animal results" and "Genotype" show one line per animal, side by side, like
//   [M, 01-01-2026, 48w]      (WT)
//   [F, 01-01-2026, 48w]      Esr1-Cre(+/-)
// Built from Sex & #, the cage DOB, the animal results and the cage genotype. Stored values are not changed:
// click into either cell to see and edit the stored text.
const MULTI=new Set(["animals","genotype"]);
const SEX_ORDER=s=>{const out=[];String(s||"").replace(/(\d+)\s*([MF])/gi,(_,n,x)=>{for(let i=0;i<Math.min(+n,60);i++)out.push(x.toUpperCase());return ""});return out};
// A DOB field that holds "M: 5/22/2026, F: 5/4/2026" (read from a blue card before M and F DOBs were stored separately).
function dobPart(s,sex){const t=String(s||"");const m=t.match(new RegExp((sex?sex:"[MF]")+"\\s*:\\s*(\\d{1,4}[\\/-]\\d{1,2}[\\/-]\\d{1,4})","i"));return sex?(m?m[1]:""):(m?"":t)}
function animalLines(r){
  const sexes=SEX_ORDER(r.sex_num);
  const ents=String(r.animals||"").split(/\s*;\s*/).filter(Boolean).map(e=>{
    const m=e.match(/^(?:([MF])\s*:\s*)?(\S+)\s+(.+)$/i);return m?{sex:(m[1]||"").toUpperCase(),mark:m[2],res:m[3].trim()}:{sex:"",mark:"",res:e.trim()}});
  const n=Math.max(sexes.length,ents.length);
  if(!n||(!sexes.length&&!ents.some(e=>e.sex)))return null;                  // no sex information: show the stored text
  const t=todayMid();
  const mat=r.mating?[...OV.breeders.values()].find(x=>String(x.cage_id||"").trim().toUpperCase()===String(r.cage_id||"").trim().toUpperCase())||{}:{};
  const pick=k=>r[k]||mat[k]||"";
  const out=[];
  for(let i=0;i<n;i++){
    const e=ents[i]||{mark:"",res:""},sex=e.sex||sexes[i]||"?";
    const b=parseDate((sex==="M"||sex==="F"?(pick(sex==="M"?"male_dob":"female_dob")||dobPart(r.dob||mat.dob,sex)):"")||(dobPart(r.dob,"")||r.dob));      // a mating shows the male's and female's own DOB; other cages use the cage DOB
    const dobStr=b?String(b.getMonth()+1).padStart(2,"0")+"-"+String(b.getDate()).padStart(2,"0")+"-"+b.getFullYear():"";
    const wk=b&&b<=t?Math.floor(Math.round((t-b)/864e5)/7)+"w":"";
    const base=String((sex==="M"?pick("male_genotype"):sex==="F"?pick("female_genotype"):"")||r.genotype||"").trim();
    const geno=base+(e.res&&!base.includes(e.res)?"("+e.res+")":"");
    out.push({tag:"["+[sex,dobStr,wk].filter(Boolean).join(", ")+"]",geno:(e.mark?e.mark+": ":"")+geno});   // animal mark (L, R, B, L2, R2) in front of its genotype
  }
  const ov=String(r.geno_lines||"").split("\n");                 // lines the user typed in the Genotype cell win over the computed text
  out.forEach((l,i)=>{if((ov[i]||"").trim())l.geno=ov[i].trim()});
  return out;
}
// Matings tab: "MOC / FOC" and "Male / Female Genotype" use the same per-animal lines:
//   [M, 05-22-2026, 28w]  MOC C00202378        CD1 WT (Esr1-cre -/-)
//   [F, 05-04-2026, 31w]  FOC C00202368        CD1 WT
const MAT_MULTI=new Set(["parents","pair_geno"]);
const isMulti=k=>(COLL==="cages"&&MULTI.has(k))||(COLL==="breeders"&&MAT_MULTI.has(k));
const withCage=(tag,id)=>id?tag.replace(/\]$/,", "+id+"]"):tag;                      // [M, 05-22-2026, 28w] + C00202378 -> [M, 05-22-2026, 28w, C00202378]
function parentLines(r){
  const L=animalLines(r);
  if(!L)return withCage("[M]",r.moc)+"\n"+withCage("[F]",r.foc);
  return L.map(l=>/^\[M/.test(l.tag)?withCage(l.tag,String(r.moc||"").trim()):/^\[F/.test(l.tag)?withCage(l.tag,String(r.foc||"").trim()):l.tag).join("\n");
}
// The original-cage number is the last item in the brackets (unless that item is the sex, a date or an age).
function cageFromLine(line){
  const parts=String(line||"").replace(/^\s*\[|\]\s*$/g,"").split(",").map(x=>x.trim());
  const p=parts[parts.length-1]||"";
  return parts.length<2||/^[MF]$/i.test(p)||/^\d+w$/i.test(p)||/^\d{1,2}-\d{1,2}-\d{4}$/.test(p)?"":p;
}
const dispVal=(r,k)=>{
  if(COLL==="cages"&&MULTI.has(k)){const L=animalLines(r);if(L)return L.map(l=>k==="animals"?l.tag:l.geno).join("\n")}
  if(COLL==="breeders"&&k==="parents")return parentLines(r);
  if(COLL==="breeders"&&k==="pair_geno"){const L=animalLines(r);return L?L.map(l=>l.geno).join("\n"):[r.male_genotype,r.female_genotype].filter(Boolean).join("\n")}
  return String(r[k]??"");
};
const fitRows=el=>{
  if(el.tagName!=="TEXTAREA")return;
  el.rows=Math.max(1,el.value.split("\n").length);
  requestAnimationFrame(()=>{el.style.height="auto";if(el.scrollHeight>0)el.style.height=el.scrollHeight+"px"});
};
const CHOICES={room:["A167C","164I"],rack:["R1","R2"],column:"ABCDEFGHIJ".split("")};
function fillOptions(sel,cur){
  sel.textContent="";
  const list=CHOICES[sel.dataset.k].slice();if(cur&&!list.includes(cur))list.push(cur); // keep an unexpected saved value visible
  [""].concat(list).forEach(v=>{const o=document.createElement("option");o.value=v;o.textContent=v||"—";sel.appendChild(o)});
  sel.value=cur||"";
}
function makeTr(id){
  const tr=document.createElement("tr");tr.dataset.id=id;
  COLS.forEach(([k])=>{
    const td=tr.insertCell();
    if(CHOICES[k]){
      const sel=document.createElement("select");sel.dataset.k=k;fillOptions(sel,"");
      sel.addEventListener("change",()=>edit(id,k,sel.value));td.appendChild(sel);return}
    const multi=isMulti(k);
    const inp=document.createElement(multi?"textarea":"input");inp.dataset.k=k;
    if(multi){inp.rows=1;inp.spellcheck=false;inp.className="multi";
      inp.addEventListener("focus",()=>{const r=rows.get(id)||{};inp.value=(k==="genotype"||k==="pair_geno"||k==="parents")?dispVal(r,k):String(r[k]??"");fitRows(inp)});     // genotype cells: edit the lines you see; others: the stored text
      inp.addEventListener("blur",()=>{const r=rows.get(id)||{};inp.value=dispVal(r,k);fitRows(inp)})}
    if(isCalc(k)){inp.readOnly=true;inp.tabIndex=-1;inp.className="calc";inp.title=k==="wean"?"DOB + 21 days":"Calculated from DOB and today's date";td.appendChild(inp);return}
    inp.addEventListener("input",()=>{fitRows(inp);{const r=rows.get(id)||{};
      if(k==="parents"){const ls=inp.value.split("\n");
        edit(id,"moc",cageFromLine(ls.find(x=>/^\s*\[M/i.test(x))));edit(id,"foc",cageFromLine(ls.find(x=>/^\s*\[F/i.test(x))))}   // the number inside each [M ...] / [F ...] line
      else if(k==="pair_geno")edit(id,"geno_lines",inp.value);
      else if(multi&&k==="genotype"&&animalLines(r))edit(id,"geno_lines",inp.value);                      // per-animal genotype lines
      else edit(id,k,multi?inp.value.replace(/\s*\n+\s*/g,"; "):inp.value)}});td.appendChild(inp)});
  const td=tr.insertCell();td.className="x";
  const wn=document.createElement("button");wn.textContent="Wean";wn.className="wean";wn.title="Wean this litter and add its new cages to Colony cages";wn.onclick=()=>openWean(id);td.appendChild(wn);
  const nl=document.createElement("button");nl.textContent="New litter";nl.className="litter";nl.title="Record a new litter born in this mating";nl.onclick=()=>openLitter(id);td.appendChild(nl);
  const sp=document.createElement("button");sp.textContent="Split";sp.className="split";sp.title="Move some animals into a new cage";sp.onclick=()=>openSplit(id);td.appendChild(sp);
  const rs=document.createElement("button");rs.textContent="Restore";rs.className="restore";rs.title="Put this back where it was removed from";rs.onclick=()=>restoreRow(id);td.appendChild(rs);
  const pg=document.createElement("button");pg.textContent="Delete";pg.className="purge";pg.title="Admins only: permanently delete this archived row";pg.onclick=()=>purgeRow(id,pg);td.appendChild(pg);
  const b=document.createElement("button");b.textContent="✕";b.title="Delete row";
  b.onclick=()=>removeRow(id);td.appendChild(b);
  return tr;
}
function renderAll(){
  const tb=$("tbl").tBodies[0];
  const ids=sortedIds([...rows.keys()].sort((a,b)=>(rows.get(a).createdAt||0)-(rows.get(b).createdAt||0)||(a<b?-1:1)).map(i=>[i,rows.get(i)])).map(x=>x[0]);
  for(const [id,tr] of trs){if(!rows.has(id)){tr.remove();trs.delete(id)}}
  ids.forEach((id,i)=>{
    let tr=trs.get(id);if(!tr){tr=makeTr(id);trs.set(id,tr)}
    if(tb.children[i]!==tr)tb.insertBefore(tr,tb.children[i]||null);
    const r=rows.get(id);
    tr.querySelectorAll("input,textarea").forEach(inp=>{
      if(isCalc(inp.dataset.k)){paintCalc(inp,r);return}
      inp.readOnly=!canWrite||COLL==="archive";
      if(document.activeElement!==inp&&!pending.has(id)&&inp.value!==dispVal(r,inp.dataset.k))inp.value=dispVal(r,inp.dataset.k);
      fitRows(inp);
      if(inp.dataset.k==="genotype")paintGeno(inp,r.genotype);
    });
    tr.querySelectorAll("select").forEach(sel=>{
      sel.disabled=!canWrite;
      const v=String(r[sel.dataset.k]??"");
      if(document.activeElement!==sel&&!pending.has(id)&&sel.value!==v)fillOptions(sel,v);
    });
    tr.querySelectorAll("button").forEach(b=>{const c=b.className;const show=canWrite&&(COLL==="archive"?(c==="restore"||(c==="purge"&&canAdmin)):(c==="restore"||c==="purge")?false:c==="split"?COLL!=="litters":c==="litter"?COLL==="breeders":c==="wean"?(COLL==="litters"&&!r.weaned_on):true);b.style.display=show?"":"none"});
  });
  renderLegend();
  $("count").textContent=COLL==="archive"?rows.size+" archived":rows.size+" cage"+(rows.size==1?"":"s");
  $("addRow").disabled=!canWrite;$("clear").disabled=!canAdmin;$("clear").title="Removes every row in this tab (they are archived first)";
  $("drop").classList.toggle("off",!canWrite);
  fillFilterOptions();applyFilter();
}
