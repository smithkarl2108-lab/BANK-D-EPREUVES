/* Affichage public des annonces et de la maintenance. */
"use strict";
(async()=>{
 if(location.pathname.endsWith("/admin.html")||location.pathname==="/admin.html")return;
 const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;
 if(!cfg||!lib?.createClient)return;
 try{
  const db=lib.createClient(cfg.url,cfg.publishableKey);
  const {data,error}=await db.from("site_control").select("maintenance_enabled,maintenance_title,maintenance_message,notice_enabled,notice_type,notice_title,notice_message,notice_starts_at,notice_ends_at").eq("id",1).maybeSingle();
  if(error||!data)return;
  const now=Date.now(),starts=data.notice_starts_at?new Date(data.notice_starts_at).getTime():0,ends=data.notice_ends_at?new Date(data.notice_ends_at).getTime():Infinity;
  const noticeActive=data.notice_enabled&&now>=starts&&now<=ends&&String(data.notice_message||"").trim();
  const style=document.createElement("style");
  style.textContent=".bank-site-maintenance{position:fixed;inset:0;z-index:2147483000;background:#f5f9fc;display:grid;place-items:center;padding:24px;font-family:Arial,sans-serif}.bank-site-maintenance-card{width:min(620px,100%);background:#fff;border:1px solid #e0eaf0;border-radius:22px;padding:clamp(25px,5vw,48px);box-shadow:0 22px 70px #15344b18;text-align:center}.bank-site-maintenance-mark{width:58px;height:58px;margin:0 auto 20px;border-radius:18px;background:#e8f5fb;color:#258bcb;display:grid;place-items:center;font-size:28px}.bank-site-maintenance h1{margin:0 0 14px;color:#17364d;font-size:clamp(25px,5vw,36px)}.bank-site-maintenance p{margin:0;color:#61798a;line-height:1.8;white-space:pre-wrap;font-size:15px}.bank-site-maintenance small{display:block;margin-top:25px;color:#8295a2;font-size:11px}.bank-site-notice{position:relative;z-index:99999;margin:0;padding:14px 54px 14px 20px;background:#eaf5fb;border-bottom:1px solid #cde5f1;color:#244c65;font:14px/1.55 Arial,sans-serif}.bank-site-notice strong{display:block;margin-bottom:3px}.bank-site-notice[data-type=success]{background:#eaf8ef;color:#245d3d}.bank-site-notice[data-type=warning]{background:#fff6e5;color:#795314}.bank-site-notice[data-type=danger]{background:#fff0ef;color:#873b35}.bank-site-notice button{position:absolute;right:14px;top:12px;border:0;background:transparent;color:inherit;font-size:22px;cursor:pointer}";
  document.head.append(style);
  if(data.maintenance_enabled){
   document.body.replaceChildren();
   document.body.style.overflow="hidden";
   const overlay=document.createElement("main");overlay.className="bank-site-maintenance";
   const card=document.createElement("section");card.className="bank-site-maintenance-card";
   const mark=document.createElement("div");mark.className="bank-site-maintenance-mark";mark.textContent="⚙";
   const title=document.createElement("h1");title.textContent=data.maintenance_title||"Site en maintenance";
   const body=document.createElement("p");body.textContent=data.maintenance_message||"Nous effectuons une intervention. Merci de revenir bientôt.";
   const foot=document.createElement("small");foot.textContent="BANK D'EPREUVES · Merci de votre patience.";
   card.append(mark,title,body,foot);overlay.append(card);document.body.append(overlay);return;
  }
  if(noticeActive){const banner=document.createElement("aside");banner.className="bank-site-notice";banner.dataset.type=data.notice_type||"info";const title=document.createElement("strong");title.textContent=data.notice_title||"Information importante";const body=document.createElement("span");body.textContent=data.notice_message;const close=document.createElement("button");close.type="button";close.setAttribute("aria-label","Fermer le message");close.textContent="×";close.addEventListener("click",()=>banner.remove());banner.append(title,body,close);document.body.prepend(banner);}
 }catch(error){console.error("Site status could not be loaded",error);}
})();