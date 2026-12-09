// Search box and filters. They only hide rows on screen.
// ---------- filters (view only: they hide rows, they never change or delete data) ----------
const FSEL=[["breeder","Mating Cage"],["contact","Contact"],["genotype","Genotype"],["strain","Strain"],["tbg","TBG"]];
const F={q:"",min:"",max:""};FSEL.forEach(([k])=>F[k]="");
const BLANK="__blank__";
function fval(r,k){return k==="genotype"?genoKey(r.genotype):String(r[k]??"").trim()}
function flabel(r,k){return k==="genotype"?String(r.genotype||"").replace(/\s*\(.*$/,"").trim():String(r[k]??"").trim()}
function buildFilters(){
  const box=$("filters");
  const q=document.createElement("input");q.type="search";q.id="fq";q.placeholder="Search all columns…";q.setAttribute("aria-label","Search all columns");
  q.oninput=()=>{F.q=q.value;applyFilter()};box.appendChild(q);
  FSEL.forEach(([k,label])=>{
    const s=document.createElement("select");s.id="f_"+k;s.dataset.label=label;s.setAttribute("aria-label","Filter by "+label);
    s.onchange=()=>{F[k]=s.value;applyFilter()};box.appendChild(s)});
  [["min","Age ≥ weeks"],["max","Age ≤ weeks"]].forEach(([k,ph])=>{
    const n=document.createElement("input");n.type="number";n.min="0";n.step="0.5";n.id="f_"+k;n.placeholder=ph;n.setAttribute("aria-label",ph);
    n.oninput=()=>{F[k]=n.value;applyFilter()};box.appendChild(n)});
  const c=document.createElement("button");c.id="fclear";c.textContent="Clear filters";
  c.onclick=()=>{F.q="";F.min="";F.max="";FSEL.forEach(([k])=>F[k]="");$("fq").value="";$("f_min").value="";$("f_max").value="";fillFilterOptions();applyFilter()};
  box.appendChild(c);
}
function fillFilterOptions(){
  // Only offer filters for columns the current table actually has.
  FSEL.forEach(([k])=>{const has=COLS.some(c=>c[0]===k);$("f_"+k).style.display=has?"":"none";if(!has)F[k]=""});
  const hasAge=COLS.some(c=>c[0]==="age");$("f_min").style.display=$("f_max").style.display=hasAge?"":"none";if(!hasAge){F.min="";F.max="";$("f_min").value="";$("f_max").value=""}
  FSEL.forEach(([k,label])=>{
    const s=$("f_"+k);if(!s)return;
    const m=new Map();let blank=false;
    for(const r of rows.values()){const v=fval(r,k);if(!v){blank=true;continue}if(!m.has(v))m.set(v,flabel(r,k))}
    const list=[...m.entries()].sort((a,b)=>a[1].toLowerCase()<b[1].toLowerCase()?-1:1);
    const sig=JSON.stringify([list,blank]);
    if(s.dataset.sig!==sig){
      s.dataset.sig=sig;s.textContent="";
      const add=(v,t)=>{const o=document.createElement("option");o.value=v;o.textContent=t;s.appendChild(o)};
      add("",label+": all");list.forEach(([v,t])=>add(v,t));if(blank)add(BLANK,"(blank)");
    }
    if(F[k]&&F[k]!==BLANK&&!m.has(F[k]))F[k]="";   // that value no longer exists
    if(F[k]===BLANK&&!blank)F[k]="";
    s.value=F[k];
  });
}
function applyFilter(){
  const q=F.q.trim().toLowerCase(),min=parseFloat(F.min),max=parseFloat(F.max);
  const hasAge=!isNaN(min)||!isNaN(max);
  let shown=0,active=!!q||hasAge;
  FSEL.forEach(([k])=>{if(F[k]){active=true}});
  for(const [id,tr] of trs){
    const r=rows.get(id);if(!r)continue;
    let ok=true;
    for(const [k] of FSEL){const f=F[k];if(!f)continue;const v=fval(r,k);if(f===BLANK?v!=="":v!==f){ok=false;break}}
    if(ok&&hasAge){const a=parseFloat(ageWeeks(r.dob));if(isNaN(a)||(!isNaN(min)&&a<min)||(!isNaN(max)&&a>max))ok=false}
    if(ok&&q){const hay=COLS.map(([k])=>calcVal(r,k)).join("\n").toLowerCase();if(!hay.includes(q))ok=false}
    if(!ok&&tr.contains(document.activeElement))ok=true;   // never hide the row being edited
    tr.style.display=ok?"":"none";if(ok)shown++;
  }
  $("fq").classList.toggle("on",!!q);
  FSEL.forEach(([k])=>$("f_"+k).classList.toggle("on",!!F[k]));
  $("f_min").classList.toggle("on",!isNaN(min));$("f_max").classList.toggle("on",!isNaN(max));
  $("fclear").style.display=active?"":"none";
  const n=rows.size;
  $("count").textContent=active?(shown+" of "+n+" cage"+(n==1?"":"s")):(n+" cage"+(n==1?"":"s"));
}
