import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

function normalizeUsername(value: unknown) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, "");
}
function validUsername(value: string) {
  return /^[a-z0-9._-]{3,30}$/.test(value);
}
async function getAuthenticatedUser(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Connexion requise.");
  const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error } = await authClient.auth.getUser(token);
  if (error || !user) throw new Error("Session invalide. Reconnecte-toi.");
  const { data: profile } = await admin.from("profiles")
    .select("id,role,is_active").eq("id", user.id).maybeSingle();
  if (!profile?.is_active) throw new Error("Ce compte est désactivé ou indisponible.");
  return { user, profile };
}
async function requirePermission(req: Request, permission: string) {
  const { user, profile } = await getAuthenticatedUser(req);
  if (profile.role === "admin") return user;
  if (profile.role === "admin") return user;
  const { data } = await admin.from("user_permissions").select("permission")
    .eq("user_id", user.id).eq("permission", permission).maybeSingle();
  if (!data) throw new Error("Tu ne disposes pas de cette autorisation.");
  return user;
}

async function recordDocumentActivity(
  actorId: string,
  documentId: string,
  title: string,
  action: string,
  beforeData: unknown = null,
  afterData: unknown = null,
  details: Record<string, unknown> = {},
) {
  const { data: profile } = await admin.from("profiles")
    .select("display_name,username").eq("id", actorId).maybeSingle();
  const actorLabel = profile?.display_name || profile?.username || "Administrateur";
  const { error } = await admin.from("document_activity_log").insert({
    document_id: documentId,
    document_title: title || "Épreuve sans titre",
    actor_id: actorId,
    actor_label: actorLabel,
    action,
    before_data: beforeData,
    after_data: afterData,
    details,
  });
  if (error) {
    console.error("document activity audit insert failed", error);
    throw new Error("L'action a été effectuée, mais son historique n'a pas pu être enregistré.");
  }
}

