// Excel and CSV downloads.
// ---------- export ----------
function ordered(){return sortedIds([...rows.values()].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)).map(r=>[null,r])).map(x=>x[1])}
function aoa(){if(COLL==="overview")return overviewAoa();return [COLS.map(c=>c[1])].concat(ordered().map(r=>COLS.map(([k])=>calcVal(r,k))))}
async function dl(name,data){
  try{const d=await claude.use("downloads");if(!d){log("Downloads are unavailable in this view.","err");return}
    await d.save({filename:name,data});}catch(e){if(e&&e.code!=="declined")log("Download failed: "+(e.message||e.code),"err")}
}
$("dlX").onclick=()=>{
  if(!window.XLSX){log("Excel export library did not load. Use .csv.","err");return}
  const ws=XLSX.utils.aoa_to_sheet(aoa());ws["!cols"]=(COLL==="overview"?[["contact"],["mice"],["cages"],["breeders"],["litters"]]:COLS).map(([k])=>({wch:({weaned_cages:24,mice:10,cages:10,breeders:10,litters:10,cage_id:14,breeder:14,litter:10,status:24,contact:22,moc:14,foc:14,lineage:40,parents:36,pair_geno:36,arc_type:10,label:24,arc_on:14,start:12,set_weeks:12,since_litter:14,litter_count:10,male_genotype:24,female_genotype:24,sex_num:10,strain:10,dob:12,wean:12,age:12,location:12,room:14,rack:12,column:10,protocol:10,genotype:30,animals:34,tbg:10,source:18})[k]||14}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,COLL==="overview"?"Overview":COLL==="archive"?"Archive":COLL==="litters"?"New Litters":COLL==="breeders"?"Matings":"Cage IDs");
  dl((COLL==="overview"?"overview":COLL==="archive"?"archive":COLL==="litters"?"new_litters":COLL==="breeders"?"matings":"cage_ids")+".xlsx",XLSX.write(wb,{type:"array",bookType:"xlsx"}));
};
$("dlC").onclick=()=>{
  const q=v=>/[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;
  dl((COLL==="overview"?"overview":COLL==="archive"?"archive":COLL==="litters"?"new_litters":COLL==="breeders"?"matings":"cage_ids")+".csv",aoa().map(r=>r.map(q).join(",")).join("\n"));
};
