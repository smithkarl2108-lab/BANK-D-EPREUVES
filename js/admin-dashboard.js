/* Gestion réelle des comptes, rôles et permissions de BANK D'EPREUVES. */
"use strict";
(async()=>{
const panel=document.getElementById("adminDashboard");
if(!panel)return;
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;
if(!cfg||!lib?.createClient)return;
const db=lib.createClient(cfg.url,cfg.publishableKey),endpoint=cfg.url+"/functions/v1/account";
const {data:{session}}=await db.auth.getSession();
if(!session)return;
const {data:profile}=await db.from("profiles").select("role,is_active,display_name,username").eq("id",session.user.id).single();
if(profile?.role!=="admin"||!profile.is_active)return;
const list=document.getElementById("userPermissionsList"),msg=document.getElementById("adminDashboardMessage");
const search=document.getElementById("adminUserSearch");
let users=[],grants=[];
const rights={review_documents:"Valider les épreuves",manage_users:"Gérer les comptes",reset_passwords:"Traiter les réinitialisations"};
const labels={student:"Élève",teacher:"Enseignant",admin:"Administrateur"};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function notice(text,type="info"){msg.textContent=text;msg.className="auth-message "+type;msg.hidden=false;}
async function api(action,extra={}){
 const {data:{session:s}}=await db.auth.getSession();
 if(!s)throw Error("Session expirée. Reconnecte-toi.");
 const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",apikey:cfg.publishableKey,Authorization:"Bearer "+s.access_token},body:JSON.stringify({action,...extra})});
 const out=await res.json().catch(()=>({}));
 if(!res.ok)throw Error(out.error||"Action impossible.");
 return out;
}
function render(){
 const q=(search?.value||"").trim().toLocaleLowerCase("fr");
 const filtered=users.filter(u=>[u.display_name,u.username,u.phone_number,labels[u.role]].join(" ").toLocaleLowerCase("fr").includes(q));
 list.replaceChildren();
 if(!filtered.length){const p=document.createElement("p");p.className="admin-catalog-empty";p.textContent=users.length?"Aucun compte ne correspond à la recherche.":"Aucun compte trouvé.";list.append(p);return;}
 filtered.forEach(user=>{
  const card=document.createElement("article");card.className="admin-user-card";
  const head=document.createElement("div");head.className="admin-user-card-head";
  const who=document.createElement("div");
  const name=document.createElement("div");name.className="admin-user-name";name.textContent=user.display_name||user.username||"Compte sans nom";
  const meta=document.createElement("div");meta.className="admin-user-meta";meta.textContent="@"+(user.username||"identifiant absent")+" · "+(user.phone_number||"Aucun téléphone")+" · "+(user.is_active?"Actif":"Suspendu");
  who.append(name,meta);const status=document.createElement("span");status.className="admin-status "+(user.is_active?"published":"rejected");status.textContent=user.is_active?"Actif":"Suspendu";head.append(who,status);card.append(head);
  const controls=document.createElement("div");controls.className="admin-user-controls";
  const roleWrap=document.createElement("label");roleWrap.textContent="Rôle du compte";
  const role=document.createElement("select");role.innerHTML='<option value="student">Élève</option><option value="teacher">Enseignant</option><option value="admin">Administrateur</option>';role.value=user.role;role.disabled=user.id===session.user.id;roleWrap.append(role);controls.append(roleWrap);
  const field=document.createElement("fieldset");field.className="admin-rights";
  const legend=document.createElement("legend");legend.textContent="Permissions supplémentaires";field.append(legend);
  Object.entries(rights).forEach(([value,label])=>{const l=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.value=value;cb.checked=grants.some(g=>g.user_id===user.id&&g.permission===value);cb.disabled=user.role==="admin";l.append(cb,document.createTextNode(label));field.append(l);});
  controls.append(field);card.append(controls);
  const actions=document.createElement("div");actions.style.display="flex";actions.style.gap="9px";actions.style.flexWrap="wrap";
  const save=document.createElement("button");save.type="button";save.className="admin-user-save";save.textContent="Enregistrer les modifications";
  save.disabled=user.id===session.user.id;
  save.onclick=async()=>{
   save.disabled=true;
   try{
    if(role.value!==user.role){await api("admin-user-role",{userId:user.id,role:role.value});}
    if(role.value!=="admin"){const permissions=Array.from(field.querySelectorAll('input[type="checkbox"]:checked')).map(x=>x.value);await api("admin-user-rights",{userId:user.id,permissions});}
    notice("Modifications enregistrées pour "+(user.display_name||user.username)+".","success");await load();
   }catch(e){notice(e.message,"error");save.disabled=false;}
  };
  actions.append(save);
  if(user.id!==session.user.id){
   const toggle=document.createElement("button");toggle.type="button";toggle.className="admin-user-save";toggle.style.background=user.is_active?"#fff0ef":"#e3f7f4";toggle.style.color=user.is_active?"#a33c35":"#128c80";toggle.textContent=user.is_active?"Suspendre le compte":"Réactiver le compte";
   toggle.onclick=async()=>{toggle.disabled=true;try{await api("admin-user-status",{userId:user.id,active:!user.is_active});notice("Statut du compte mis à jour.","success");await load();}catch(e){notice(e.message,"error");toggle.disabled=false;}};
   actions.append(toggle);
  }
  card.append(actions);list.append(card);
 });
}
async function load(){
 list.textContent="Chargement des comptes…";
 try{
  const result=await api("admin-users-list");users=result.users||[];
  const ids=users.map(u=>u.id);
  const response=ids.length?await db.from("user_permissions").select("user_id,permission").in("user_id",ids):{data:[],error:null};
  if(response.error)throw response.error;
  grants=response.data||[];render();
 }catch(e){list.textContent="Impossible de charger les comptes : "+e.message;notice(e.message,"error");}
}
document.getElementById("adminUsersRefresh")?.addEventListener("click",load);
document.getElementById("adminRefresh")?.addEventListener("click",load);
search?.addEventListener("input",render);
await load();
})();