async function requireAdmin(req: Request) {
  const { user, profile } = await getAuthenticatedUser(req);
  if (profile.role !== "admin") throw new Error("Accès réservé à l'administration.");
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "signup") {
      const username = normalizeUsername(body.username);
      const fullName = String(body.fullName ?? "").trim();
      const phoneNumber = String(body.phoneNumber ?? "").trim();
      const password = String(body.password ?? "");
      if (!validUsername(username)) return json({ error: "L'identifiant doit contenir 3 à 30 caractères : lettres, chiffres, point, tiret ou underscore." }, 400);
      if (fullName.length < 2 || fullName.length > 80) return json({ error: "Saisis ton nom complet (2 à 80 caractères)." }, 400);
      if (password.length < 8 || password.length > 72) return json({ error: "Le mot de passe doit contenir entre 8 et 72 caractères." }, 400);
      if (phoneNumber.length > 30) return json({ error: "Numéro de téléphone invalide." }, 400);

      const { data: existing } = await admin.from("profiles").select("id").ilike("username", username).maybeSingle();
      if (existing) return json({ error: "Cet identifiant est déjà utilisé. Choisis-en un autre." }, 409);

      const internalEmail = `${crypto.randomUUID()}@auth.bankdepreuves.invalid`;
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: internalEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, username, phone_number: phoneNumber },
      });
      if (createError || !created.user) return json({ error: createError?.message ?? "Création du compte impossible." }, 400);

      const { error: profileError } = await admin.from("profiles").update({
        username, phone_number: phoneNumber || null, display_name: fullName,
      }).eq("id", created.user.id);
      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id);
        return json({ error: "Le profil n'a pas pu être créé. Réessaie." }, 500);
      }
      return json({ success: true, message: "Compte créé. Tu peux maintenant te connecter avec ton identifiant." });
    }

    if (action === "login") {
      const username = normalizeUsername(body.username);
      const password = String(body.password ?? "");
      if (!validUsername(username) || !password) return json({ error: "Identifiant ou mot de passe incorrect." }, 401);
      const { data: profile } = await admin.from("profiles")
        .select("id,is_active").ilike("username", username).maybeSingle();
      if (!profile?.id || !profile.is_active) return json({ error: "Identifiant ou mot de passe incorrect." }, 401);
      const { data: authUser, error: userError } = await admin.auth.admin.getUserById(profile.id);
      if (userError || !authUser.user?.email) return json({ error: "Identifiant ou mot de passe incorrect." }, 401);
      const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: anonKey },
        body: JSON.stringify({ email: authUser.user.email, password }),
      });
      const session = await response.json();
      if (!response.ok) return json({ error: "Identifiant ou mot de passe incorrect." }, 401);
      return json({ session });
    }

    if (action === "request-reset") {
      const username = normalizeUsername(body.username);
      if (validUsername(username)) {
        const { data: profile } = await admin.from("profiles")
          .select("id,is_active").ilike("username", username).maybeSingle();
        if (profile?.id && profile.is_active) {
          const { data: pending } = await admin.from("password_reset_requests")
            .select("id").eq("user_id", profile.id).eq("status", "pending").maybeSingle();
          if (!pending) await admin.from("password_reset_requests").insert({ user_id: profile.id });
        }
      }
      return json({ success: true, message: "Si cet identifiant existe, la demande a été transmise à l'administration." });
    }

    if (action === "change-password") {
      const { user } = await getAuthenticatedUser(req);
      const currentPassword = String(body.currentPassword ?? "");
      const password = String(body.password ?? "");
      if (!currentPassword || currentPassword.length > 72) {
        return json({ error: "Saisis le mot de passe temporaire fourni par l’administration." }, 400);
      }
      if (password.length < 8 || password.length > 72) {
        return json({ error: "Le nouveau mot de passe doit contenir entre 8 et 72 caractères." }, 400);
      }
      const { data: current, error: getError } = await admin.auth.admin.getUserById(user.id);
      if (getError || !current.user) return json({ error: "Impossible de vérifier le compte." }, 500);
      const verifyResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: anonKey },
        body: JSON.stringify({ email: current.user.email, password: currentPassword }),
      });
      if (!verifyResponse.ok) return json({ error: "Le mot de passe temporaire fourni par l’administration est incorrect." }, 401);
      const appMetadata = { ...(current.user.app_metadata ?? {}), must_change_password: false };
      const { error } = await admin.auth.admin.updateUserById(user.id, {
        password, app_metadata: appMetadata,
      });
      if (error) return json({ error: "Le changement de mot de passe a échoué." }, 500);
      return json({ success: true, message: "Mot de passe modifié. Tu peux maintenant accéder à ton espace." });
    }


    if (action === "admin-site-control-get") {
      await requireAdmin(req);
      const { data, error } = await admin.from("site_control").select("*").eq("id", 1).single();
      if (error) return json({ error: "Impossible de charger les réglages du site." }, 500);
      return json({ settings: data });
    }

    if (action === "admin-site-control-update") {
      const actor = await requireAdmin(req);
      const maintenanceEnabled = body.maintenanceEnabled === true;
      const noticeEnabled = body.noticeEnabled === true;
      const maintenanceTitle = String(body.maintenanceTitle ?? "").trim().slice(0, 120);
      const maintenanceMessage = String(body.maintenanceMessage ?? "").trim().slice(0, 2000);
      const noticeTitle = String(body.noticeTitle ?? "").trim().slice(0, 120);
      const noticeMessage = String(body.noticeMessage ?? "").trim().slice(0, 2000);
      const noticeType = String(body.noticeType ?? "info");
      const startsAt = body.noticeStartsAt ? new Date(String(body.noticeStartsAt)) : null;
      const endsAt = body.noticeEndsAt ? new Date(String(body.noticeEndsAt)) : null;
      if (!maintenanceTitle || !maintenanceMessage) return json({ error: "Le titre et le message de maintenance sont obligatoires." }, 400);
      if (noticeEnabled && (!noticeTitle || !noticeMessage)) return json({ error: "Le titre et le contenu de l'annonce sont obligatoires." }, 400);
      if (!["info", "success", "warning", "danger"].includes(noticeType)) return json({ error: "Type de message invalide." }, 400);
      if ((startsAt && Number.isNaN(startsAt.getTime())) || (endsAt && Number.isNaN(endsAt.getTime()))) return json({ error: "Dates d'annonce invalides." }, 400);
      if (startsAt && endsAt && endsAt <= startsAt) return json({ error: "La fin de publication doit être postérieure au début." }, 400);
      const { data, error } = await admin.from("site_control").upsert({
        id: 1,
        maintenance_enabled: maintenanceEnabled,
        maintenance_title: maintenanceTitle,
        maintenance_message: maintenanceMessage,
        notice_enabled: noticeEnabled,
        notice_type: noticeType,
        notice_title: noticeTitle || "Information importante",
        notice_message: noticeMessage,
        notice_starts_at: startsAt?.toISOString() ?? null,
        notice_ends_at: endsAt?.toISOString() ?? null,
        updated_at: new Date().toISOString(),
        updated_by: actor.id,
      }, { onConflict: "id" }).select("*").single();
      if (error) {
        console.error("admin-site-control-update failed", error);
        return json({ error: "Impossible d'enregistrer les réglages du site." }, 500);
      }
      return json({ success: true, settings: data, message: "Les réglages du site ont été enregistrés." });
    }

    if (action === "admin-pending-documents") {
      await requirePermission(req, "review_documents");
      const { data: documents, error: documentsError } = await admin
        .from("documents")
        .select("id,title,description,document_type,exam_category,exam_category_label,exam_year,sequence_number,sequence_label,created_at,uploader_id,school_class_id,series_id,target_series_ids,subject_id,class_offering_id")
        .eq("status", "pending")
        .order("created_at", { ascending: true });
      if (documentsError) {
        console.error("admin-pending-documents: documents query failed", documentsError);
        return json({ error: "Impossible de charger les épreuves en attente : " + documentsError.message }, 500);
      }
      const rows = documents ?? [];
      if (!rows.length) return json({ documents: [] });
      const ids = (key: string) => [...new Set(rows.map((row: any) => row[key]).filter(Boolean))];
      const documentIds = ids("id");
      const userIds = ids("uploader_id");
      const classIds = ids("school_class_id");
      const seriesIds = [...new Set(rows.flatMap((row: any) => row.target_series_ids ?? (row.series_id ? [row.series_id] : [])))];
      const subjectIds = ids("subject_id");
      const offeringIds = ids("class_offering_id");
      const [profilesResult, classesResult, seriesResult, subjectsResult, offeringsResult, filesResult, linksResult] = await Promise.all([
        userIds.length ? admin.from("profiles").select("id,display_name,username").in("id", userIds) : Promise.resolve({ data: [], error: null }),
        classIds.length ? admin.from("school_classes").select("id,name").in("id", classIds) : Promise.resolve({ data: [], error: null }),
        seriesIds.length ? admin.from("series").select("id,name").in("id", seriesIds) : Promise.resolve({ data: [], error: null }),
        subjectIds.length ? admin.from("subjects").select("id,name").in("id", subjectIds) : Promise.resolve({ data: [], error: null }),
        offeringIds.length ? admin.from("class_offerings").select("id,display_name").in("id", offeringIds) : Promise.resolve({ data: [], error: null }),
        admin.from("document_files").select("document_id,original_name,storage_path,bucket_id,mime_type,file_role").in("document_id", documentIds),
        admin.from("document_classes").select("document_id,class_id").in("document_id", documentIds),
      ]);
      for (const [name, result] of [["profiles", profilesResult], ["classes", classesResult], ["series", seriesResult], ["subjects", subjectsResult], ["offerings", offeringsResult], ["files", filesResult], ["document_classes", linksResult]] as any[]) {
        if (result.error) console.error("admin-pending-documents: optional " + name + " lookup failed", result.error);
      }
      const byId = (items: any[] | null) => new Map((items ?? []).map((item: any) => [item.id, item]));
      const profiles = byId(profilesResult.data);
      const classes = byId(classesResult.data);
      const series = byId(seriesResult.data);
      const subjects = byId(subjectsResult.data);
      const offerings = byId(offeringsResult.data);
      const links = linksResult.data ?? [];
      const extraClassIds = [...new Set(links.map((link: any) => link.class_id).filter(Boolean))];
      const extraClassesResult = extraClassIds.length
        ? await admin.from("school_classes").select("id,name").in("id", extraClassIds)
        : { data: [], error: null };
      if (extraClassesResult.error) console.error("admin-pending-documents: extra classes lookup failed", extraClassesResult.error);
      const extraClasses = byId(extraClassesResult.data);
      const filesByDocument = new Map<string, any[]>();
      for (const file of filesResult.data ?? []) {
        const current = filesByDocument.get(file.document_id) ?? [];
        current.push(file);
        filesByDocument.set(file.document_id, current);
      }
      const classesByDocument = new Map<string, any[]>();
      for (const link of links) {
        const current = classesByDocument.get(link.document_id) ?? [];
        const schoolClass = extraClasses.get(link.class_id);
        if (schoolClass) current.push({ school_classes: { name: schoolClass.name } });
        classesByDocument.set(link.document_id, current);
      }
      const docs = await Promise.all(rows.map(async (doc: any) => {
        const documentFiles = filesByDocument.get(doc.id) ?? [];
        const fileUrls = await Promise.all(documentFiles.map(async (file: any) => {
          const signed = await admin.storage.from(file.bucket_id).createSignedUrl(file.storage_path, 3600);
          if (signed.error) {
            console.error("admin-pending-documents: signed URL failed", file.storage_path, signed.error);
            return { ...file, url: null };
          }
          return { ...file, url: signed.data?.signedUrl ?? null };
        }));
        const primaryFile = fileUrls.find((file: any) => file.file_role === "sujet") ?? fileUrls[0] ?? null;
        return {
          ...doc,
          profiles: profiles.get(doc.uploader_id) ?? null,
          school_classes: classes.get(doc.school_class_id) ?? null,
          series: series.get(doc.series_id) ?? null,
          series_names: (doc.target_series_ids ?? (doc.series_id ? [doc.series_id] : [])).map((id: string) => series.get(id)?.name).filter(Boolean),
          subjects: subjects.get(doc.subject_id) ?? null,
          class_offerings: offerings.get(doc.class_offering_id) ?? null,
          document_classes: classesByDocument.get(doc.id) ?? [],
          document_files: fileUrls,
          fileUrl: primaryFile?.url ?? null,
        };
      }));
      return json({ documents: docs });
    }
    if (action === "admin-document-activity") {
      await requireAdmin(req);
      const { data, error } = await admin.from("document_activity_log")
        .select("id,document_id,document_title,actor_id,actor_label,action,before_data,after_data,details,created_at")
        .order("created_at", { ascending: false }).limit(300);
      if (error) return json({ error: "Impossible de charger le journal de traçabilité." }, 500);
      return json({ activity: data ?? [] });
    }

    if (action === "admin-document-history") {
      await requireAdmin(req);
      const documentId = String(body.documentId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(documentId)) return json({ error: "Identifiant d'épreuve invalide." }, 400);
      const { data, error } = await admin.from("document_activity_log")
        .select("id,document_id,document_title,actor_id,actor_label,action,before_data,after_data,details,created_at")
        .eq("document_id", documentId).order("created_at", { ascending: false }).limit(100);
      if (error) return json({ error: "Impossible de charger l'historique de cette épreuve." }, 500);
      return json({ history: data ?? [] });
    }

    if (action === "admin-set-document-status") {
      const actor = await requireAdmin(req);
      const documentId = String(body.documentId ?? "");
      const nextStatus = String(body.status ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(documentId) || !["pending", "published"].includes(nextStatus)) {
        return json({ error: "Épreuve ou statut invalide." }, 400);
      }
      const { data: before, error: readError } = await admin.from("documents").select("*").eq("id", documentId).maybeSingle();
      if (readError || !before) return json({ error: "Épreuve introuvable." }, 404);
      if (before.status === nextStatus) return json({ success: true, message: "Le statut est déjà à jour." });
      const now = new Date().toISOString();
      const statusUpdate = {
        status: nextStatus,
        reviewer_id: actor.id,
        review_note: null,
        published_at: nextStatus === "published" ? (before.published_at || now) : null,
        updated_at: now,
      };
      const { data: after, error: statusError } = await admin.from("documents").update(statusUpdate)
        .eq("id", documentId).select("*").maybeSingle();
      if (statusError || !after) return json({ error: "Impossible de modifier le statut de publication." }, 500);
      await recordDocumentActivity(actor.id, documentId, before.title, nextStatus === "published" ? "published" : "unpublished", before, after);
      return json({ success: true, message: nextStatus === "published" ? "Épreuve publiée." : "Épreuve retirée de la bibliothèque et remise en attente." });
    }

    if (action === "admin-review-document") {
      const reviewer=await requirePermission(req,"review_documents");
      const id=String(body.documentId||"");
      const decision=String(body.decision||"");
      const reviewNote=String(body.reviewNote||"").trim();
      if(!/^[0-9a-f-]{36}$/i.test(id)||!["publish","reject"].includes(decision))return json({error:"Document ou décision invalide."},400);
      if(decision==="reject"&&(reviewNote.length<3||reviewNote.length>1000))return json({error:"Indique un motif de refus (3 à 1 000 caractères)."},400);
      const {data:before,error:beforeError}=await admin.from("documents").select("*").eq("id",id).maybeSingle();
      if(beforeError||!before)return json({error:"Épreuve introuvable."},404);
      const update={status:decision==="publish"?"published":"rejected",reviewer_id:reviewer.id,review_note:decision==="publish"?null:reviewNote,published_at:decision==="publish"?new Date().toISOString():null,updated_at:new Date().toISOString()};
      const {data:updated,error}=await admin.from("documents").update(update).eq("id",id).eq("status","pending").select("*").maybeSingle();
      if(error)return json({error:"Impossible d'enregistrer la décision."},500);
      if(!updated)return json({error:"Cette épreuve n'est plus en attente. Actualise la liste."},409);
      await recordDocumentActivity(reviewer.id,id,before.title,decision==="publish"?"published":"rejected",before,updated,{reviewNote:decision==="reject"?reviewNote:null});
      return json({success:true,message:decision==="publish"?"Document publié.":"Document refusé."});
    }


    if (action === "admin-update-document") {
      const actor = await requireAdmin(req);
      const documentId = String(body.documentId ?? "");
      const updates = body.updates && typeof body.updates === "object" ? body.updates : {};
      const newFiles = Array.isArray(body.newFiles) ? body.newFiles : [];
      if (!/^[0-9a-f-]{36}$/i.test(documentId)) return json({ error: "Identifiant d'épreuve invalide." }, 400);
      if (newFiles.length > 2) return json({ error: "Deux fichiers maximum par modification." }, 400);
      const roles = newFiles.map((f: any) => String(f.role ?? ""));
      if (roles.some((r: string) => !["sujet", "corrige"].includes(r)) || new Set(roles).size !== roles.length) {
        return json({ error: "Chaque fichier doit avoir un rôle unique : sujet ou corrigé." }, 400);
      }
      const { data: current, error: currentError } = await admin.from("documents")
        .select("*").eq("id", documentId).maybeSingle();
      if (currentError || !current) return json({ error: "Épreuve introuvable." }, 404);

      const title = String(updates.title ?? "").trim();
      const description = String(updates.description ?? "").trim();
      const documentType = String(updates.document_type ?? "");
      const classId = updates.school_class_id ? String(updates.school_class_id) : null;
      const subjectId = updates.subject_id ? String(updates.subject_id) : null;
      const seriesIds = Array.isArray(updates.target_series_ids)
        ? [...new Set(updates.target_series_ids.map((x: unknown) => String(x)))] : [];
      const examYear = updates.exam_year === "" || updates.exam_year == null ? null : Number(updates.exam_year);
      const sequence = updates.sequence_number === "" || updates.sequence_number == null ? null : Number(updates.sequence_number);
      const sequenceLabel = String(updates.sequence_label ?? "").trim();
      const examCategory = String(updates.exam_category ?? "entrainement");
      const examCategoryLabel = String(updates.exam_category_label ?? "").trim();
      if (!title || title.length > 160 || description.length > 3000) return json({ error: "Le titre ou la description est invalide." }, 400);
      if (!["sujet", "corrige", "cours", "autre"].includes(documentType)) return json({ error: "Type de document invalide." }, 400);
      if (!["officiel", "blanc", "entrainement", "autre"].includes(examCategory)) return json({ error: "Nature de l’épreuve invalide." }, 400);
      if (sequenceLabel.length > 100 || examCategoryLabel.length > 120) return json({ error: "Une précision est trop longue." }, 400);
      if (examYear !== null && (!Number.isInteger(examYear) || examYear < 1950 || examYear > 2150)) return json({ error: "Année invalide." }, 400);
      if (sequence !== null && (!Number.isInteger(sequence) || sequence < 1 || sequence > 5)) return json({ error: "La séquence doit être comprise entre 1 et 5." }, 400);
      if (seriesIds.length > 8 || seriesIds.some((id: string) => !/^[0-9a-f-]{36}$/i.test(id))) return json({ error: "Sélection de séries invalide." }, 400);

      if (classId) {
        const { data: schoolClass } = await admin.from("school_classes").select("id").eq("id", classId).maybeSingle();
        if (!schoolClass) return json({ error: "Classe introuvable." }, 400);
      }
      if (subjectId) {
        const { data: subject } = await admin.from("subjects").select("id").eq("id", subjectId).maybeSingle();
        if (!subject) return json({ error: "Matière introuvable." }, 400);
      }
      if (seriesIds.length) {
        if (!classId) return json({ error: "Choisis une classe avant les séries." }, 400);
        const { data: offerings, error: offeringError } = await admin.from("class_offerings")
          .select("series_id").eq("class_id", classId).eq("is_active", true).in("series_id", seriesIds);
        if (offeringError || new Set((offerings ?? []).map((o: any) => o.series_id)).size !== seriesIds.length) {
          return json({ error: "Une ou plusieurs séries ne correspondent pas à la classe choisie." }, 400);
        }
      }

      const update = {
        title, description: description || null, document_type: documentType,
        school_class_id: classId, subject_id: subjectId,
        series_id: seriesIds[0] ?? null, target_series_ids: seriesIds,
        class_offering_id: null, exam_year: examYear, sequence_number: sequence,
        sequence_label: sequenceLabel || null, exam_category: examCategory,
        exam_category_label: examCategory === "autre" ? (examCategoryLabel || null) : null,
        updated_at: new Date().toISOString(),
      };
      const { error: updateError } = await admin.from("documents").update(update).eq("id", documentId);
      if (updateError) {
        console.error("admin-update-document metadata update failed", updateError);
        return json({ error: "Impossible d'enregistrer les informations de l'épreuve." }, 500);
      }
      if (classId) {
        const { error: classLinkError } = await admin.from("document_classes")
          .upsert({ document_id: documentId, class_id: classId }, { onConflict: "document_id,class_id", ignoreDuplicates: true });
        if (classLinkError) console.error("admin-update-document class link failed", classLinkError);
      }

      for (const file of newFiles) {
        const role = String(file.role);
        const path = String(file.storage_path ?? "");
        const bucket = String(file.bucket_id ?? "documents");
        const originalName = String(file.original_name ?? "").slice(0, 255);
        const mime = String(file.mime_type ?? "");
        const size = Number(file.file_size);
        const hash = file.sha256 ? String(file.sha256) : null;
        if (bucket !== "documents" || !path.startsWith(actor.id + "/") || !originalName ||
            !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(mime) ||
            !Number.isInteger(size) || size < 1 || size > 20 * 1024 * 1024) {
          return json({ error: "Un fichier ajouté est invalide ou n'a pas été téléversé par cet administrateur." }, 400);
        }
        const { data: existingFiles, error: filesError } = await admin.from("document_files")
          .select("id,uploader_id,bucket_id,storage_path,original_name,mime_type,file_size,sha256,file_role")
          .eq("document_id", documentId).eq("file_role", role);
        if (filesError) return json({ error: "Impossible de lire les fichiers actuels." }, 500);
        if (existingFiles?.length) {
          const historyRows = existingFiles.map((old: any) => ({
            document_id: documentId, original_file_id: old.id, uploader_id: old.uploader_id,
            bucket_id: old.bucket_id, storage_path: old.storage_path, original_name: old.original_name,
            mime_type: old.mime_type, file_size: old.file_size, sha256: old.sha256,
            file_role: old.file_role, replaced_by: actor.id,
          }));
          const { error: historyError } = await admin.from("document_file_history").insert(historyRows);
          if (historyError) return json({ error: "Impossible de conserver l'ancienne version du fichier." }, 500);
        }
        const { error: insertError } = await admin.from("document_files").insert({
          document_id: documentId, uploader_id: actor.id, bucket_id: bucket,
          storage_path: path, original_name: originalName, mime_type: mime,
          file_size: size, sha256: hash, file_role: role,
        });
        if (insertError) {
          console.error("admin-update-document file insert failed", insertError);
          return json({ error: "Le nouveau fichier n'a pas pu être associé à l'épreuve." }, 500);
        }
        if (existingFiles?.length) {
          const { error: deleteOldError } = await admin.from("document_files").delete()
            .in("id", existingFiles.map((old: any) => old.id));
          if (deleteOldError) return json({ error: "Le nouveau fichier est enregistré, mais l'ancien lien n'a pas pu être remplacé." }, 500);
        }
      }
      const { data: updatedDocument, error: updatedReadError } = await admin.from("documents")
        .select("*").eq("id", documentId).maybeSingle();
      if (updatedReadError || !updatedDocument) return json({ error: "Épreuve modifiée, mais impossible de relire sa fiche pour l'historique." }, 500);
      await recordDocumentActivity(actor.id, documentId, title, "updated", current, updatedDocument, {
        changedFields: Object.keys(update).filter((key) => (current as any)[key] !== (update as any)[key]),
        replacedFiles: roles,
      });
      return json({ success: true, message: "Épreuve mise à jour. Les anciennes pièces jointes sont conservées dans l'historique." });
    }

    if (action === "admin-delete-document") {
      const actor = await requireAdmin(req);
      const documentId = String(body.documentId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(documentId)) return json({ error: "Identifiant d'épreuve invalide." }, 400);
      const { data: documentBefore, error: documentReadError } = await admin.from("documents").select("*").eq("id", documentId).maybeSingle();
      if (documentReadError || !documentBefore) return json({ error: "Épreuve introuvable." }, 404);
      const { data: currentFiles, error: filesError } = await admin.from("document_files")
        .select("bucket_id,storage_path").eq("document_id", documentId);
      const { data: historyFiles, error: historyError } = await admin.from("document_file_history")
        .select("bucket_id,storage_path").eq("document_id", documentId);
      if (filesError || historyError) return json({ error: "Impossible de préparer la suppression des fichiers." }, 500);
      const grouped = new Map<string, string[]>();
      for (const file of [...(currentFiles ?? []), ...(historyFiles ?? [])]) {
        const list = grouped.get(file.bucket_id) ?? [];
        if (!list.includes(file.storage_path)) list.push(file.storage_path);
        grouped.set(file.bucket_id, list);
      }
      for (const [bucket, paths] of grouped) {
        const { error } = await admin.storage.from(bucket).remove(paths);
        if (error) {
          console.error("admin-delete-document storage cleanup failed", error);
          return json({ error: "Les fichiers n'ont pas pu être supprimés. L'épreuve a été conservée." }, 500);
        }
      }
      const { data: deleted, error: deleteError } = await admin.from("documents")
        .delete().eq("id", documentId).select("id").maybeSingle();
      if (deleteError) return json({ error: "Les fichiers ont été supprimés, mais la fiche n'a pas pu être supprimée." }, 500);
      if (!deleted) return json({ error: "Épreuve introuvable." }, 404);
      await recordDocumentActivity(actor.id, documentId, documentBefore.title, "deleted", documentBefore, null, {
        removedFiles: (currentFiles ?? []).length,
        archivedFiles: (historyFiles ?? []).length,
      });
      return json({ success: true, message: "Épreuve et fichiers associés supprimés. L'action reste inscrite dans le journal d'audit." });
    }

    if (action === "authorized-users-list") {
      await requirePermission(req, "manage_users");
      const { data, error } = await admin.from("profiles").select("id,display_name,username,role,is_active").neq("role","admin").order("display_name").limit(400);
      if (error) return json({error:"Impossible de charger les comptes."},500);
      return json({users:data||[]});
    }
    if (action === "authorized-user-status") {
      const actor=await requirePermission(req,"manage_users");
      const userId=String(body.userId||"");
      const active=body.active===true;
      if(!userId||userId===actor.id)return json({error:"Modification de ce compte interdite."},400);
      const {data:target,error:readError}=await admin.from("profiles").select("id,role").eq("id",userId).maybeSingle();
      if(readError||!target||target.role==="admin")return json({error:"Compte introuvable ou non modifiable."},404);
      const {error}=await admin.from("profiles").update({is_active:active}).eq("id",userId);
      if(error)return json({error:"Impossible de changer le statut du compte."},500);
      return json({success:true,message:active?"Compte réactivé.":"Compte désactivé."});
    }

    if (action === "admin-users-list") {
      await requireAdmin(req);
      const { data, error } = await admin.from("profiles")
        .select("id,display_name,username,phone_number,role,is_active,created_at")
        .order("created_at", { ascending: false }).limit(300);
      if (error) return json({ error: "Impossible de charger les utilisateurs." }, 500);
      return json({ users: data ?? [] });
    }

    if (action === "admin-user-rights") {
      const adminUser = await requireAdmin(req);
      const userId = String(body.userId ?? "");
      const rights = Array.isArray(body.permissions) ? body.permissions : [];
      const allowed = ["review_documents","manage_users","reset_passwords"];
      if (!userId || rights.some((r:string)=>!allowed.includes(r))) return json({ error: "Utilisateur ou permissions invalides." }, 400);
      const { data: target } = await admin.from("profiles").select("id,role").eq("id",userId).maybeSingle();
      if (!target || target.role === "admin") return json({ error: "Utilisateur introuvable ou administrateur non modifiable." }, 404);
      const { error: delError } = await admin.from("user_permissions").delete().eq("user_id",userId);
      if (delError) return json({ error: "Impossible de modifier les permissions." }, 500);
      if (rights.length) {
        const { error } = await admin.from("user_permissions").insert(rights.map((permission:string)=>({user_id:userId,permission,granted_by:adminUser.id})));
        if (error) return json({ error: "Échec de l'enregistrement des permissions." }, 500);
      }
      return json({ success:true, message:"Permissions utilisateur mises à jour." });
    }

    if (action === "admin-list") {
      await requireAdmin(req);
      const { data, error } = await admin.from("password_reset_requests")
        .select("id,status,created_at,profiles!password_reset_requests_user_id_fkey(display_name,username,phone_number)")
        .eq("status", "pending").order("created_at", { ascending: true });
      if (error) return json({ error: "Impossible de charger les demandes." }, 500);
      return json({ requests: data ?? [] });
    }

    if (action === "admin-reset") {
      const reviewer = await requireAdmin(req);
      const requestId = String(body.requestId ?? "");
      const decision = String(body.decision ?? "approve");
      if (!/^[0-9a-f-]{36}$/i.test(requestId) || !["approve", "reject"].includes(decision)) {
        return json({ error: "Demande ou décision invalide." }, 400);
      }
      const { data: request } = await admin.from("password_reset_requests")
        .select("id,user_id,status").eq("id", requestId).maybeSingle();
      if (!request || request.status !== "pending") return json({ error: "Cette demande n'est plus en attente." }, 404);

      if (decision === "reject") {
        const { error } = await admin.from("password_reset_requests").update({
          status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: reviewer.id,
        }).eq("id", requestId).eq("status", "pending");
        if (error) return json({ error: "Impossible de clôturer cette demande." }, 500);
        return json({ success: true, message: "Demande refusée." });
      }

      const bytes = crypto.getRandomValues(new Uint8Array(18));
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@";
      const temporaryPassword = Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
      const { data: target, error: targetError } = await admin.auth.admin.getUserById(request.user_id);
      if (targetError || !target.user) return json({ error: "Compte utilisateur introuvable." }, 404);
      const appMetadata = { ...(target.user.app_metadata ?? {}), must_change_password: true };
      const { error: resetError } = await admin.auth.admin.updateUserById(request.user_id, {
        password: temporaryPassword, app_metadata: appMetadata,
      });
      if (resetError) return json({ error: "La réinitialisation a échoué." }, 500);

      const { error: updateError } = await admin.from("password_reset_requests").update({
        status: "approved", reviewed_at: new Date().toISOString(), reviewed_by: reviewer.id,
      }).eq("id", requestId).eq("status", "pending");
      if (updateError) {
        return json({
          success: true, temporaryPassword,
          message: "Mot de passe réinitialisé, mais la demande n'a pas pu être clôturée. Transmets immédiatement le mot de passe à l'utilisateur et signale le problème à l'administrateur technique.",
        });
      }
      return json({
        success: true, temporaryPassword,
        message: "Mot de passe temporaire généré. Transmets-le à l'utilisateur par un canal privé ; il devra le modifier à sa prochaine connexion.",
      });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Une erreur est survenue.";
    const status = message.includes("réservé") || message.includes("Connexion") || message.includes("Session") ? 403 : 400;
    return json({ error: message }, status);
  }
});
