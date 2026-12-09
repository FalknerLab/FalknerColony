// Photo reading through a free cloud OCR service. Two are supported and the key you paste decides which is used:
//  - OCR.space (key looks like K1234...; free, no card; 1 MB per image, 25,000 requests a month)
//  - Google Cloud Vision (key starts AIza; first 1,000 images a month free; needs billing enabled)
// The key is kept in this browser (localStorage) and asked for once.
function ocrKey(){
  let k="";try{k=localStorage.getItem("ocr_key")||""}catch(e){}
  if(!k){k=(window.prompt("Paste your OCR API key (OCR.space or Google Cloud Vision). It is stored only in this browser.")||"").trim();
    if(k){try{localStorage.setItem("ocr_key",k)}catch(e){}}}
  if(!k)throw new Error("no OCR API key");
  return k;
}
function forgetOcrKey(){try{localStorage.removeItem("ocr_key")}catch(e){}}
async function shrinkTo(blob,maxBytes,maxSide){
  if(blob.size<=maxBytes&&!maxSide)return blob;
  const bmp=await createImageBitmap(blob);
  for(const [max,q] of [[maxSide||2200,0.85],[1800,0.8],[1500,0.75],[1200,0.7],[1000,0.65]]){
    const sc=Math.min(1,max/Math.max(bmp.width,bmp.height));
    const c=document.createElement("canvas");c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);
    c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
    const b=await new Promise(r=>c.toBlob(r,"image/jpeg",q));
    if(b.size<=maxBytes)return b;
  }
  throw new Error("photo too large for the free OCR service");
}
async function ocrSpace(blob,key){
  const img=await shrinkTo(blob,1000000);
  const fd=new FormData();
  fd.append("apikey",key);fd.append("file",img,"card.jpg");
  fd.append("isOverlayRequired","true");fd.append("OCREngine","2");fd.append("scale","true");fd.append("detectOrientation","true");
  let j;
  try{const r=await fetch("https://api.ocr.space/parse/image",{method:"POST",body:fd});j=await r.json()}
  catch(e){throw new Error("could not reach OCR.space ("+(e.message||"network")+")")}
  if(j.IsErroredOnProcessing){
    const m=[].concat(j.ErrorMessage||"OCR failed").join(" ");
    if(/key/i.test(m))forgetOcrKey();
    throw new Error(m);
  }
  const out=[];
  for(const pr of j.ParsedResults||[])for(const ln of (pr.TextOverlay&&pr.TextOverlay.Lines)||[])for(const w of ln.Words||[]){
    const t=String(w.WordText||"").trim();if(t)out.push({text:t,x:+w.Left,y:+w.Top,w:+w.Width,h:+w.Height});
  }
  return out;
}
async function googleVision(blob,key){
  const img=await shrinkTo(blob,9000000,2200);
  const content=await new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(",")[1]);fr.onerror=rej;fr.readAsDataURL(img)});
  let j;
  try{
    const r=await fetch("https://vision.googleapis.com/v1/images:annotate?key="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({requests:[{image:{content},features:[{type:"DOCUMENT_TEXT_DETECTION"}],imageContext:{languageHints:["en"]}}]})});
    j=await r.json();
  }catch(e){throw new Error("could not reach Google Cloud Vision ("+(e.message||"network")+")")}
  if(j.error){if(/API key|permission|denied|billing/i.test(j.error.message||""))forgetOcrKey();throw new Error(j.error.message||"OCR failed")}
  const res=(j.responses||[])[0]||{};
  if(res.error)throw new Error(res.error.message||"OCR failed");
  const out=[];
  for(const pg of (res.fullTextAnnotation&&res.fullTextAnnotation.pages)||[])for(const bl of pg.blocks||[])for(const pa of bl.paragraphs||[])for(const w of pa.words||[]){
    const t=(w.symbols||[]).map(s=>s.text).join("").trim();
    const v=(w.boundingBox&&w.boundingBox.vertices)||[];if(!t||v.length<4)continue;
    const xs=v.map(p=>p.x||0),ys=v.map(p=>p.y||0),x=Math.min(...xs),y=Math.min(...ys);
    out.push({text:t,x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y});
  }
  return out;
}
// Photo (Blob) -> word boxes [{text,x,y,w,h}].
async function ocrBoxes(blob,status){
  const key=ocrKey();
  const google=/^AIza/.test(key);
  status&&status("Sending photo to "+(google?"Google Cloud Vision":"OCR.space")+"…");
  return google?googleVision(blob,key):ocrSpace(blob,key);
}
// Genotype charts: one result per line, cage ID plus genotype (and optionally an animal mark).
function parseGenotypeChart(boxes){
  const rows=typeof boxesToRows==="function"?boxesToRows(boxes):[];
  const out=[];
  for(const r of rows){
    const t=(Array.isArray(r)?r.map(b=>b.text).join(" "):r.text||"").trim();
    const cm=t.match(/\bC?0*(\d{5,9})\b/);
    const gm=t.match(/(\+|-|[A-Za-z0-9]+)\s*\/\s*(\+|-|[A-Za-z0-9]+)/g);
    if(!gm)continue;
    const am=t.replace(cm?cm[0]:"","").match(/\b(L2|R2|[LRB])\b/);
    out.push({cage_id:cm?normCageId("C"+cm[1]):"",animal:am?am[1]:"",genotype:gm[gm.length-1].replace(/\s+/g,"")});
  }
  return out;
}
// A stand-in for claude "sample": same call shape, answers from the cloud OCR service.
async function cloudSample(prompt,opts,status){
  const boxes=await ocrBoxes(opts.images[0],status);
  let data;
  if(prompt===RM_PROMPT)data=parseCardBoxes(boxes).map(c=>c.cage_id);
  else if(prompt===GT_PROMPT)data=parseGenotypeChart(boxes);
  else data=parseCardBoxes(boxes);
  return {text:JSON.stringify(data),boxes};
}
// Which reader to use: the cloud OCR service by default (independent of Anthropic); add ?reader=claude to the address to use Claude instead.
async function getSample(status){
  const want=(location.search.match(/reader=(\w+)/)||[])[1]||"ocr";
  if(want==="claude"&&typeof claude!=="undefined"){
    try{const s=await claude.use("sample");if(s)return s}catch(e){}
  }
  const fn=(p,o)=>cloudSample(p,o,status);
  fn.limits=async()=>({images:true});
  return fn;
}
