"use strict";
(async()=>{
const panel=document.getElementById("uploadDocumentPanel"),form=document.getElementById("uploadDocumentForm");
if(!panel||!form)return;
const $=id=>document.getElementById(id);
const files=[],items=[];
let cat={subsystems:[],classes:[],series:[],variants:[],offerings:[],subjects:[],links:[]},worker=null;
const tell=(s,t)=>{$("uploadFeedback").textContent=s;$("uploadFeedback").className="auth-message "+(t||"info");$("uploadFeedback").hidden=false;};
const mime=f=>{const ext=f.name.split(".").pop().toLowerCase(),byExt={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp"},known=byExt[ext];return known&&(!f.type||f.type==="application/octet-stream"||f.type!==known)?known:(f.type||known||"");};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const opts=(arr,label)=>'<option value="">'+label+'</option>'+arr.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
const byName=(arr,n)=>arr.find(x=>norm(x.name)===norm(n));
$("uploadFiles").addEventListener("change",()=>{
const incoming=Array.from($("uploadFiles").files||[]);
if(files.length+incoming.length>20){tell("20 fichiers maximum par dépôt.","error");$("uploadFiles").value="";return;}
incoming.forEach(f=>{if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(mime(f)))return tell("Format non accepté : "+f.name,"error");if(!f.size||f.size>20*1048576)return tell(f.name+" est vide ou dépasse 20 Mo.","error");if(!files.some(x=>x.name===f.name&&x.size===f.size))files.push(f);});
$("uploadFiles").value="";drawFiles();
});
// La sélection doit rester fonctionnelle même si la session ou le référentiel
// rencontre un problème : l'analyse locale ne dépend pas de Supabase.
drawFiles();
const cfg=window.BANK_SUPABASE_CONFIG,lib=window.supabase;
if(!cfg||!lib?.createClient){tell("Configuration Supabase indisponible. Les fichiers peuvent être sélectionnés, mais l'envoi nécessitera une reconnexion.","error");return;}
let db;
try{
db=lib.createClient(cfg.url,cfg.publishableKey);
const {data:{session},error:sessionError}=await db.auth.getSession();
if(sessionError)throw sessionError;
if(!session){tell("Aucune session active. L'analyse locale reste disponible ; reconnecte-toi avant de confirmer et d'envoyer les fichiers.","error");return;}
const {data:profile,error:profileError}=await db.from("profiles").select("role,is_active").eq("id",session.user.id).single();
if(profileError)throw profileError;
if(!profile?.is_active||!["admin","teacher"].includes(profile.role)){tell("Ton compte ne dispose pas des droits nécessaires pour déposer des épreuves.","error");return;}
panel.hidden=false;
}catch(e){console.error("Initialisation du dépôt :",e);tell("Initialisation du dépôt impossible : "+(e.message||"erreur inconnue")+". L'analyse locale reste disponible ; reconnecte-toi avant l'envoi.","error");return;}
try{
const rs=await Promise.all([
db.from("school_subsystems").select("id,name").eq("is_active",true).order("name"),
db.from("school_classes").select("id,name,subsystem_id,code").eq("is_active",true).order("level_order"),
db.from("series").select("id,name").eq("is_active",true).order("name"),
db.from("school_variants").select("id,name").eq("is_active",true).order("name"),
db.from("class_offerings").select("id,class_id,series_id,variant_id").eq("is_active",true),
db.from("subjects").select("id,name").eq("is_active",true).order("name"),
db.from("class_offering_subjects").select("offering_id,subject_id,is_optional").eq("is_active",true)]);
for(const r of rs)if(r.error)throw r.error;
cat={subsystems:rs[0].data||[],classes:rs[1].data||[],series:rs[2].data||[],variants:rs[3].data||[],offerings:rs[4].data||[],subjects:rs[5].data||[],links:rs[6].data||[]};
}catch(e){tell("Référentiel indisponible : "+e.message+". La sélection des fichiers reste active, mais les champs de classement pourront être incomplets.","error");cat={subsystems:[],classes:[],series:[],variants:[],offerings:[],subjects:[],links:[]};}
function drawFiles(){


$("uploadFileList").replaceChildren();
files.forEach((f,i)=>{const row=document.createElement("div");row.className="upload-file-row";const name=document.createElement("span");name.textContent=f.name+" · "+(f.size/1048576).toFixed(2)+" Mo";const b=document.createElement("button");b.type="button";b.textContent="Retirer";b.onclick=()=>{files.splice(i,1);drawFiles();};row.append(name,b);$("uploadFileList").append(row);});
$("uploadFileCount").textContent=files.length+" / 20 fichiers";$("analyzeBatchButton").disabled=!files.length;
}

async function loadExternalScript(src,globalName){
if(window[globalName])return;
if(!window.__bankScriptLoads)window.__bankScriptLoads={};
if(!window.__bankScriptLoads[src]){
window.__bankScriptLoads[src]=new Promise((resolve,reject)=>{
const script=document.createElement("script");script.src=src;script.async=true;
script.onload=resolve;script.onerror=()=>{delete window.__bankScriptLoads[src];reject(Error("Impossible de charger le module nécessaire. Vérifie ta connexion."));};
document.head.append(script);
});
}
await window.__bankScriptLoads[src];
if(!window[globalName])throw Error("Le module externe n'a pas pu être initialisé.");
}
async function ensurePdfJs(){await loadExternalScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js","pdfjsLib");}
async function ensureTesseract(){await loadExternalScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js","Tesseract");}
async function getWorker(){
if(worker)return worker;
await ensureTesseract();
if(!window.Tesseract?.createWorker)throw Error("Moteur OCR indisponible.");
tell("Préparation du moteur OCR français + anglais…");
worker=await Tesseract.createWorker("fra+eng",1,{logger:m=>{
if(m.status==="recognizing text")tell("Lecture OCR : "+Math.round((m.progress||0)*100)+" %");
}});
return worker;
}
// Prépare deux variantes lisibles : contraste renforcé et noir/blanc adaptatif.
function prepareOcrCanvases(source){
const w=source.width||source.naturalWidth,h=source.height||source.naturalHeight;
if(!w||!h)throw Error("Image vide ou illisible.");
const scale=Math.min(2.5,Math.max(.75,2200/Math.max(w,h)));
const width=Math.round(w*scale),height=Math.round(h*scale);
const base=document.createElement("canvas");base.width=width;base.height=height;
const ctx=base.getContext("2d",{willReadFrequently:true});
ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.drawImage(source,0,0,width,height);
const pixels=ctx.getImageData(0,0,width,height),d=pixels.data,hist=new Uint32Array(256);
for(let i=0;i<d.length;i+=4){
const y=Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2]);
hist[y]++;d[i]=d[i+1]=d[i+2]=y;
}
let total=width*height,sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
let sumB=0,wB=0,maxVariance=-1,threshold=150;
for(let i=0;i<256;i++){wB+=hist[i];if(!wB)continue;const wF=total-wB;if(!wF)break;sumB+=i*hist[i];const variance=wB*wF*Math.pow(sumB/wB-(sum-sumB)/wF,2);if(variance>maxVariance){maxVariance=variance;threshold=i;}}
const enhanced=document.createElement("canvas");enhanced.width=width;enhanced.height=height;
const ectx=enhanced.getContext("2d");ectx.putImageData(pixels,0,0);
const ed=ectx.getImageData(0,0,width,height),a=ed.data;
for(let i=0;i<a.length;i+=4){const v=Math.max(0,Math.min(255,(a[i]-128)*1.65+145));a[i]=a[i+1]=a[i+2]=v;}
ectx.putImageData(ed,0,0);
const binary=document.createElement("canvas");binary.width=width;binary.height=height;
const bctx=binary.getContext("2d"),bd=ectx.getImageData(0,0,width,height),b=bd.data;
for(let i=0;i<b.length;i+=4){const v=b[i]<threshold?0:255;b[i]=b[i+1]=b[i+2]=v;}
bctx.putImageData(bd,0,0);
return[enhanced,binary];
}
function quality(result){
const text=String(result?.data?.text||"").trim(),confidence=Number(result?.data?.confidence||0);
const words=(text.match(/[A-Za-zÀ-ÿ0-9]{2,}/g)||[]).length;
return confidence+Math.min(25,words*.12)+Math.min(10,text.length/500);
}
async function recognizeBest(source,label){
const w=await getWorker(),variants=prepareOcrCanvases(source),results=[];
for(let i=0;i<variants.length;i++){
tell(label+" — passe "+(i+1)+"/"+variants.length+" : amélioration de l'image et reconnaissance…");
const result=await w.recognize(variants[i]);
results.push(result);
}
const best=results.sort((a,b)=>quality(b)-quality(a))[0];
return{text:best?.data?.text||"",confidence:Number(best?.data?.confidence||0)};
}
async function extract(file){
const isPdf=file.type==="application/pdf"||file.name.toLowerCase().endsWith(".pdf");
if(isPdf){
await ensurePdfJs();
if(!window.pdfjsLib)throw Error("Lecteur PDF non chargé.");
pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise,parts=[];
const maxPages=Math.min(pdf.numPages,20);
for(let n=1;n<=maxPages;n++){
tell("Lecture du PDF : page "+n+"/"+maxPages);
const page=await pdf.getPage(n),tc=await page.getTextContent();
const nativeText=tc.items.map(x=>x.str||"").join(" ").replace(/\s+/g," ").trim();
if(nativeText.length>45){parts.push(nativeText);continue;}
const viewport=page.getViewport({scale:2.1}),canvas=document.createElement("canvas");
canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
await page.render({canvasContext:canvas.getContext("2d",{willReadFrequently:true}),viewport}).promise;
const result=await recognizeBest(canvas,"OCR page "+n+"/"+maxPages);
if(result.text)parts.push(result.text);
canvas.width=canvas.height=1;
}
if(pdf.numPages>maxPages)tell("Les "+maxPages+" premières pages ont été traitées (PDF de "+pdf.numPages+" pages).","info");
return parts.join("\n").slice(0,100000);
}
const image=await createImageBitmap(file);
try{const result=await recognizeBest(image,"OCR de l'image");return(result.text||"").slice(0,100000);}
finally{image.close();}
}
function classify(file,text){
const source=norm(file.name+" "+text),warnings=[];let cls=null,ser=null,variant=null,sub=null;
const matches=cat.classes.filter(c=>source.includes(norm(c.name))||(c.code&&norm(file.name).includes(norm(c.code))));
if(matches.length===1)cls=matches[0];else if(matches.length>1)warnings.push("Plusieurs classes possibles : sélectionne la bonne classe.");
if(cls){const ids=[...new Set(cat.offerings.filter(o=>o.class_id===cls.id&&o.series_id).map(o=>o.series_id))];const m=cat.series.filter(s=>ids.includes(s.id)&&source.includes(norm(s.name)));if(m.length===1)ser=m[0];const vids=[...new Set(cat.offerings.filter(o=>o.class_id===cls.id&&o.series_id===(ser?.id||null)&&o.variant_id).map(o=>o.variant_id))];const vm=cat.variants.filter(v=>vids.includes(v.id)&&source.includes(norm(v.name)));if(vm.length===1)variant=vm[0];}
const found=cat.subjects.filter(s=>norm(s.name).length>2&&source.includes(norm(s.name)));
if(found.length===1)sub=found[0];else if(found.length>1)warnings.push("Plusieurs matières détectées : choisis la matière exacte.");
if(cls&&sub){const possible=cat.offerings.filter(o=>o.class_id===cls.id&&(!ser||o.series_id===ser.id)&&(!variant||o.variant_id===variant.id));if(!possible.some(o=>cat.links.some(l=>l.offering_id===o.id&&l.subject_id===sub.id))){sub=null;warnings.push("La matière détectée n'est pas autorisée pour la classe/série choisie.");}}
if(!cls)warnings.push("Classe non identifiée avec certitude.");if(!sub)warnings.push("Matière non identifiée avec certitude.");
if(cls&&cat.offerings.some(o=>o.class_id===cls.id&&o.variant_id)&&!variant)warnings.push("Vérifie l'option linguistique requise.");
const year=source.match(/\b(19[89]\d|20[0-3]\d)\b/),seq=source.match(/\b(?:sequence|seq)\s*(?:n[o°]\s*)?([1-5])\b/);
let examCategory="entrainement";
if(/\b(bac|baccalaureat|probatoire|bepc|cap|examen)\b.*\b(officiel|session officielle)\b|\b(officiel|session officielle)\b.*\b(bac|baccalaureat|probatoire|bepc|cap|examen)\b/.test(source))examCategory="officiel";
else if(/\b(examen blanc|bac blanc|probatoire blanc|bepc blanc|mock exam)\b/.test(source))examCategory="blanc";
else if(/\b(entrainement|training|revision|epreuve zero|zero pratique|sujet type)\b/.test(source))examCategory="entrainement";
else if(/\bautre\b/.test(source))examCategory="autre";
let type="sujet";if(/\b(corrige|correction|marking scheme|answers|solution)\b/.test(source))type="corrige";else if(/\b(cours|lesson|lecon|chapter|chapitre)\b/.test(source))type="cours";
return{title:file.name.replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").slice(0,160),document_type:type,class_name:cls?.name||"",series_name:ser?.name||"",language_option:variant?.name||"",subject_name:sub?.name||"",exam_year:year?Number(year[1]):"",sequence_number:seq?Number(seq[1]):"",exam_category:examCategory,exam_category_label:"",confidence:Math.min(95,25+(cls?25:0)+(sub?25:0)+(ser?10:0)+(year?5:0)+(seq?5:0)),warnings,summary:text?text.replace(/\s+/g," ").slice(0,350):"Aucun texte exploitable n'a été extrait."};
}
function updateProgress(){
const n=items.filter(x=>x.confirmed).length;$("uploadProgress").textContent=n+" / "+items.length+" fiche(s) confirmée(s)";
$("uploadSubmit").disabled=!n;$("uploadSubmit").textContent=n?"Envoyer les "+n+" fiche(s) confirmée(s) pour validation →":"Confirmer au moins une fiche pour l'envoi";
}
function setupCard(card,a){
const get=k=>card.querySelector('[data-f="'+k+'"]'),sub=get("subsystem"),cl=get("class"),seBox=card.querySelector("[data-f=series-list]"),va=get("variant"),su=get("subject"),wrap=card.querySelector('[data-wrap="variant"]');
function selectedSeries(){return Array.from(seBox.querySelectorAll("input:checked")).map(x=>x.value);}
function subjects(pre){
const ids=selectedSeries(),offers=ids.length?ids.map(id=>cat.offerings.find(o=>o.class_id===cl.value&&o.series_id===id&&o.variant_id===(va.value||null))):cat.offerings.filter(o=>o.class_id===cl.value&&!o.series_id&&o.variant_id===(va.value||null));
const validOffers=offers.filter(Boolean);
const subjectIds=new Set(cat.links.filter(x=>validOffers.some(o=>o.id===x.offering_id)&&x.is_active!==false).map(x=>x.subject_id));
const rows=[...subjectIds].map(id=>{const s=cat.subjects.find(z=>z.id===id);const optional=validOffers.some(o=>cat.links.some(x=>x.offering_id===o.id&&x.subject_id===id&&x.is_optional));return s?{id:s.id,name:s.name+(optional?" — Optionnelle":"")}:null;}).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,"fr"));
su.innerHTML=opts(rows,"Choisir la matière");su.disabled=!rows.length;if(pre&&rows.some(x=>x.id===pre))su.value=pre;drawExtraClasses();
}
function variants(pre){
const ids=selectedSeries(),lists=ids.length?ids.map(id=>new Set(cat.offerings.filter(o=>o.class_id===cl.value&&o.series_id===id&&o.variant_id).map(o=>o.variant_id))):[new Set(cat.offerings.filter(o=>o.class_id===cl.value&&!o.series_id&&o.variant_id).map(o=>o.variant_id))];
const common=lists.length?[...lists[0]].filter(id=>lists.every(s=>s.has(id))):[],rows=cat.variants.filter(x=>common.includes(x.id));
wrap.hidden=!rows.length;va.innerHTML=opts(rows,"Aucune option linguistique");va.disabled=!rows.length;va.required=!!rows.length;if(pre&&common.includes(pre))va.value=pre;subjects();
}
function series(pre){
const ids=[...new Set(cat.offerings.filter(o=>o.class_id===cl.value&&o.series_id).map(o=>o.series_id))],rows=cat.series.filter(x=>ids.includes(x.id));
seBox.replaceChildren();
if(!rows.length){seBox.textContent="Aucune série pour cette classe.";variants();return;}
rows.forEach(s=>{const label=document.createElement("label");label.className="upload-series-option";const check=document.createElement("input");check.type="checkbox";check.value=s.id;check.checked=pre===s.id;check.addEventListener("change",()=>variants());const name=document.createElement("span");name.textContent=s.name;label.append(check,name);seBox.append(label);});
variants();
}
function classes(pre){const rows=cat.classes.filter(x=>x.subsystem_id===sub.value);cl.innerHTML=opts(rows,"Choisir la classe");cl.disabled=!sub.value;if(pre&&rows.some(x=>x.id===pre))cl.value=pre;series();drawExtraClasses();}
function drawExtraClasses(){const box=card.querySelector("[data-f=extra-classes]");if(!box)return;const main=cl.value;const selected=new Set((card.dataset.extraClasses||"").split(",").filter(Boolean));box.querySelectorAll("input[type=checkbox]:checked").forEach(x=>selected.add(x.value));if(main)selected.delete(main);box.replaceChildren();if(!main){box.textContent="Sélectionne la classe principale, puis choisis toi-même les classes supplémentaires.";return;}const primary=cat.classes.find(c=>c.id===main);const ss=primary?cat.subsystems.find(x=>x.id===primary.subsystem_id):null;if(ss){const group=document.createElement("fieldset");group.className="upload-class-group";const legend=document.createElement("legend");legend.textContent=ss.name+" — "+primary.name;group.append(legend);cat.classes.filter(c=>c.subsystem_id===primary.subsystem_id&&norm(c.name)===norm(primary.name)&&c.id!==main).forEach(c=>{const label=document.createElement("label");label.className="upload-extra-class-option";const check=document.createElement("input");check.type="checkbox";check.value=c.id;check.checked=selected.has(c.id);check.onchange=()=>{const now=new Set((card.dataset.extraClasses||"").split(",").filter(Boolean));if(check.checked)now.add(c.id);else now.delete(c.id);card.dataset.extraClasses=Array.from(now).join(",");};const text=document.createElement("span");text.textContent=c.name;label.append(check,text);group.append(label);});box.append(group);}card.dataset.extraClasses=Array.from(selected).join(",");}
sub.addEventListener("change",()=>classes());cl.addEventListener("change",()=>series());va.addEventListener("change",()=>subjects());su.addEventListener("change",drawExtraClasses);
const c=byName(cat.classes,a.class_name);if(c){sub.value=c.subsystem_id;classes(c.id);const s=byName(cat.series,a.series_name);if(s){const cb=Array.from(seBox.querySelectorAll("input")).find(x=>x.value===s.id);if(cb)cb.checked=true;variants(byName(cat.variants,a.language_option)?.id);}subjects(byName(cat.subjects,a.subject_name)?.id);}else classes();
get("sequence").value=String(a.sequence_number||"");
const seqWrap=card.querySelector('[data-wrap="sequence-label"]');const catWrap=card.querySelector('[data-wrap="category-label"]');
const syncOptional=()=>{seqWrap.hidden=get("sequence").value!=="autre";catWrap.hidden=get("exam-category").value!=="autre";};
get("sequence").addEventListener("change",syncOptional);get("exam-category").value=a.exam_category||"entrainement";get("exam-category").addEventListener("change",syncOptional);syncOptional();
}
function values(card){
const v=k=>card.querySelector('[data-f="'+k+'"]')?.value.trim()||"",classId=v("class"),seriesIds=Array.from(card.querySelectorAll("[data-f=series-list] input:checked")).map(x=>x.value),seriesId=seriesIds[0]||null,variantId=v("variant")||null;
const offering=cat.offerings.find(o=>o.class_id===classId&&o.series_id===seriesId&&o.variant_id===variantId);
const extraClassIds=Array.from(card.querySelectorAll("[data-f=extra-classes] input[type=checkbox]:checked")).map(x=>x.value);
const compatible=seriesIds.length
 ? seriesIds.some(id=>cat.offerings.some(o=>o.class_id===classId&&o.series_id===id&&o.variant_id===variantId&&cat.links.some(l=>l.offering_id===o.id&&l.subject_id===v("subject")&&l.is_active!==false)))
 : !!offering&&cat.links.some(l=>l.offering_id===offering.id&&l.subject_id===v("subject")&&l.is_active!==false);
const sequenceChoice=v("sequence");
return{title:v("title"),type:v("type"),classId,extraClassIds,seriesId,seriesIds,subjectId:v("subject"),offering,valid:!!offering&&compatible,year:v("year"),sequenceNumber:/^[1-5]$/.test(sequenceChoice)?sequenceChoice:"",sequenceLabel:sequenceChoice==="autre"?(v("sequence-label")||"Autre"):"",examCategory:v("exam-category")||"entrainement",examCategoryLabel:v("category-label"),description:v("description"),variantRequired:card.querySelector('[data-f="variant"]').required,variantId,correctionFile:card.querySelector('[data-f="correction-file"]')?.files?.[0]||null};
}
function render(item,i){
const a=item.analysis||{},card=document.createElement("article");card.className="upload-analysis-card";card.dataset.index=i;
card.innerHTML='<div class="upload-analysis-heading"><div><strong>'+esc(item.file.name)+'</strong><small>Analyse locale · confiance indicative : '+Number(a.confidence||0)+' %</small></div><span class="upload-analysis-state warning">À vérifier</span></div>'+
(a.warnings?.length?'<ul class="upload-analysis-warning">'+a.warnings.map(w=>"<li>"+esc(w)+"</li>").join("")+"</ul>":"")+
'<div class="upload-analysis-grid">'+
'<label>Titre proposé *<input data-f="title" maxlength="160" required value="'+esc(a.title||"")+'"></label>'+
'<label>Type<select data-f="type">'+["sujet","corrige","cours","autre"].map(x=>'<option value="'+x+'" '+((a.document_type||"sujet")===x?"selected":"")+'>'+({sujet:"Sujet",corrige:"Corrigé",cours:"Cours",autre:"Autre"}[x])+"</option>").join("")+'</select></label>'+
'<label>Sous-système *<select data-f="subsystem" required>'+opts(cat.subsystems,"Choisir le sous-système")+'</select></label>'+
'<label>Classe *<select data-f="class" required disabled></select></label>'+
'<fieldset class="upload-series-picker"><legend>Séries / orientations concernées *</legend><div data-f="series-list" class="upload-series-list"></div><small>Tu peux sélectionner plusieurs séries pour une seule épreuve.</small></fieldset><div class="upload-linked-classes"><strong>Autres classes concernées par cette même épreuve</strong><div data-f="extra-classes" class="upload-extra-classes"></div><small>Une seule épreuve, visible dans chacune des classes cochées.</small></div>'+
'<label data-wrap="variant" hidden>Option linguistique<select data-f="variant" disabled></select></label>'+
'<label>Matière *<select data-f="subject" required disabled></select></label>'+
'<label>Année<input data-f="year" type="number" min="1950" max="2100" value="'+esc(a.exam_year||"")+'"></label>'+
'<label>Épreuve / Séquence<select data-f="sequence"><option value="">Non précisée</option><option value="1">Première séquence</option><option value="2">Deuxième séquence</option><option value="3">Troisième séquence</option><option value="4">Quatrième séquence</option><option value="5">Cinquième séquence</option><option value="autre">Autre</option></select></label><label>Nature de l\'épreuve<select data-f="exam-category"><option value="entrainement">Entraînement / révision</option><option value="blanc">Examen blanc</option><option value="officiel">Examen officiel</option><option value="autre">Autre</option></select></label></div><label data-wrap="sequence-label" hidden>Précision sur la séquence (facultatif)<input data-f="sequence-label" maxlength="100" placeholder="Ex. composition trimestrielle"></label><label data-wrap="category-label" hidden>Précision (facultative)<input data-f="category-label" maxlength="120" placeholder="Tu peux laisser vide"></label>'+
'<label class="upload-description-label">Description<input data-f="description" maxlength="1000" value=""></label>'+
'<div class="upload-correction-field"><label>Corrigé associé (facultatif)<input data-f="correction-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"></label><small>Ajoute ici le corrigé de cette épreuve. Il sera rattaché au même dépôt, et non créé comme une épreuve séparée.</small><span data-f="correction-name">Aucun corrigé ajouté.</span></div>'+
'<p class="upload-summary"><strong>Extrait :</strong> '+esc(a.summary||"Aucun texte exploitable.")+'</p>'+
'<div class="upload-card-actions"><button class="confirm-one" type="button">Confirmer cette fiche</button><span class="upload-card-note">'+(item.uploaded?"Fichier privé téléversé":"Téléversé uniquement après confirmation")+'</span></div>';
$("uploadAnalysisResults").append(card);setupCard(card,a);
card.addEventListener("input",e=>{if(e.target.matches("input,select")){item.confirmed=false;const st=card.querySelector(".upload-analysis-state");st.textContent="À vérifier";st.className="upload-analysis-state warning";card.querySelector(".confirm-one").textContent="Confirmer cette fiche";updateProgress();}});
const correctionInput=card.querySelector('[data-f="correction-file"]');
correctionInput.addEventListener("change",()=>{
 const file=correctionInput.files?.[0]||null;
 const label=card.querySelector('[data-f="correction-name"]');
 if(file&&(!["application/pdf","image/jpeg","image/png","image/webp"].includes(mime(file))||!file.size||file.size>20*1048576)){
  correctionInput.value="";label.textContent="Fichier refusé : PDF/JPG/PNG/WEBP, 20 Mo maximum.";tell("Le corrigé doit être un PDF, JPG, PNG ou WEBP de 20 Mo maximum.","error");return;
 }
 label.textContent=file?file.name+" · "+(file.size/1048576).toFixed(2)+" Mo":"Aucun corrigé ajouté.";
 item.confirmed=false;
 const state=card.querySelector(".upload-analysis-state");state.textContent="À vérifier";state.className="upload-analysis-state warning";
 card.querySelector(".confirm-one").textContent="Confirmer cette fiche";updateProgress();
});
card.querySelector(".confirm-one").onclick=async()=>{
const v=values(card);if(!v.title||!v.classId||!v.offering||!v.subjectId||!v.valid||(v.variantRequired&&!v.variantId)||v.extraClassIds.some(id=>{const x=cat.classes.find(c=>c.id===id);return !x||norm(x.name)!==norm(cat.classes.find(c=>c.id===v.classId)?.name)||x.subsystem_id!==cat.classes.find(c=>c.id===v.classId)?.subsystem_id;})){tell("Complète le titre, la classe, la série/option si nécessaire et une matière autorisée.","error");return;}
if(item.confirmed){item.confirmed=false;const st=card.querySelector(".upload-analysis-state");st.textContent="À vérifier";st.className="upload-analysis-state warning";card.querySelector(".confirm-one").textContent="Confirmer cette fiche";updateProgress();tell("Fiche rouverte pour modification.","info");return;}
const btn=card.querySelector(".confirm-one");btn.disabled=true;btn.textContent="Téléversement sécurisé…";
try{
const {data:{session:s}}=await db.auth.getSession();if(!s)throw Error("Session expirée.");
if(!item.uploaded||!item.path||!item.hash){
const safe=item.file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100);
const digest=await crypto.subtle.digest("SHA-256",await item.file.arrayBuffer());
const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
const path=s.user.id+"/"+crypto.randomUUID()+"/"+crypto.randomUUID()+"-"+safe;
const up=await db.storage.from("documents").upload(path,item.file,{contentType:item.mime,upsert:false});if(up.error)throw up.error;
item.path=path;item.hash=hash;item.uploaded=true;
}
item.confirmed=true;card.querySelector(".upload-card-note").textContent="Fichier privé téléversé et fiche confirmée";
const st=card.querySelector(".upload-analysis-state");st.textContent="Fiche confirmée";st.className="upload-analysis-state success";btn.textContent="Modifier la fiche";updateProgress();tell("Fiche confirmée. Le fichier est maintenant stocké en privé, sans être encore envoyé à l'administration.","success");
}catch(e){item.uploaded=false;item.path=null;item.hash=null;tell("Impossible de confirmer cette fiche : "+e.message,"error");}
finally{btn.disabled=false;if(!item.confirmed)btn.textContent="Confirmer cette fiche";}
};
}
$("analyzeBatchButton").onclick=async()=>{
if(!files.length)return;$("analyzeBatchButton").disabled=true;$("uploadSubmit").disabled=true;$("uploadAnalysisResults").replaceChildren();items.splice(0);
for(let i=0;i<files.length;i++){
const file=files[i],item={file,mime:mime(file),path:null,hash:null,uploaded:false,confirmed:false,sent:false};items.push(item);
tell("Analyse du fichier "+(i+1)+"/"+files.length+" : "+file.name);
try{const text=await extract(file);item.analysis=classify(file,text);}catch(e){item.analysis={title:file.name.replace(/\.[^.]+$/,""),document_type:"sujet",warnings:["Analyse locale incomplète : complète manuellement les champs."],summary:e.message};}
render(item,i);
}
tell("Analyse terminée. Confirme chaque fiche séparément. Les fiches non confirmées ne seront jamais envoyées.","success");$("analyzeBatchButton").disabled=false;updateProgress();
};
form.addEventListener("submit",async ev=>{
ev.preventDefault();const selected=items.map((item,i)=>({item,i,card:$("uploadAnalysisResults").querySelector('[data-index="'+i+'"]')})).filter(x=>x.item.confirmed);
if(!selected.length){tell("Aucune fiche confirmée à envoyer.","error");return;}
$("uploadSubmit").disabled=true;$("analyzeBatchButton").disabled=true;const {data:{session:s}}=await db.auth.getSession();if(!s){tell("Session expirée. Reconnecte-toi.","error");return;}
let sent=0;const errors=[];
for(const x of selected){const item=x.item,v=values(x.card);let correctionPath=null,correctionMayBeLinked=false;try{
if(!item.uploaded||!item.path||!item.hash||!v.title||!v.offering||!v.valid)throw Error("Fiche incomplète ou fichier non téléversé.");
if(v.correctionFile&&v.type!=="sujet")throw Error("Pour joindre un corrigé, le document principal doit être de type Sujet.");
if(v.correctionFile){
 const correction=v.correctionFile;
 const digest=await crypto.subtle.digest("SHA-256",await correction.arrayBuffer());
 const correctionHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
 const safeCorrection=correction.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100);
 correctionPath=s.user.id+"/"+crypto.randomUUID()+"/"+crypto.randomUUID()+"-"+safeCorrection;
 const correctionUpload=await db.storage.from("documents").upload(correctionPath,correction,{contentType:mime(correction),upsert:false});
 if(correctionUpload.error)throw correctionUpload.error;
 correctionMayBeLinked=true;
 const {data:documentId,error}=await db.rpc("submit_exam_document_multi_series_v2",{p_title:v.title,p_description:v.description||null,p_document_type:v.type,p_class_id:v.classId,p_series_id:v.seriesId,p_series_ids:v.seriesIds,p_offering_id:v.offering.id,p_subject_id:v.subjectId,p_exam_year:v.year?Number(v.year):null,p_sequence_number:v.sequenceNumber?Number(v.sequenceNumber):null,p_storage_path:item.path,p_original_name:item.file.name,p_mime_type:item.mime,p_file_size:item.file.size,p_sha256:item.hash,p_extra_class_ids:v.extraClassIds,p_sequence_label:v.sequenceLabel||null,p_exam_category:v.examCategory,p_exam_category_label:v.examCategory==="autre"?(v.examCategoryLabel||null):null,p_correction_storage_path:correctionPath,p_correction_original_name:correction.name,p_correction_mime_type:mime(correction),p_correction_file_size:correction.size,p_correction_sha256:correctionHash});
 if(error){correctionMayBeLinked=false;throw error;}
 item.sent=true;sent++;
}else{
 const {data:documentId,error}=await db.rpc("submit_exam_document_multi_series_v2",{p_title:v.title,p_description:v.description||null,p_document_type:v.type,p_class_id:v.classId,p_series_id:v.seriesId,p_series_ids:v.seriesIds,p_offering_id:v.offering.id,p_subject_id:v.subjectId,p_exam_year:v.year?Number(v.year):null,p_sequence_number:v.sequenceNumber?Number(v.sequenceNumber):null,p_storage_path:item.path,p_original_name:item.file.name,p_mime_type:item.mime,p_file_size:item.file.size,p_sha256:item.hash,p_extra_class_ids:v.extraClassIds,p_sequence_label:v.sequenceLabel||null,p_exam_category:v.examCategory,p_exam_category_label:v.examCategory==="autre"?(v.examCategoryLabel||null):null});
 if(error)throw error;
 item.sent=true;sent++;
}
}catch(e){if(!correctionMayBeLinked&&typeof correctionPath==="string"&&correctionPath){const cleanup=await db.storage.from("documents").remove([correctionPath]);if(cleanup.error)console.error("Nettoyage du corrigé temporaire impossible :",cleanup.error);}errors.push(item.file.name+" : "+(e.message||String(e)));}}
if(sent){
const keep=items.map((item,i)=>({item,card:$("uploadAnalysisResults").querySelector('[data-index="'+i+'"]')})).filter(x=>!x.item.sent);
items.splice(0,items.length,...keep.map(x=>x.item));files.splice(0,files.length,...keep.map(x=>x.item.file));$("uploadAnalysisResults").replaceChildren();
items.forEach((item,i)=>{item.confirmed=false;render(item,i);});drawFiles();
}
if(sent)window.dispatchEvent(new Event("bank:documents-updated"));
tell(sent+" fichier(s) envoyé(s) pour validation."+(errors.length?" Échec(s) : "+errors.join(" | "):""),errors.length?"error":"success");
$("analyzeBatchButton").disabled=!files.length;updateProgress();
});
drawFiles();updateProgress();
})();