// Overview tab: for each contact, how many mice, cages, matings and litters.
// Counts come live from all three tables (colony cages, breeder cages, litters); nothing here is stored.
const OV={cages:new Map(),breeders:new Map(),litters:new Map()};   // latest rows of each table
const OV_COLS=[["contact","Contact"],["mice","Mice"],["cages","Cages"],["breeders","Matings"],["litters","Litters"]];
// Animals in a Sex & # cell: "4F" -> 4, "1M 1F" -> 2. No number -> 0.
function miceIn(s){return (String(s||"").match(/\d+/g)||[]).reduce((n,x)=>n+parseInt(x,10),0)}
function overviewData(){
  const by=new Map();let unreadable=0;
  const get=c=>{const raw=String(c||"").trim(),k=raw.toLowerCase();                 // "Ann" and "ANN" are one contact
    if(!by.has(k))by.set(k,{contact:raw||"(no contact)",none:!raw,mice:0,cages:0,breeders:0,litters:0});return by.get(k)};
  for(const r of OV.cages.values()){if(r.mating)continue;const o=get(r.contact),n=miceIn(r.sex_num);o.cages++;o.mice+=n;if(!n)unreadable++}
  for(const r of OV.breeders.values()){const o=get(r.contact),n=miceIn(r.sex_num);o.breeders++;o.mice+=n;if(!n)unreadable++}
  for(const r of OV.litters.values())get(r.contact).litters++;
  const list=[...by.values()].sort((a,b)=>a.none-b.none||a.contact.toLowerCase().localeCompare(b.contact.toLowerCase()));
  const total={contact:"Total",mice:0,cages:0,breeders:0,litters:0};
  list.forEach(o=>["mice","cages","breeders","litters"].forEach(k=>total[k]+=o[k]));
  return{list,total,unreadable};
}
function overviewAoa(){
  const {list,total}=overviewData();
  return [OV_COLS.map(c=>c[1])].concat(list.concat([total]).map(o=>OV_COLS.map(([k])=>o[k])));
}
function renderOverview(){
  const box=$("overview");box.textContent="";
  const {list,total,unreadable}=overviewData();
  const t=document.createElement("table");t.id="ovTable";
  const hr=t.createTHead().insertRow();
  OV_COLS.forEach(([k,l])=>{const th=document.createElement("th");th.textContent=l;if(k!=="contact")th.className="n";hr.appendChild(th)});
  const tb=t.createTBody();
  const add=(o,cls)=>{const tr=tb.insertRow();if(cls)tr.className=cls;
    OV_COLS.forEach(([k])=>{const td=tr.insertCell();td.textContent=String(o[k]);if(k!=="contact")td.className="n"})};
  list.forEach(o=>add(o));
  if(!list.length){const tr=tb.insertRow(),td=tr.insertCell();td.colSpan=OV_COLS.length;td.className="mute";td.textContent="No cages, breeders or litters yet."}
  else add(total,"total");
  box.appendChild(t);
  const n=document.createElement("div");n.id="ovNote";
  n.textContent="Mice = animals in a contact's colony cages and breeder cages, added up from Sex & # (a breeder pair counts as 2). Cages = colony cages (matings are counted under Breeders, not twice). Pups aren't counted because litter sizes aren't recorded. Contacts are matched ignoring capitals."
    +(unreadable?" "+unreadable+" cage"+(unreadable==1?" has":"s have")+" no number in Sex & # and count as 0 mice.":"");
  box.appendChild(n);
}
