// Reading cage-card photos with Claude, Add / Remove modes, drag and drop.
// ---------- reading photos with Claude ----------
async function shrink(file){
  const bmp=await createImageBitmap(file);const max=1800;const sc=Math.min(1,max/Math.max(bmp.width,bmp.height));
  const c=document.createElement("canvas");c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);
  c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
  return await new Promise(r=>c.toBlob(r,"image/jpeg",0.88));
}
const PROMPT=`The attached photo shows one or more mouse cage cards (often under red light). Extract EVERY card visible. Return ONLY a JSON array, one object per card, with string fields:
cage_id (e.g. C00010456), sex_num (e.g. "4F"), strain, dob (as written), wean (the Wean date on the card, as written), location, protocol, contact (the Contact name on the card; if a printed name is crossed out and a name is handwritten instead, give the handwritten name), genotype (handwritten genotype line; copy only the legible text, never add notes such as "partly hidden"), animals (the animal IDs listed at the bottom right of the card, such as L, R, B, L2, R2, each followed by its handwritten genotype result, formatted like "L +/-; R -/-; B +/-". List every animal ID printed on the card, in order. If an animal's result is blank, write -/- for it; write something else only if a different result is actually marked), tbg ("Checked" or "Unchecked"). Use "" for anything not legible or not present. Do not guess hidden text; leave it "" instead. No prose, no markdown fences.`;

// ---------- Add / Remove mode ----------
let mode="add";
function setMode(m){
  mode=m;hideConfirm();
  $("modeAdd").classList.toggle("on",m==="add");
  $("modeRm").classList.toggle("on",m==="rm");$("modeRm").classList.toggle("rm",true);$("modeGt").classList.toggle("on",m==="gt");
  $("drop").classList.toggle("rm",m==="rm");$("drop").classList.toggle("gt",m==="gt");
  $("dropMain").innerHTML=m==="rm"?"<b>Drop photos of cages to remove</b> or click to choose":m==="gt"?"<b>Drop a photo of a genotype chart</b> or click to choose":"<b>Drop cage card photos here</b> or click to choose";
  $("dropSub").textContent=m==="rm"?"Claude reads the cage IDs and shows the matching rows. Nothing is deleted until you confirm.":m==="gt"?"Claude reads the chart and shows what would change in existing cages. Nothing is updated until you confirm.":addSub();
}
$("modeAdd").onclick=()=>setMode("add");$("modeRm").onclick=()=>setMode("rm");$("modeGt").onclick=()=>setMode("gt");
function hideConfirm(){const c=$("confirm");c.style.display="none";c.textContent="";c.classList.remove("gt")}
const RM_PROMPT=`The attached photo shows one or more mouse cage cards. Return ONLY a JSON array of strings: the cage ID printed on each card (format like C00010456). One entry per card. Use only IDs you can read clearly. No prose, no markdown fences.`;
function showConfirm(matches,unmatched){
  const c=$("confirm");c.textContent="";
  const h=document.createElement("div");h.style.fontWeight="bold";
  h.textContent=matches.length?("Remove "+matches.length+" cage"+(matches.length==1?"":"s")+" from the table for everyone?"):"No matching rows to remove.";
  c.appendChild(h);
  if(matches.length){const ul=document.createElement("ul");
    matches.forEach(([id,cid])=>{const li=document.createElement("li");const r=rows.get(id)||{};
      li.textContent=cid+(r.sex_num?" ("+r.sex_num+(r.genotype?", "+r.genotype:"")+")":"");ul.appendChild(li)});c.appendChild(ul)}
  if(unmatched.length){const p=document.createElement("div");p.className="mute";p.style.margin="6px 0 10px";
    p.textContent="Not in the table: "+unmatched.join(", ");c.appendChild(p)}
  const row=document.createElement("div");row.className="row";
  if(matches.length){const ok=document.createElement("button");ok.className="danger";ok.textContent="Remove "+matches.length;
    ok.onclick=async()=>{ok.disabled=true;for(const [id] of matches)await removeRow(id);hideConfirm();log("Removed "+matches.length+" cage"+(matches.length==1?"":"s")+".","ok")};row.appendChild(ok)}
  const no=document.createElement("button");no.textContent=matches.length?"Cancel":"Close";no.onclick=hideConfirm;row.appendChild(no);
  c.appendChild(row);c.style.display="block";
}
async function handleRemove(files){
  const sample=await getSample();
  if(!sample){log("Reading photos needs Claude, which is unavailable in this view.","err");return}
  let lim={};try{lim=await sample.limits()}catch(e){}
  if(lim&&lim.images===false){log("Image reading is not enabled for this page.","err");return}
  const found=new Map(),unmatched=[];
  for(const f of files){
    if(!f.type.startsWith("image/")){log(f.name+": not an image, skipped.","err");continue}
    const line=log("Reading "+f.name+"…");
    try{
      const blob=await shrink(f);
      const res=await sample(RM_PROMPT,{images:[blob],cache:false});
      let t=(res.text||"").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
      const a=t.indexOf("["),b=t.lastIndexOf("]");if(a<0||b<0)throw new Error("no IDs returned");
      const ids=JSON.parse(t.slice(a,b+1)).map(x=>String(x).trim()).filter(Boolean);
      let hit=0;
      for(const cid of ids){
        const m=[...rows.entries()].find(([,r])=>String(r.cage_id||"").toUpperCase()===cid.toUpperCase());
        if(m){found.set(m[0],m[1].cage_id);hit++}else if(!unmatched.includes(cid))unmatched.push(cid);
      }
      line.className="ok";line.textContent=f.name+": found "+ids.length+" ID"+(ids.length==1?"":"s")+", "+hit+" in the table.";
    }catch(e){line.className="err";line.textContent=f.name+": could not read ("+(e.message||e.code||"error")+").";}
  }
  if(found.size||unmatched.length)showConfirm([...found.entries()],unmatched);
}

