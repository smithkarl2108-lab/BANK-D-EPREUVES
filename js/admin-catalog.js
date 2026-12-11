/* Catalogue réel des documents, sans données de démonstration. */
"use strict";
(async()=>{
const root=document.getElementById("catalogRows");if(!root)return;
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;if(!cfg||!lib?.createClient)return;
const db=lib.createClient(cfg.url,cfg.publishableKey);
const search=document.getElementById("catalogSearch"),status=document.getElementById("catalogStatus"),count=document.getElementById("catalogCount");
let rows=[];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const typeLabel={sujet:"Sujet",corrige:"Corrigé",cours:"Cours",autre:"Autre"};
const statusLabel={pending:"En attente",published:"Publié",rejected:"Refusé",draft:"Brouillon"};
function render(){
 const q=(search.value||"").trim().toLocaleLowerCase("fr"),s=status.value;
 const visible=rows.filter(d=>(!s||d.status===s)&&[d.title,d.class_name,d.series_name,d.subject_name,d.uploader_name,typeLabel[d.document_type]].join(" ").toLocaleLowerCase("fr").includes(q));
 root.replaceChildren();
 if(!visible.length){const p=document.createElement("p");p.className="admin-catalog-empty";p.textContent=rows.length?"Aucun document ne correspond à ces filtres.":"Aucun document enregistré pour le moment.";root.append(p);}
 visible.forEach(d=>{
  const item=document.createElement("article");item.className="admin-catalog-row";
  const info=document.createElement("div"),title=document.createElement("div");title.className="admin-catalog-title";title.textContent=d.title||"Document sans titre";
  const meta=document.createElement("div");meta.className="admin-catalog-meta";meta.textContent=[d.class_name,d.series_name,d.subject_name,typeLabel[d.document_type],d.exam_year||"",d.uploader_name].filter(Boolean).join(" · ");
  info.append(title,meta);
  const actions=document.createElement("div");actions.className="admin-catalog-actions";
  const pill=document.createElement("span");pill.className="admin-status "+(d.status||"draft");pill.textContent=statusLabel[d.status]||d.status;actions.append(pill);
  (d.files||[]).forEach(file=>{const a=document.createElement("a");a.className="admin-file-link";a.href=file.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Ouvrir le fichier ↗";actions.append(a);});
  item.append(info,actions);root.append(item);
 });
 count.textContent=visible.length+" document(s) affiché(s) sur "+rows.length;
}
async function load(){
 root.textContent="Chargement des documents…";
 const {data,error}=await db.from("documents").select("id,title,document_type,status,exam_year,sequence_number,created_at,published_at,school_class_id,series_id,target_series_ids,subject_id,uploader_id,school_classes(name),series(name),subjects(name),document_files(id,storage_path,original_name,bucket_id)").order("created_at",{ascending:false}).limit(500);
 if(error){root.textContent="Impossible de charger le catalogue : "+error.message;count.textContent="";return;}
 const ids=[...new Set((data||[]).map(x=>x.uploader_id).filter(Boolean))];
 const targetSeriesIds=[...new Set((data||[]).flatMap(x=>x.target_series_ids|| (x.series_id?[x.series_id]:[])))];
 const seriesResult=targetSeriesIds.length?await db.from("series").select("id,name").in("id",targetSeriesIds):{data:[],error:null};
 const seriesNames=new Map((seriesResult.data||[]).map(x=>[x.id,x.name]));
 const profiles=ids.length?await db.from("profiles").select("id,display_name,username").in("id",ids):{data:[],error:null};
 const byId=new Map((profiles.data||[]).map(p=>[p.id,p]));
 rows=await Promise.all((data||[]).map(async d=>{
  const files=await Promise.all((d.document_files||[]).map(async f=>{const signed=await db.storage.from(f.bucket_id||"documents").createSignedUrl(f.storage_path,3600);return signed.error?null:{name:f.original_name,url:signed.data?.signedUrl};}));
  const uploader=byId.get(d.uploader_id);
  return {...d,class_name:d.school_classes?.name||"Classe non précisée",series_name:(d.target_series_ids?.length?d.target_series_ids.map(id=>seriesNames.get(id)).filter(Boolean):[d.series?.name]).filter(Boolean).join(", "),subject_name:d.subjects?.name||"Matière non précisée",uploader_name:uploader?.display_name||uploader?.username||"Utilisateur",files:files.filter(Boolean)};
 }));
 render();
}
search.addEventListener("input",render);status.addEventListener("change",render);
document.getElementById("catalogRefresh")?.addEventListener("click",load);
await load();
})();