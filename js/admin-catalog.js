/* Catalogue administrateur : édition, remplacement des pièces et suppression. */
"use strict";
(async()=>{
const root=document.getElementById("catalogRows");if(!root)return;
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;if(!cfg||!lib?.createClient)return;
const db=lib.createClient(cfg.url,cfg.publishableKey);
const search=document.getElementById("catalogSearch"),status=document.getElementById("catalogStatus"),count=document.getElementById("catalogCount");
const activityRoot=document.getElementById("documentActivityRows"),activitySearch=document.getElementById("activitySearch");
let activityRows=[];
let rows=[],classes=[],series=[],subjects=[];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const typeLabel={sujet:"Sujet",corrige:"Corrigé",cours:"Cours",autre:"Autre"};
const statusLabel={pending:"En attente",published:"Publié",rejected:"Refusé",draft:"Brouillon"};
const fileRoleLabel={sujet:"Sujet",corrige:"Corrigé"};
const examCategoryLabel={officiel:"Examen officiel",blanc:"Examen blanc",entrainement:"Entraînement / révision",autre:"Autre"};
function render(){
 const q=(search.value||"").trim().toLocaleLowerCase("fr"),s=status.value;
 const visible=rows.filter(d=>(!s||d.status===s)&&[d.title,d.class_name,d.series_name,d.subject_name,d.uploader_name,typeLabel[d.document_type],examCategoryLabel[d.exam_category]].join(" ").toLocaleLowerCase("fr").includes(q));
 root.replaceChildren();
 if(!visible.length){const p=document.createElement("p");p.className="admin-catalog-empty";p.textContent=rows.length?"Aucun document ne correspond à ces filtres.":"Aucun document enregistré pour le moment.";root.append(p);}
 visible.forEach(d=>{
  const item=document.createElement("article");item.className="admin-catalog-row";
  const info=document.createElement("div"),title=document.createElement("div");title.className="admin-catalog-title";title.textContent=d.title||"Document sans titre";
  const meta=document.createElement("div");meta.className="admin-catalog-meta";
  const dateText=value=>{if(!value)return "";const dt=new Date(value);return Number.isNaN(dt.getTime())?"":dt.toLocaleDateString("fr-FR");};
  meta.textContent=[d.class_name,d.series_name,d.subject_name,typeLabel[d.document_type],d.exam_year||"",d.sequence_number?"Séquence "+d.sequence_number:"",d.sequence_label||"",examCategoryLabel[d.exam_category]||"",d.exam_category==="autre"?d.exam_category_label:"",d.uploader_name?"Déposé par "+d.uploader_name:"",d.reviewer_name?"Dernier responsable de validation : "+d.reviewer_name:"",d.published_at?"Publié le "+dateText(d.published_at):"",d.updated_at?"Mis à jour le "+dateText(d.updated_at):""].filter(Boolean).join(" · ");
  info.append(title,meta);
  const actions=document.createElement("div");actions.className="admin-catalog-actions";
  const pill=document.createElement("span");pill.className="admin-status "+(d.status||"draft");pill.textContent=statusLabel[d.status]||d.status;actions.append(pill);
  (d.files||[]).forEach(file=>{const a=document.createElement("a");a.className="admin-file-link";a.href=file.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=(fileRoleLabel[file.role]||"Fichier")+" ↗";actions.append(a);});
  const history=document.createElement("button");history.type="button";history.className="admin-catalog-action";history.textContent="Historique";history.onclick=()=>showHistory(d,history);
  const edit=document.createElement("button");edit.type="button";edit.className="admin-catalog-action";edit.textContent="✎ Modifier cette épreuve";edit.title="Modifier les informations ou remplacer les fichiers";edit.onclick=()=>openEditor(d);
  actions.append(history);
  if(d.status==="published"||d.status==="rejected"){
   const statusButton=document.createElement("button");statusButton.type="button";statusButton.className="admin-catalog-action";statusButton.textContent=d.status==="published"?"Retirer de la bibliothèque":"Remettre en attente";statusButton.onclick=()=>changeStatus(d,statusButton);actions.append(statusButton);
  }
  const del=document.createElement("button");del.type="button";del.className="admin-catalog-action danger";del.textContent="🗑 Supprimer cette épreuve";del.title="Supprimer définitivement cette épreuve et ses fichiers";del.onclick=()=>deleteDocument(d,del);
  actions.append(edit,del);item.append(info,actions);root.append(item);
 });
 count.textContent=visible.length+" document(s) affiché(s) sur "+rows.length;
}
async function api(action,extra={}){
 const {data:{session}}=await db.auth.getSession();if(!session)throw Error("Session expirée. Reconnecte-toi.");
 const res=await fetch(cfg.url+"/functions/v1/account",{method:"POST",headers:{"Content-Type":"application/json",apikey:cfg.publishableKey,Authorization:"Bearer "+session.access_token},body:JSON.stringify({action,...extra})});
 const out=await res.json().catch(()=>({}));if(!res.ok)throw Error(out.error||"Action impossible.");return out;
}
async function changeStatus(doc,button){
 const nextStatus="pending";
 const message=doc.status==="published"
  ?"Retirer cette épreuve de la bibliothèque publique ? Elle restera enregistrée et pourra être republiée après vérification."
  :"Remettre cette épreuve dans la file de validation ?";
 if(!confirm(message))return;
 button.disabled=true;
 try{await api("admin-set-document-status",{documentId:doc.id,status:nextStatus});await load();await loadActivity();}
 catch(e){button.disabled=false;alert(e.message);}
}
async function showHistory(doc,button){
 button.disabled=true;
 try{
  const {history=[]}=await api("admin-document-history",{documentId:doc.id});
  const dialog=document.createElement("dialog");dialog.className="admin-edit-dialog admin-history-dialog";
  const form=document.createElement("div");form.className="admin-edit-form";
  const heading=document.createElement("div");heading.className="admin-edit-heading";
  const intro=document.createElement("div");const eyebrow=document.createElement("span");eyebrow.className="admin-eyebrow";eyebrow.textContent="TRAÇABILITÉ ADMINISTRATEUR";
  const title=document.createElement("h2");title.textContent="Historique de l'épreuve";
  const subtitle=document.createElement("p");subtitle.textContent=doc.title||"Épreuve sans titre";
  intro.append(eyebrow,title,subtitle);
  const close=document.createElement("button");close.type="button";close.className="admin-edit-close";close.textContent="×";close.setAttribute("aria-label","Fermer");close.onclick=()=>dialog.close();
  heading.append(intro,close);form.append(heading);
  if(!history.length){const empty=document.createElement("p");empty.textContent="Aucune action antérieure enregistrée pour cette épreuve.";form.append(empty);}
  const labels={baseline:"État initial du journal",created:"Création du dépôt",updated:"Modification de l'épreuve",published:"Publication",unpublished:"Retrait de la bibliothèque",rejected:"Refus du dépôt",deleted:"Suppression"};
  const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"Date inconnue":d.toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"});};
  history.forEach(event=>{
   const card=document.createElement("article");card.className="admin-history-event";
   const h=document.createElement("h3");h.textContent=labels[event.action]||event.action;
   const who=document.createElement("p");who.textContent=(event.actor_label||"Compte inconnu")+" · "+date(event.created_at);
   const details=document.createElement("details");const summary=document.createElement("summary");summary.textContent="Voir les détails de cette action";
   const pre=document.createElement("pre");pre.textContent=JSON.stringify({champsModifies:event.details?.changedFields||[],fichiersRemplaces:event.details?.replacedFiles||[],motif:event.details?.reviewNote||null,avant:event.before_data,apres:event.after_data},null,2);
   details.append(summary,pre);card.append(h,who,details);form.append(card);
  });
  const footer=document.createElement("div");footer.className="admin-edit-actions";const done=document.createElement("button");done.type="button";done.className="admin-edit-cancel";done.textContent="Fermer";done.onclick=()=>dialog.close();footer.append(done);form.append(footer);
  dialog.append(form);dialog.addEventListener("close",()=>dialog.remove());document.body.append(dialog);dialog.showModal();
 }catch(e){alert(e.message);}
 finally{button.disabled=false;}
}
function renderActivity(){
 if(!activityRoot)return;
 const q=(activitySearch?.value||"").trim().toLocaleLowerCase("fr");
 const labels={baseline:"État initial du journal",created:"Création du dépôt",updated:"Modification de l'épreuve",published:"Publication",unpublished:"Retrait de la bibliothèque",rejected:"Refus du dépôt",deleted:"Suppression"};
 const visible=activityRows.filter(e=>[e.document_title,e.actor_label,labels[e.action]||e.action,JSON.stringify(e.details||{})].join(" ").toLocaleLowerCase("fr").includes(q));
 activityRoot.replaceChildren();
 if(!visible.length){const p=document.createElement("p");p.textContent=activityRows.length?"Aucune action ne correspond à cette recherche.":"Aucune activité enregistrée.";activityRoot.append(p);return;}
 visible.forEach(event=>{
  const card=document.createElement("article");card.className="admin-history-event";
  const heading=document.createElement("div");heading.className="admin-activity-heading";
  const title=document.createElement("h3");title.textContent=event.document_title||"Épreuve supprimée";
  const action=document.createElement("span");action.className="admin-status "+(event.action==="published"?"published":event.action==="deleted"?"rejected":"pending");action.textContent=labels[event.action]||event.action;
  heading.append(title,action);
  const who=document.createElement("p");const dt=new Date(event.created_at);who.textContent=(event.actor_label||"Compte inconnu")+" · "+(Number.isNaN(dt.getTime())?"Date inconnue":dt.toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"}));
  card.append(heading,who);
  const changed=event.details?.changedFields||[];
  if(changed.length){const fields=document.createElement("p");fields.textContent="Champs modifiés : "+changed.join(", ");card.append(fields);}
  if(event.details?.replacedFiles?.length){const files=document.createElement("p");files.textContent="Fichiers remplacés : "+event.details.replacedFiles.join(", ");card.append(files);}
  if(event.details?.note){const note=document.createElement("p");note.textContent=event.details.note;card.append(note);}
  if(event.before_data||event.after_data){const details=document.createElement("details"),summary=document.createElement("summary"),pre=document.createElement("pre");summary.textContent="Afficher les données avant / après";pre.textContent=JSON.stringify({avant:event.before_data,apres:event.after_data,details:event.details},null,2);details.append(summary,pre);card.append(details);}
  activityRoot.append(card);
 });
}
async function loadActivity(){
 if(!activityRoot)return;
 activityRoot.textContent="Chargement du journal de traçabilité…";
 try{const result=await api("admin-document-activity");activityRows=result.activity||[];renderActivity();}
 catch(e){activityRoot.textContent=e.message||"Impossible de charger le journal.";}
}
async function deleteDocument(doc,button){
 if(!confirm("Supprimer définitivement « "+(doc.title||"cette épreuve")+" » ainsi que ses fichiers joints ? Cette action ne peut pas être annulée."))return;
 button.disabled=true;
 try{await api("admin-delete-document",{documentId:doc.id});await load();await loadActivity();}
 catch(e){button.disabled=false;alert(e.message);}
}
function optionRows(list,selected){
 return '<option value="">— Non renseigné —</option>'+list.map(x=>'<option value="'+esc(x.id)+'" '+(selected===x.id?"selected":"")+'>'+esc(x.name)+'</option>').join("");
}
function openEditor(doc){
 const dialog=document.createElement("dialog");dialog.className="admin-edit-dialog";
 const currentSeries=doc.target_series_ids?.length?doc.target_series_ids:(doc.series_id?[doc.series_id]:[]);
 dialog.innerHTML=`
  <form method="dialog" class="admin-edit-form">
   <div class="admin-edit-heading"><div><span class="admin-eyebrow">MODIFICATION ADMINISTRATEUR</span><h2>Modifier l'épreuve</h2><p>Les changements seront visibles dès le prochain chargement de la bibliothèque.</p></div><button type="button" class="admin-edit-close" aria-label="Fermer">×</button></div>
   <label>Titre de l'épreuve<input name="title" maxlength="160" required value="${esc(doc.title)}"></label>
   <label>Description<textarea name="description" rows="3" maxlength="3000">${esc(doc.description||"")}</textarea></label>
   <div class="admin-edit-grid">
    <label>Type de document<select name="document_type"><option value="sujet">Sujet</option><option value="corrige">Corrigé</option><option value="cours">Cours</option><option value="autre">Autre</option></select></label>
    <label>Année<input name="exam_year" type="number" min="1950" max="2150" value="${esc(doc.exam_year||"")}"></label>
    <label>Séquence<select name="sequence_number"><option value="">Non précisée</option>${[1,2,3,4,5].map(n=>'<option value="'+n+'">Séquence '+n+'</option>').join("")}<option value="autre">Autre</option></select></label>
    <label>Précision sur la séquence (facultatif)<input name="sequence_label" maxlength="100" placeholder="Laisser vide si inutile"></label>
    <label>Nature de l'épreuve<select name="exam_category"><option value="entrainement">Entraînement / révision</option><option value="blanc">Examen blanc</option><option value="officiel">Examen officiel</option><option value="autre">Autre</option></select></label>
    <label>Précision sur la nature (facultatif)<input name="exam_category_label" maxlength="120" placeholder="Laisser vide si tu choisis Autre"></label>
    <label>Classe<select name="school_class_id">${optionRows(classes,doc.school_class_id)}</select></label>
   </div>
   <label>Séries ciblées <small>(maintenir Ctrl pour sélectionner plusieurs séries)</small><select name="target_series_ids" multiple size="5">${series.map(x=>'<option value="'+esc(x.id)+'" '+(currentSeries.includes(x.id)?"selected":"")+'>'+esc(x.name)+'</option>').join("")}</select></label>
   <label>Matière<select name="subject_id">${optionRows(subjects,doc.subject_id)}</select></label>
   <div class="admin-edit-files">
    <strong>Fichiers joints</strong>
    <p>${(doc.files||[]).map(f=>esc(fileRoleLabel[f.role]||"Fichier")+": "+esc(f.name)).join(" · ")||"Aucun fichier disponible"}</p>
    <label>Remplacer le sujet (facultatif)<input name="subject_file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"></label>
    <label>Ajouter ou remplacer le corrigé (facultatif)<input name="correction_file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"></label>
    <small>PDF, JPG, PNG ou WEBP · 20 Mo maximum par fichier. L'ancien fichier est conservé dans l'historique.</small>
   </div>
   <p class="admin-edit-feedback" role="status"></p>
   <div class="admin-edit-actions"><button type="button" class="admin-edit-cancel">Annuler</button><button type="submit" class="admin-edit-save">Enregistrer les modifications</button></div>
  </form>`;
 const form=dialog.querySelector("form"),feedback=dialog.querySelector(".admin-edit-feedback"),save=dialog.querySelector(".admin-edit-save");
 form.elements.document_type.value=doc.document_type||"sujet";
form.elements.sequence_number.value=doc.sequence_number|| (doc.sequence_label?"autre":"");
form.elements.sequence_label.value=doc.sequence_label==="Autre"?"":(doc.sequence_label||"");
form.elements.exam_category.value=doc.exam_category||"entrainement";
form.elements.exam_category_label.value=doc.exam_category_label||"";
 const close=()=>dialog.close();dialog.querySelector(".admin-edit-close").onclick=close;dialog.querySelector(".admin-edit-cancel").onclick=close;
 form.addEventListener("submit",async event=>{
  event.preventDefault();save.disabled=true;feedback.textContent="Enregistrement…";
  const uploaded=[];
  try{
   const title=form.elements.title.value.trim(),description=form.elements.description.value.trim();
   if(!title)throw Error("Le titre est obligatoire.");
   const newFiles=[];
   const {data:{session}}=await db.auth.getSession();if(!session)throw Error("Session expirée. Reconnecte-toi.");
   for(const [field,role] of [["subject_file","sujet"],["correction_file","corrige"]]){
    const file=form.elements[field].files?.[0];if(!file)continue;
    const ext=file.name.split(".").pop().toLowerCase(),mimeMap={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"},mime=mimeMap[ext];
    if(!mime||file.size<1||file.size>20*1048576)throw Error("Format invalide ou fichier supérieur à 20 Mo : "+file.name);
    const safe=file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100),path=session.user.id+"/"+crypto.randomUUID()+"/"+crypto.randomUUID()+"-"+safe;
    const up=await db.storage.from("documents").upload(path,file,{contentType:mime,upsert:false});if(up.error)throw up.error;
    uploaded.push(path);
    const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer()),sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    newFiles.push({role,bucket_id:"documents",storage_path:path,original_name:file.name,mime_type:mime,file_size:file.size,sha256});
   }
   const seriesIds=Array.from(form.elements.target_series_ids.selectedOptions).map(x=>x.value);
   const result=await api("admin-update-document",{documentId:doc.id,updates:{
    title,description,document_type:form.elements.document_type.value,
    exam_year:form.elements.exam_year.value,sequence_number:form.elements.sequence_number.value==="autre"?"":form.elements.sequence_number.value,
    sequence_label:form.elements.sequence_number.value==="autre"?(form.elements.sequence_label.value.trim()||"Autre"):"",
    exam_category:form.elements.exam_category.value,exam_category_label:form.elements.exam_category_label.value.trim(),
    school_class_id:form.elements.school_class_id.value,subject_id:form.elements.subject_id.value,
    target_series_ids:seriesIds
   },newFiles});
   feedback.textContent=result.message||"Modifications enregistrées.";await load();await loadActivity();setTimeout(()=>{dialog.close();dialog.remove();},450);
  }catch(e){
   if(uploaded.length)await db.storage.from("documents").remove(uploaded).catch(()=>{});
   feedback.textContent=e.message||"La modification a échoué.";save.disabled=false;
  }
 });
 dialog.addEventListener("close",()=>dialog.remove());document.body.append(dialog);dialog.showModal();
}
async function load(){
 root.textContent="Chargement des documents…";
 const [dataResult,classesResult,seriesResult,subjectsResult]=await Promise.all([
  db.from("documents").select("id,title,description,document_type,exam_category,exam_category_label,exam_year,sequence_number,sequence_label,created_at,published_at,updated_at,school_class_id,series_id,target_series_ids,subject_id,uploader_id,reviewer_id,school_classes!documents_school_class_id_fkey(name),series!documents_series_id_fkey(name),subjects!documents_subject_id_fkey(name),document_files(id,storage_path,original_name,bucket_id,file_role)").order("created_at",{ascending:false}).limit(500),
  db.from("school_classes").select("id,name").eq("is_active",true).order("level_order").order("name"),
  db.from("series").select("id,name").eq("is_active",true).order("name"),
  db.from("subjects").select("id,name").eq("is_active",true).order("name")
 ]);
 if(dataResult.error){root.textContent="Impossible de charger le catalogue : "+dataResult.error.message;count.textContent="";return;}
 classes=classesResult.data||[];series=seriesResult.data||[];subjects=subjectsResult.data||[];
 const data=dataResult.data||[],ids=[...new Set(data.flatMap(x=>[x.uploader_id,x.reviewer_id]).filter(Boolean))],targetSeriesIds=[...new Set(data.flatMap(x=>x.target_series_ids||(x.series_id?[x.series_id]:[])))];
 const [seriesResult2,profiles]=await Promise.all([
  targetSeriesIds.length?db.from("series").select("id,name").in("id",targetSeriesIds):Promise.resolve({data:[],error:null}),
  ids.length?db.from("profiles").select("id,display_name,username").in("id",ids):Promise.resolve({data:[],error:null})
 ]);
 const seriesNames=new Map((seriesResult2.data||[]).map(x=>[x.id,x.name])),byId=new Map((profiles.data||[]).map(p=>[p.id,p]));
 rows=await Promise.all(data.map(async d=>{
  const files=await Promise.all((d.document_files||[]).map(async f=>{const signed=await db.storage.from(f.bucket_id||"documents").createSignedUrl(f.storage_path,3600);return signed.error?null:{id:f.id,name:f.original_name,url:signed.data?.signedUrl,role:f.file_role||"sujet"};}));
  const uploader=byId.get(d.uploader_id);
  return {...d,class_name:d.school_classes?.name||"Classe non précisée",series_name:(d.target_series_ids?.length?d.target_series_ids.map(id=>seriesNames.get(id)).filter(Boolean):[d.series?.name]).filter(Boolean).join(", "),subject_name:d.subjects?.name||"Matière non précisée",uploader_name:uploader?.display_name||uploader?.username||"Utilisateur",reviewer_name:(byId.get(d.reviewer_id)?.display_name||byId.get(d.reviewer_id)?.username||""),files:files.filter(Boolean)};
 }));
 render();
}
search.addEventListener("input",render);status.addEventListener("change",render);
activitySearch?.addEventListener("input",renderActivity);
document.getElementById("catalogRefresh")?.addEventListener("click",async()=>{await load();await loadActivity();});
document.getElementById("activityRefresh")?.addEventListener("click",loadActivity);
await load();await loadActivity();
})();