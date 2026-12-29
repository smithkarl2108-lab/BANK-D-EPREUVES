/* Validation des épreuves par administrateur ou utilisateur délégué. */
"use strict";
(async()=>{
const panel=document.getElementById("adminDocumentsPanel");if(!panel)return;
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;if(!cfg||!lib?.createClient)return;
const db=lib.createClient(cfg.url,cfg.publishableKey),endpoint=cfg.url+"/functions/v1/account";
const {data:{session}}=await db.auth.getSession();if(!session)return;
const {data:profile}=await db.from("profiles").select("role,is_active").eq("id",session.user.id).single();if(!profile?.is_active)return;
let allowed=profile.role==="admin";
if(!allowed){const {data:p}=await db.from("user_permissions").select("permission").eq("user_id",session.user.id).eq("permission","review_documents").maybeSingle();allowed=!!p;}
if(!allowed)return;panel.hidden=false;
const list=document.getElementById("pendingDocuments"),stats=document.getElementById("adminDocumentStats");
async function api(action,extra={}){const {data:{session:s}}=await db.auth.getSession();if(!s)throw Error("Session expirée. Reconnecte-toi.");const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",apikey:cfg.publishableKey,Authorization:"Bearer "+s.access_token},body:JSON.stringify({action,...extra})});const out=await res.json().catch(()=>({}));if(!res.ok)throw Error(out.error||"Action impossible.");return out;}
function stat(value,label){const el=document.createElement("div");el.className="admin-stat";const n=document.createElement("strong");n.textContent=String(value??0);const t=document.createElement("span");t.textContent=label;el.append(n,t);return el;}
function line(text){const p=document.createElement("p");p.textContent=text;return p;}
function dateLabel(value){if(!value)return "Date inconnue";const d=new Date(value);return Number.isNaN(d.getTime())?"Date inconnue":d.toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"});}
async function decide(doc,decision,buttons){
let reviewNote="";
if(decision==="reject"){reviewNote=window.prompt("Indique le motif du refus (obligatoire) :")||"";reviewNote=reviewNote.trim();if(reviewNote.length<3){if(reviewNote)alert("Le motif doit contenir au moins 3 caractères.");return;}}
buttons.forEach(b=>b.disabled=true);
try{await api("admin-review-document",{documentId:doc.id,decision,reviewNote});await load();}
catch(e){buttons.forEach(b=>b.disabled=false);alert(e.message);}
}
async function load(){
list.textContent="Chargement des épreuves en attente…";
try{
const {documents=[]}=await api("admin-pending-documents");
stats.replaceChildren(stat(documents.length,"En attente de décision"));
const pendingCountLabel=document.getElementById("pendingCountLabel");if(pendingCountLabel)pendingCountLabel.textContent=documents.length+" en attente";
const pendingBadge=document.getElementById("pendingBadge");if(pendingBadge)pendingBadge.textContent=String(documents.length);
if(!documents.length){list.textContent="Aucune épreuve en attente.";return;}
list.replaceChildren();
documents.forEach(doc=>{
const card=document.createElement("article");card.className="pending-document";
const title=document.createElement("h3");title.textContent=doc.title||"Épreuve sans titre";
const type=({sujet:"Sujet",corrige:"Corrigé",cours:"Cours",autre:"Autre"})[doc.document_type]||"Document";
const classNames=[doc.class_offerings?.display_name||doc.school_classes?.name,...(doc.document_classes||[]).map(x=>x.school_classes?.name)].filter(Boolean);
const uniqueClasses=[...new Set(classNames)];
const category=({officiel:"Examen officiel",blanc:"Examen blanc",entrainement:"Entraînement / révision",autre:"Autre"})[doc.exam_category]||"Entraînement / révision";
const meta=line([type,category,doc.exam_category==="autre"?doc.exam_category_label:"",uniqueClasses.join(", "),(doc.series_names||[doc.series?.name]).filter(Boolean).join(", "),doc.subjects?.name,doc.exam_year,doc.sequence_number?"Séquence "+doc.sequence_number:"",doc.sequence_label].filter(Boolean).join(" · "));
const uploader=doc.profiles?.display_name||doc.profiles?.username||"Utilisateur inconnu";
const byline=line("Déposé par "+uploader+(doc.profiles?.username?" (@"+doc.profiles.username+")":"")+" · "+dateLabel(doc.created_at));
const desc=line(doc.description||"Aucune description.");
const fileline=document.createElement("div");fileline.className="pending-document-files";
(doc.document_files||[]).forEach(file=>{const p=document.createElement("p");const label=file.file_role==="corrige"?"Corrigé":"Sujet";if(file.url){const a=document.createElement("a");a.href=file.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Ouvrir le "+label.toLowerCase()+" : "+(file.original_name||"consulter");p.append(a);}else p.textContent=label+" : fichier indisponible";fileline.append(p);});
if(!doc.document_files?.length)fileline.textContent="Aucun fichier associé à cette épreuve.";
const actions=document.createElement("div");actions.className="pending-document-actions";const buttons=[];
for(const [decision,label] of [["publish","Publier"],["reject","Refuser"]]){const b=document.createElement("button");b.type="button";b.className=decision==="publish"?"document-approve":"document-reject";b.textContent=label;b.onclick=()=>decide(doc,decision,buttons);buttons.push(b);actions.append(b);}
card.append(title,meta,byline,desc,fileline,actions);list.append(card);
});
}catch(e){list.textContent="Erreur de chargement : "+e.message;}
}
document.getElementById("pendingRefresh")?.addEventListener("click",load);
document.addEventListener("click",event=>{if(event.target.closest('[data-view="docs"]'))setTimeout(load,80);});
window.addEventListener("bank:documents-updated",load);
await load();
})();
