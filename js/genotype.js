// Genotype colors (whole-row tint) and the color legend.
// Genotype colors: same genotype (ignoring notes in parentheses and case) always gets the same color for every viewer.
const GENO_HUES=[210,25,140,120,50,0,175,320,95,195,70,350]; // no purples here: purple is reserved for Esr1-Cre
const GENO_FIXED={"esr1-cre":[270,65,72]};                    // genotype (lowercase) -> [hue, saturation %, lightness %]
function genoKey(v){return String(v||"").replace(/\s*\(.*$/,"").trim().toLowerCase()}
function genoCss(v,a){
  const k=genoKey(v);if(!k)return "";
  const f=GENO_FIXED[k];if(f)return "hsl("+f[0]+" "+f[1]+"% "+f[2]+"% / "+a+")";
  let h=5381;for(const c of k)h=((h*33)^c.charCodeAt(0))>>>0;
  return "hsl("+GENO_HUES[h%GENO_HUES.length]+" 70% 55% / "+a+")";
}
function paintGeno(inp,v){ // tints the whole row, not just the genotype cell
  const tr=inp.closest("tr");inp.style.backgroundColor="";
  if(tr)tr.style.backgroundColor=genoCss(v,GENO_FIXED[genoKey(v)]?.40:.28)}
function renderLegend(){
  const el=$("legend");el.textContent="";const seen=new Map();
  for(const r of rows.values()){const k=genoKey(r.genotype);if(k&&!seen.has(k))seen.set(k,String(r.genotype).replace(/\s*\(.*$/,"").trim())}
  [...seen.entries()].sort((a,b)=>a[0]<b[0]?-1:1).forEach(([k,label])=>{
    const s=document.createElement("span");s.className="chip";
    const d=document.createElement("i");d.style.backgroundColor=genoCss(k,GENO_FIXED[k]?.80:.55);
    s.appendChild(d);s.appendChild(document.createTextNode(label));el.appendChild(s)});
}
