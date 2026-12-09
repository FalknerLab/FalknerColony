// Turns OCR output (text boxes with positions) into cage card fields. No AI service involved: plain rules.
// Input: boxes = [{text, x, y, w, h}] (pixels, any consistent scale). Output: array of card objects shaped like
// the JSON the Claude reader returns (cage_id, sex_num, strain, dob, wean, location, protocol, contact, genotype,
// animals, tbg, and for matings moc, foc, male_genotype, female_genotype, male_dob, female_dob, start).
const LABELS=["Protocol","PI","Cage id","Cage Type","Contact","Sex and #","Phone","Species","Date rec'd","Strain","Source","Wean date","Genotype","DOB","Trans strain","Age rec'd","Notes","Location","Return to Lab","Deactivation date","Per Diem type","Order #","Size rec'd","Retain body","Cage Type"];
const normId=s=>{const m=String(s||"").match(/(\d{4,10})/);return m?"C"+m[1].replace(/^0+(?=\d)/,"").padStart(8,"0"):""};
const fixDigits=s=>String(s||"").replace(/[Oo]/g,"0").replace(/[Il|]/g,"1");
const clean=s=>String(s||"").replace(/\s+/g," ").trim();

// Group boxes into text rows (by vertical centre), left to right inside a row.
function boxesToRows(boxes){
  const b=boxes.filter(x=>clean(x.text)).map(x=>({...x,cy:x.y+x.h/2})).sort((p,q)=>p.cy-q.cy);
  if(!b.length)return [];
  const hs=b.map(x=>x.h).sort((p,q)=>p-q),med=hs[Math.floor(hs.length/2)]||10;
  const rows=[];
  for(const x of b){
    const r=rows[rows.length-1];
    if(r&&Math.abs(x.cy-r.cy)<0.6*med){r.items.push(x);r.cy=r.items.reduce((s,i)=>s+i.cy,0)/r.items.length}
    else rows.push({cy:x.cy,items:[x]});
  }
  return rows.map(r=>({cy:r.cy,text:clean(r.items.sort((p,q)=>p.x-q.x).map(i=>i.text).join(" "))}));
}
// The text after one label, up to the next label on the same row.
function after(row,label){
  const alt=LABELS.filter(l=>l.toLowerCase()!==label.toLowerCase()).map(l=>l.replace(/[.*+?^${}()|[\]\\#]/g,"\\$&")).join("|");
  const re=new RegExp(label.replace(/[.*+?^${}()|[\]\\#]/g,"\\$&").replace(/ /g,"\\s*")+"\\s*:?\\s*(.*?)(?=\\s(?:"+alt+")\\s*:|$)","i");
  const m=row.match(re);return m?clean(m[1]):"";
}
function parseDateLike(s){const m=String(s||"").match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/);return m?m[1]+"/"+m[2]+"/"+m[3]:""}
function sexNum(s){const t=fixDigits(String(s||"")).toUpperCase();const parts=[...t.matchAll(/(\d+)\s*([MF])\b/g)].map(m=>m[1]+m[2]);return parts.join(" ")}
function animalsFrom(text){
  const out=[];const seen=new Set();
  for(const m of String(text||"").matchAll(/\b([LRB]\d?)\s*[:=]?\s*(\+\s*\/\s*[+\-]|[+\-]\s*\/\s*[+\-]|WT)/gi)){
    const id=m[1].toUpperCase();if(seen.has(id))continue;seen.add(id);out.push(id+" "+m[2].replace(/\s+/g,"").toUpperCase().replace("WT","WT"));
  }
  return out.join("; ");
}
// Split rows into cards: a new card starts at a white card's "Protocol:" row or a blue card's "Cage #" / "Investigator" row.
function splitCards(rows){
  const starts=r=>/^(pi|protocol)\s*:/i.test(r.text)||/\bprotocol\s*:\s*\d/i.test(r.text)||/\binvestigator\b/i.test(r.text)||/\bcage\s*#/i.test(r.text);
  const cards=[];let cur=null;
  for(const r of rows){
    if(starts(r)&&(!cur||cur.rows.some(x=>!starts(x))&&!(/\bcage\s*#/i.test(r.text)&&cur.blue&&!cur.sawCage))){
      if(!(cur&&cur.rows.length<2&&starts(cur.rows[0])))cur={rows:[],blue:false,sawCage:false},cards.push(cur);
    }
    if(!cur){cur={rows:[],blue:false,sawCage:false};cards.push(cur)}
    if(/\binvestigator\b|\bcage\s*#/i.test(r.text))cur.blue=true;
    if(/\bcage\s*#/i.test(r.text))cur.sawCage=true;
    cur.rows.push(r);
  }
  return cards;
}
function parseWhite(rows){
  const all=rows.map(r=>r.text);
  const row=re=>all.find(t=>re.test(t))||"";
  const card={cage_id:"",sex_num:"",strain:"",dob:"",wean:"",location:"",protocol:"",contact:"",genotype:"",animals:"",tbg:"",moc:"",foc:"",male_genotype:"",female_genotype:"",male_dob:"",female_dob:"",start:""};
  const idRow=row(/cage\s*id/i);let m=idRow.match(/cage\s*id\s*:?\s*C?([0-9OoIl]{5,10})/i);card.cage_id=m?normId(fixDigits(m[1])):"";
  card.protocol=fixDigits(after(row(/protocol/i),"Protocol")).replace(/\D/g,"").slice(0,6);
  card.contact=after(row(/contact\s*:/i),"Contact").replace(/\b(\w)(\w*)/g,(_,a,b)=>a.toUpperCase()+b.toLowerCase());
  card.sex_num=sexNum(after(row(/sex\s*and/i),"Sex and #"));
  card.strain=after(row(/(^|\s)strain\s*:/i),"Strain");
  card.location=after(row(/location\s*:/i),"Location");
  // handwritten M: / F: lines for wean date, DOB and genotype (the card has one printed label and two handwritten lines)
  const wd=all.findIndex(t=>/wean\s*date/i.test(t));
  const dobRow=all.findIndex(t=>/\bDOB\b/.test(t)&&!/^[FM]\s*:/i.test(t));
  const mdob=(all.join("\n").match(/\bM\s*:\s*(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{2,4})/i)||[])[1];
  const fdob=(all.join("\n").match(/\bF\s*:\s*(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{2,4})/i)||[])[1];
  card.male_dob=mdob?parseDateLike(mdob):"";card.female_dob=fdob?parseDateLike(fdob):"";
  card.wean=wd>=0?clean(after(all[wd],"Wean date")):"";
  card.dob=card.male_dob||card.female_dob?("M: "+card.male_dob+", F: "+card.female_dob):(dobRow>=0?parseDateLike(after(all[dobRow],"DOB")):"");
  const gRow=all.findIndex(t=>/genotype\s*:/i.test(t)),tRow=all.findIndex(t=>/trans\s*strain/i.test(t));
  const gm=gRow>=0?after(all[gRow],"Genotype"):"",gf=tRow>=0?after(all[tRow],"Trans strain"):"";
  const gM=(gm.match(/\bM\s*:\s*(.*)$/i)||[])[1],gF=(gf.match(/\bF\s*:\s*(.*)$/i)||[])[1]||(gm.match(/\bF\s*:\s*(.*)$/i)||[])[1];
  card.male_genotype=clean(gM||"");card.female_genotype=clean(gF||"");
  card.genotype=gM||gF?"":gm;
  const j=all.join("\n");
  m=j.match(/\bm[o0]c\s*:?\s*([0-9OoIl]{5,10})/i);card.moc=m?normId(fixDigits(m[1])):"";
  m=j.match(/\bf[o0]c\s*:?\s*([0-9OoIl]{5,10})/i);card.foc=m?normId(fixDigits(m[1])):"";
  card.animals=animalsFrom(j);
  card.tbg="";
  return card;
}
function parseBlue(rows){
  const all=rows.map(r=>r.text);
  const card={cage_id:"",contact:"",male_genotype:"",female_genotype:"",male_dob:"",female_dob:"",start:"",strain:""};
  for(let i=0;i<all.length;i++){
    const t=all[i];let m;
    if((m=t.match(/cage\s*#\s*:?\s*([0-9OoIl]{4,10})/i)))card.cage_id=normId(fixDigits(m[1]));
    if((m=t.match(/investigator\s*:?\s*(.*?)(?=\s*case\s*#|$)/i)))card.contact=clean(m[1]).replace(/@.*$/,"").trim().replace(/\b(\w)(\w*)/g,(_,a,b)=>a.toUpperCase()+b.toLowerCase());
    if((m=t.match(/^\s*([FM])\s*:\s*strain\s*:?\s*(.*?)\s*DOB\s*:?\s*(\S*)\s*(?:ID\s*#?\s*:?\s*(\S*))?/i))){
      const sex=m[1].toUpperCase();let st=clean(m[2]);
      const next=all[i+1]||"";                                   // a wrapped second handwriting line such as "-/-)"
      if(next&&!/^(start|plug|[FM]\s*:)/i.test(next)&&/[-+]\s*\/\s*[-+]/.test(next)&&next.length<24)st=clean(st+" "+next.replace(/[()]/g,"").trim());
      st=st.replace(/^\(|\)$/g,"");
      if(sex==="M"){card.male_genotype=st;card.male_dob=parseDateLike(m[3])}else{card.female_genotype=st;card.female_dob=parseDateLike(m[3])}
    }
    if((m=t.match(/\bstart\s*:\s*(.*)$/i))){const d=parseDateLike(m[1]);card.start=d}
  }
  return card;
}
// Main entry: boxes -> cards. A blue card and a white card with the same cage number become one mating record.
function parseGroup(boxes){
  const rows=boxesToRows(boxes);
  const groups=splitCards(rows).filter(g=>g.rows.length>=2);
  const blues=[],whites=[];
  for(const g of groups){(g.blue?blues:whites).push(g.blue?parseBlue(g.rows):parseWhite(g.rows))}
  const out=[];
  for(const w of whites){
    const bi=blues.findIndex(b=>b.cage_id&&b.cage_id===w.cage_id);
    if(bi>=0){const b=blues.splice(bi,1)[0];
      out.push({...w,contact:w.contact||b.contact,male_genotype:b.male_genotype||w.male_genotype,female_genotype:b.female_genotype||w.female_genotype,
        male_dob:b.male_dob||w.male_dob,female_dob:b.female_dob||w.female_dob,start:b.start||w.start});
    }else out.push(w);
  }
  for(const b of blues)out.push({cage_id:b.cage_id,sex_num:"1M 1F",contact:b.contact,male_genotype:b.male_genotype,female_genotype:b.female_genotype,male_dob:b.male_dob,female_dob:b.female_dob,start:b.start,moc:"",foc:"",strain:"",dob:"",wean:"",location:"",protocol:"",genotype:"",animals:"",tbg:""});
  return out.filter(c=>c.cage_id);
}

// Several cards in one photo: find each card's anchor (its printed Cage ID, or the blue card's "Investigator"), assign every
// word to the nearest card, then read each card on its own. Cards are assumed to lie roughly in a grid.
function clusterAnchors(vals,tol){const v=[...vals].sort((a,b)=>a-b),out=[];for(const x of v){if(out.length&&x-out[out.length-1].max<=tol){const c=out[out.length-1];c.max=x;c.n++}else out.push({min:x,max:x,n:1})}return out.length}
function parseCardBoxes(boxes){
  const idRe=/^(C0\d{6,8}|0{2,}\d{5,8})$/;
  const anchors=[];
  boxes.forEach((b,i)=>{
    const t=b.text.replace(/\s/g,"");
    if(idRe.test(t))anchors.push({x:b.x,y:b.y,kind:"w"});
    else if(/^investigator/i.test(t))anchors.push({x:b.x,y:b.y,kind:"b"});
  });
  if(anchors.length<2)return parseGroup(boxes);
  const W=Math.max(...boxes.map(b=>b.x+b.w)),H=Math.max(...boxes.map(b=>b.y+b.h));
  const nc=clusterAnchors(anchors.map(a=>a.x),0.08*W),nr=clusterAnchors(anchors.map(a=>a.y),0.05*H);
  const Wc=W/Math.max(1,nc),Hc=H/Math.max(1,nr);
  anchors.forEach(a=>{a.cx=a.kind==="w"?a.x+0.3*Wc:a.x+0.4*Wc;a.cy=a.kind==="w"?a.y+0.3*Hc:a.y+0.3*Hc;a.boxes=[]});
  for(const b of boxes){
    const bx=b.x+b.w/2,by=b.y+b.h/2;let best=null,bd=1e18;
    for(const a of anchors){const d=((bx-a.cx)/Wc)**2+((by-a.cy)/Hc)**2;if(d<bd){bd=d;best=a}}
    best.boxes.push(b);
  }
  const all=[];
  for(const a of anchors)all.push(...parseGroup(a.boxes));
  // a blue and a white card with the same number are merged by parseGroup only inside one group, so merge across groups here
  const out=[];
  for(const c of all){
    const k=out.findIndex(o=>o.cage_id===c.cage_id);
    if(k<0)out.push(c);else{const o=out[k];for(const f in c)if(!o[f]&&c[f])o[f]=c[f]}
  }
  return out;
}
if(typeof module!=="undefined")module.exports={boxesToRows,parseCardBoxes,parseWhite,parseBlue,normId};
