/* Espace utilisateur BANK D'EPREUVES — catalogue réel, favoris et historique local. */
"use strict";
window.initUserDashboard = async function ({ client, profile, session }) {
  const root = document.getElementById("accountCard");
  if (!root) return;
  const $ = (s) => root.querySelector(s) || document.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const key = "bank-epreuves-user-" + session.user.id;
  const read = (name) => { try { return JSON.parse(localStorage.getItem(key + "-" + name) || "[]"); } catch { return []; } };
  const write = (name, value) => localStorage.setItem(key + "-" + name, JSON.stringify(value));
  let docs = [], currentDoc = null;
  let favorites = read("favorites"), viewed = read("viewed");
  const roleLabel = profile.role === "teacher" ? "Intervenant" : "Élève";
  $("#userName").textContent = profile.display_name || profile.username || "Utilisateur";
  $("#userRole").textContent = roleLabel;
  $("#userInitials").textContent = (profile.display_name || profile.username || "BE").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
  $("#profileName").textContent = profile.display_name || "Non renseigné";
  $("#profileUsername").textContent = "@" + (profile.username || "identifiant indisponible");
  $("#profileRole").textContent = roleLabel;
  $("#profileId").textContent = session.user.id.slice(0,8).toUpperCase();

  function dateLabel(value) {
    if (!value) return "Date non précisée";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "Date non précisée" : d.toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});
  }
  function typeLabel(type) { return ({sujet:"Sujet",corrige:"Corrigé",cours:"Cours",autre:"Autre"})[type] || "Document"; }
  function byId(id) { return docs.find(d => d.id === id); }
  function empty(title, sub) { return '<div class="ud-empty"><span>⌕</span><strong>'+esc(title)+'</strong><p>'+esc(sub)+'</p></div>'; }
  function card(d) {
    const favorite = favorites.includes(d.id);
    const classes = (d.classNames || []).join(" · ");
    return '<article class="ud-doc-card" data-doc="'+esc(d.id)+'"><div class="ud-doc-top"><span class="ud-type ud-type-'+esc(d.document_type)+'">'+esc(typeLabel(d.document_type))+'</span><button class="ud-fav '+(favorite?"is-fav":"")+'" data-fav="'+esc(d.id)+'" type="button" aria-label="'+(favorite?"Retirer des favoris":"Ajouter aux favoris")+'">'+(favorite?"★":"☆")+'</button></div><h3>'+esc(d.title)+'</h3><p class="ud-doc-description">'+esc(d.description || "Aucune description disponible.")+'</p><div class="ud-doc-meta"><span>'+esc(classes || "Classe non précisée")+'</span><span>'+esc(d.subjectName)+'</span><span>'+esc(dateLabel(d.published_at))+'</span></div><button class="ud-open" type="button" data-open="'+esc(d.id)+'">Consulter le document <span>→</span></button></article>';
  }
  function renderHome() {
    const recent = viewed.map(byId).filter(Boolean).slice(0,4);
    const latest = [...docs].sort((a,b)=>(b.published_at||"").localeCompare(a.published_at||"")).slice(0,4);
    $("#homeDocs").innerHTML = (recent.length ? recent : latest).map(card).join("") || empty("Aucun document publié","Les nouvelles ressources apparaîtront ici dès leur publication.");
    $("#homeListTitle").textContent = recent.length ? "Récemment consultés" : "Dernières publications";
    $("#statDocs").textContent = docs.length;
    $("#statFav").textContent = favorites.length;
    $("#statViewed").textContent = viewed.length;
    $("#statRole").textContent = roleLabel;
  }
  function renderGrid(selector, list, title, sub) {
    $(selector).innerHTML = list.length ? list.map(card).join("") : empty(title,sub);
  }
  function renderLibrary() {
    const q = ($("#librarySearch").value || "").trim().toLocaleLowerCase("fr");
    const cls = $("#libraryClass").value, subj = $("#librarySubject").value, type = $("#libraryType").value;
    const rows = docs.filter(d => {
      const search = [d.title,d.description,d.subjectName,d.seriesName,d.classNames.join(" "),typeLabel(d.document_type)].join(" ").toLocaleLowerCase("fr");
      return search.includes(q) && (!cls || d.classIds.includes(cls) || d.school_class_id === cls) && (!subj || d.subject_id === subj) && (!type || d.document_type === type);
    });
    $("#libraryCount").textContent = rows.length + " document" + (rows.length>1?"s":"");
    renderGrid("#libraryDocs",rows,"Aucun résultat","Modifie ta recherche ou retire un filtre.");
  }
  function renderFavorites() {
    favorites = favorites.filter(id => byId(id));
    renderGrid("#favoriteDocs",favorites.map(byId).filter(Boolean),"Aucun favori pour le moment","Utilise l’étoile sur un document pour le retrouver ici.");
  }
  function renderAll() { renderHome(); renderLibrary(); renderFavorites(); }
  function showTab(name) {
    root.querySelectorAll("[data-user-panel]").forEach(el => el.hidden = el.dataset.userPanel !== name);
    root.querySelectorAll("[data-user-tab]").forEach(el => el.classList.toggle("active",el.dataset.userTab===name));
    $("#pageHeading").textContent = ({home:"Vue d’ensemble",library:"Bibliothèque",favorites:"Mes favoris",profile:"Mon profil"})[name] || "Mon espace";
    $("#pageSubheading").textContent = ({home:"Retrouve rapidement les ressources utiles à tes révisions.",library:"Explore les sujets, corrigés et cours publiés.",favorites:"Tes documents enregistrés au même endroit.",profile:"Les informations associées à ton compte."})[name] || "";
    if (name==="library") renderLibrary();
    if (name==="favorites") renderFavorites();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function openDoc(id) {
    const d = byId(id); if (!d) return;
    currentDoc = d;
    $("#modalType").textContent = typeLabel(d.document_type);
    $("#modalTitle").textContent = d.title;
    $("#modalDescription").textContent = d.description || "Aucune description disponible.";
    $("#modalClass").textContent = (d.classNames||[]).join(" · ") || "Non précisée";
    $("#modalSubject").textContent = d.subjectName;
    $("#modalDate").textContent = dateLabel(d.published_at);
    const link = $("#modalOpen");
    if (d.files?.length) { link.href=d.files[0].url; link.hidden=false; }
    else { link.removeAttribute("href"); link.hidden=true; }
    $("#modalFav").textContent = favorites.includes(d.id) ? "★ Retirer des favoris" : "☆ Ajouter aux favoris";
    $("#docModal").hidden = false;
    viewed = [d.id,...viewed.filter(x=>x!==d.id)].slice(0,30); write("viewed",viewed);
    renderHome();
  }
  function closeDoc() { $("#docModal").hidden=true; currentDoc=null; }
  function toggleFavorite(id) {
    favorites = favorites.includes(id) ? favorites.filter(x=>x!==id) : [id,...favorites];
    write("favorites",favorites); renderAll();
    if (currentDoc?.id===id) $("#modalFav").textContent = favorites.includes(id) ? "★ Retirer des favoris" : "☆ Ajouter aux favoris";
  }
  root.addEventListener("click", e => {
    const tab=e.target.closest("[data-user-tab]"); if(tab){showTab(tab.dataset.userTab);return;}
    const fav=e.target.closest("[data-fav]"); if(fav){e.stopPropagation();toggleFavorite(fav.dataset.fav);return;}
    const open=e.target.closest("[data-open]"); if(open){openDoc(open.dataset.open);return;}
    const close=e.target.closest("[data-modal-close]"); if(close){closeDoc();return;}
    if(e.target.id==="modalFav" && currentDoc){toggleFavorite(currentDoc.id);return;}
  });
  $("#librarySearch").addEventListener("input",renderLibrary);
  ["libraryClass","librarySubject","libraryType"].forEach(id=>$("#"+id).addEventListener("change",renderLibrary));
  $("#docModal").addEventListener("click",e=>{if(e.target===e.currentTarget)closeDoc();});
  $("#docModal").querySelector("[data-modal-close]").addEventListener("click",closeDoc);
  $("#modalFav").addEventListener("click",()=>{if(currentDoc)toggleFavorite(currentDoc.id);});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#docModal").hidden)closeDoc();});

  $("#libraryClass").add(new Option("Toutes les classes",""));
  $("#librarySubject").add(new Option("Toutes les matières",""));
  $("#libraryType").add(new Option("Tous les types",""));
  $("#libraryType").add(new Option("Sujets","sujet"));
  $("#libraryType").add(new Option("Corrigés","corrige"));
  $("#libraryType").add(new Option("Cours","cours"));
  $("#libraryType").add(new Option("Autres","autre"));

  $("#homeDocs").innerHTML = empty("Chargement des ressources…","Nous récupérons les documents publiés.");
  try {
    const {data,error}=await client.from("documents").select("id,title,description,document_type,exam_year,sequence_number,published_at,school_class_id,series_id,subject_id,school_classes(name),series(name),subjects(name),document_files(id,storage_path,original_name,mime_type)").eq("status","published").order("published_at",{ascending:false,nullsFirst:false});
    if(error) throw error;
    const rows=data||[], ids=rows.map(x=>x.id);
    const assoc=ids.length?await client.from("document_classes").select("document_id,class_id").in("document_id",ids):{data:[]};
    const classIds=[...new Set((assoc.data||[]).map(x=>x.class_id))];
    const classRows=classIds.length?await client.from("school_classes").select("id,name").in("id",classIds):{data:[]};
    const classNames=new Map((classRows.data||[]).map(x=>[x.id,x.name]));
    docs=await Promise.all(rows.map(async item=>{
      const linked=(assoc.data||[]).filter(x=>x.document_id===item.id);
      const names=linked.map(x=>classNames.get(x.class_id)).filter(Boolean);
      const files=await Promise.all((item.document_files||[]).map(async f=>{
        const {data:signed,error:signedError}=await client.storage.from("documents").createSignedUrl(f.storage_path,3600);
        return !signedError&&signed?.signedUrl?{name:f.original_name||"Document",url:signed.signedUrl}:null;
      }));
      return {...item,classIds:linked.map(x=>x.class_id),classNames:names.length?names:[item.school_classes?.name||"Classe non précisée"],subjectName:item.subjects?.name||"Matière non précisée",seriesName:item.series?.name||"",files:files.filter(Boolean)};
    }));
    const classOptions=new Map(); docs.forEach(d=>{d.classIds.forEach(id=>{const row=(classRows.data||[]).find(x=>x.id===id);if(row)classOptions.set(id,row.name);});if(d.school_class_id&&d.school_classes?.name)classOptions.set(d.school_class_id,d.school_classes.name);});
    [...classOptions].sort((a,b)=>a[1].localeCompare(b[1],"fr")).forEach(([id,name])=>$("#libraryClass").add(new Option(name,id)));
    const subjects=new Map(docs.filter(d=>d.subject_id).map(d=>[d.subject_id,d.subjectName]));
    [...subjects].sort((a,b)=>a[1].localeCompare(b[1],"fr")).forEach(([id,name])=>$("#librarySubject").add(new Option(name,id)));
    renderAll();
  } catch (error) {
    console.error("Erreur bibliothèque utilisateur :",error);
    $("#homeDocs").innerHTML=empty("Bibliothèque indisponible","Impossible de charger les ressources. Actualise la page ou réessaie plus tard.");
    $("#libraryDocs").innerHTML=empty("Chargement impossible","Vérifie ta connexion puis actualise la page.");
  }
  showTab("home");
};
