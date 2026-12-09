// Ask where the cages from an uploaded photo are: room, rack and column. The prompt can be skipped.
// Resolves {room, rack, column}; every value is "" when skipped (or when the window is closed).
function askLocation(intro){
  return new Promise(resolve=>{
    const modal=$("splitModal");modal.textContent="";modal.style.display="flex";
    const none={room:"",rack:"",column:""};
    let done=false;
    const finish=v=>{if(done)return;done=true;splitResolve=null;modal.style.display="none";modal.textContent="";resolve(v)};
    splitResolve=()=>finish(none);                         // Escape or a click outside counts as skip
    modal.onclick=e=>{if(e.target===modal)closeSplit()};
    const box=document.createElement("div");box.className="box";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");modal.appendChild(box);
    const h=document.createElement("h2");h.textContent="Where are these cages?";box.appendChild(h);
    const p=document.createElement("p");p.className="mute";p.textContent=intro+" Choose the room, rack and column, or skip and fill them in later.";box.appendChild(p);
    const three=document.createElement("div");three.className="three";const sels={};
    [["room","Room Location"],["rack","Rack Number"],["column","Column"]].forEach(([k,l])=>{
      const s=document.createElement("select");s.dataset.k=k;fillOptions(s,"");sels[k]=s;three.appendChild(fld(l,s))});
    box.appendChild(three);
    const row=document.createElement("div");row.className="row";
    const ok=document.createElement("button");ok.className="primary";ok.textContent="Apply";
    const sk=document.createElement("button");sk.textContent="Skip";
    ok.onclick=()=>finish({room:sels.room.value,rack:sels.rack.value,column:sels.column.value});
    sk.onclick=()=>finish(none);
    row.appendChild(ok);row.appendChild(sk);box.appendChild(row);ok.focus();
  });
}
