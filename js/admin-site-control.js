/* Réglages de maintenance et annonces administrés depuis la console. */
"use strict";
(async()=>{
 const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;
 const panel=document.getElementById("view-site");
 if(!panel||!cfg||!lib?.createClient)return;
 const db=lib.createClient(cfg.url,cfg.publishableKey),endpoint=cfg.url+"/functions/v1/account";
 const $=id=>document.getElementById(id);
 const feedback=$("siteControlFeedback"),save=$("siteControlSave"),preview=$("siteNoticePreview");
 function message(text,type="info"){feedback.textContent=text;feedback.className="auth-message "+type;feedback.hidden=false;}
 function localDate(value){if(!value)return "";const d=new Date(value);if(Number.isNaN(d.getTime()))return "";const p=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+"T"+p(d.getHours())+":"+p(d.getMinutes());}
 function iso(value){return value?new Date(value).toISOString():null;}
 function renderPreview(){preview.dataset.type=$("siteNoticeType").value;preview.replaceChildren();const title=document.createElement("strong");title.textContent=$("siteNoticeTitle").value||"Information importante";const body=document.createElement("span");body.textContent=$("siteNoticeMessage").value||"Le contenu de ton annonce apparaîtra ici.";preview.append(title,body);}
 async function api(action,extra={}){const {data:{session}}=await db.auth.getSession();if(!session)throw Error("Session expirée. Reconnecte-toi.");const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",apikey:cfg.publishableKey,Authorization:"Bearer "+session.access_token},body:JSON.stringify({action,...extra})});const out=await res.json().catch(()=>({}));if(!res.ok)throw Error(out.error||"Action impossible.");return out;}
 function fill(s){$("siteMaintenanceEnabled").checked=!!s.maintenance_enabled;$("siteMaintenanceTitle").value=s.maintenance_title||"Site en maintenance";$("siteMaintenanceMessage").value=s.maintenance_message||"";$("siteNoticeEnabled").checked=!!s.notice_enabled;$("siteNoticeType").value=s.notice_type||"info";$("siteNoticeTitle").value=s.notice_title||"Information importante";$("siteNoticeMessage").value=s.notice_message||"";$("siteNoticeStartsAt").value=localDate(s.notice_starts_at);$("siteNoticeEndsAt").value=localDate(s.notice_ends_at);renderPreview();}
 async function load(){try{const r=await api("admin-site-control-get");fill(r.settings);message("Réglages chargés.","success");}catch(e){message(e.message,"error");}}
 ["siteNoticeType","siteNoticeTitle","siteNoticeMessage"].forEach(id=>$(id).addEventListener("input",renderPreview));
 $("siteControlReload").addEventListener("click",load);
 save.addEventListener("click",async()=>{save.disabled=true;save.textContent="Enregistrement…";try{const r=await api("admin-site-control-update",{maintenanceEnabled:$("siteMaintenanceEnabled").checked,maintenanceTitle:$("siteMaintenanceTitle").value,maintenanceMessage:$("siteMaintenanceMessage").value,noticeEnabled:$("siteNoticeEnabled").checked,noticeType:$("siteNoticeType").value,noticeTitle:$("siteNoticeTitle").value,noticeMessage:$("siteNoticeMessage").value,noticeStartsAt:iso($("siteNoticeStartsAt").value),noticeEndsAt:iso($("siteNoticeEndsAt").value)});fill(r.settings);message("Réglages enregistrés et publiés. Les pages publiques les appliqueront au prochain chargement.","success");}catch(e){message(e.message,"error");}finally{save.disabled=false;save.textContent="Enregistrer et publier";}});
 await load();
})();