function addSub(){return COLL==="breeders"?"Drop a photo of the new mating card. If it lists MOC: and FOC: cage IDs, one male and one female are split out of those colony cages.":"Several photos at once is fine. A photo with two cards adds two rows."}

async function handle(files){
  if(!canWrite){log("You have view-only access, so you can't change rows.","err");return}
  if(mode==="rm")return handleRemove(files);
  if(mode==="gt")return handleGenotype(files);
  const sample=await getSample();
  if(!sample){log("Reading photos needs Claude, which is unavailable in this view.","err");return}
  let lim={};try{lim=await sample.limits()}catch(e){}
  if(lim&&lim.images===false){log("Image reading is not enabled for this page.","err");return}
  const imgs=files.filter(f=>f.type.startsWith("image/"));
  // One room / rack / column for the whole batch (optional; Skip leaves them blank).
  const loc=imgs.length?await askLocation(imgs.length==1?"Cages read from "+imgs[0].name+".":"The "+imgs.length+" photos you dropped are one batch, so every cage read from them goes to the same place."):{room:"",rack:"",column:""};
  for(const f of files){
    if(!f.type.startsWith("image/")){log(f.name+": not an image, skipped.","err");continue}
    const line=log("Reading "+f.name+"…");
    try{
      const blob=await shrink(f);
      const res=await sample(COLL==="breeders"?BREEDER_PROMPT:PROMPT,{images:[blob],cache:false});
      let t=(res.text||"").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
      const a=t.indexOf("["),b=t.lastIndexOf("]");if(a<0||b<0)throw new Error("no data returned");
      const arr=JSON.parse(t.slice(a,b+1));let added=0,updated=0;
      line.className="ok";line.textContent=f.name+": read "+arr.length+" card"+(arr.length==1?"":"s")+".";
      for(const o of arr){
        if(COLL==="breeders"&&(String(o.moc||"").trim()||String(o.foc||"").trim())){
          const r=await breederDialog({...o,room:loc.room,rack:loc.rack,column:loc.column},f.name);log(r.text,r.cls);continue;       // MOC/FOC on the card: split animals out of the colony cages
        }
        const rec={};BASE_COLS.forEach(([k])=>{if(k!=="age")rec[k]=String(o[k]??"")});rec.source=f.name;if(COLL==="breeders"){rec.start=String(o.start??"").trim();rec.male_dob=String(o.male_dob??"").trim();rec.female_dob=String(o.female_dob??"").trim();rec.male_genotype=String(o.male_genotype??"").trim();rec.female_genotype=String(o.female_genotype??"").trim()}
        for(const k of ["room","rack","column"])if(loc[k])rec[k]=loc[k];
        const isUp=await upsert(rec);isUp?updated++:added++;
        if(COLL==="breeders")await mirrorToColony(rec);
      }
      if(added||updated){line.textContent=f.name+": "+added+" added"+(updated?", "+updated+" updated (same cage ID)":"")+"."}
    }catch(e){line.className="err";line.textContent=f.name+": could not read ("+(e.message||e.code||"error")+").";}
  }
}

const drop=$("drop"),fi=$("file");
drop.onclick=()=>{if(canWrite)fi.click()};
drop.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();if(canWrite)fi.click()}};
fi.onchange=()=>{const f=[...fi.files];fi.value="";if(f.length)handle(f)};
["dragenter","dragover"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add("over")}));
["dragleave","drop"].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove("over")}));
drop.addEventListener("drop",e=>{const f=[...e.dataTransfer.files];if(f.length)handle(f)});
document.addEventListener("paste",e=>{const f=[...(e.clipboardData?.files||[])];if(f.length)handle(f)});

$("addRow").onclick=addBlank;
$("clear").onclick=()=>{
  const b=$("clear");
  if(b.dataset.arm){delete b.dataset.arm;b.textContent="Clear all";[...rows.keys()].forEach(removeRow)}
  else{b.dataset.arm=1;b.textContent="Click again to delete for everyone";setTimeout(()=>{b.textContent="Clear all";delete b.dataset.arm},3000)}
};
