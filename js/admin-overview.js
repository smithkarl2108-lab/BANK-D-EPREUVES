/* Indicateurs et derniers dépôts issus des données réelles Supabase. */
"use strict";
(async()=>{
const target=document.getElementById("overviewKpis");if(!target)return;
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;if(!cfg||!lib?.createClient)return;
const db=lib.createClient(cfg.url,cfg.publishableKey);
const box=document.getElementById("overviewPending");
function kpi(label,value,note){return '<article class="admin-kpi"><span>'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></article>';}
async function load(){
 target.innerHTML='<article class="admin-kpi"><span>Chargement</span><strong>…</strong><small>Lecture des données</small></article>';
 const results=await Promise.all([
  db.from("profiles").select("id",{count:"exact",head:true}),
  db.from("documents").select("id",{count:"exact",head:true}),
  db.from("documents").select("id",{count:"exact",head:true}).eq("status","pending"),
  db.from("documents").select("id",{count:"exact",head:true}).eq("status","published")
 ]);
 const failed=results.find(r=>r.error);
 if(failed){target.innerHTML=kpi("Statistiques","—","Lecture indisponible");box.textContent="Impossible de récupérer les dernières épreuves.";return;}
 const [users,docs,pending,published]=results;
 target.innerHTML=kpi("Comptes inscrits",users.count??0,"Comptes enregistrés")
  +kpi("Documents",docs.count??0,"Tous les statuts")
  +kpi("À valider",pending.count??0,"Dépôts en attente")
  +kpi("Documents publiés",published.count??0,"Disponibles dans la bibliothèque");
 const {data,error}=await db.from("documents").select("id,title,document_type,created_at,school_classes(name),subjects(name)").eq("status","pending").order("created_at",{ascending:false}).limit(4);
 box.replaceChildren();
 if(error){box.textContent="Impossible de charger les derniers dépôts.";return;}
 if(!data?.length){box.textContent="Aucune épreuve en attente de validation.";return;}
 data.forEach(d=>{
  const row=document.createElement("div");row.className="admin-overview-item";
  const title=document.createElement("strong");title.textContent=d.title||"Document sans titre";
  const meta=document.createElement("small");meta.textContent=[d.school_classes?.name,d.subjects?.name,new Date(d.created_at).toLocaleDateString("fr-FR")].filter(Boolean).join(" · ");
  row.append(title,meta);box.append(row);
 });
 const badge=document.getElementById("pendingBadge");if(badge)badge.textContent=String(pending.count??0);
 const pendingLabel=document.getElementById("pendingCountLabel");if(pendingLabel)pendingLabel.textContent=(pending.count??0)+" en attente";
}
document.getElementById("adminRefresh")?.addEventListener("click",load);
await load();
})();