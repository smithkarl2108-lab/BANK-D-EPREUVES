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
      const password = String(body.password ?? "");
      if (password.length < 8 || password.length > 72) {
        return json({ error: "Le nouveau mot de passe doit contenir entre 8 et 72 caractères." }, 400);
      }
      const { data: current, error: getError } = await admin.auth.admin.getUserById(user.id);
      if (getError || !current.user) return json({ error: "Impossible de vérifier le compte." }, 500);
      const appMetadata = { ...(current.user.app_metadata ?? {}), must_change_password: false };
      const { error } = await admin.auth.admin.updateUserById(user.id, {
        password, app_metadata: appMetadata,
      });
      if (error) return json({ error: "Le changement de mot de passe a échoué." }, 500);
      return json({ success: true, message: "Mot de passe modifié. Tu peux maintenant accéder à ton espace." });
    }


    if (action === "admin-pending-documents") {
      await requirePermission(req, "review_documents");

      // Charger les tables séparément évite les erreurs de résolution des relations
      // imbriquées PostgREST et permet de garder une réponse stable pour l'interface.
      const { data: documents, error: documentsError } = await admin
        .from("documents")
        .select("id,title,description,document_type,exam_year,sequence_number,created_at,uploader_id,school_class_id,series_id,subject_id,class_offering_id")
        .eq("status", "pending")
        .order("created_at", { ascending: true });

      if (documentsError) {
        console.error("admin-pending-documents: documents query failed", documentsError);
        return json({ error: "Impossible de charger les épreuves en attente." }, 500);
      }

      const rows = documents ?? [];
      if (!rows.length) return json({ documents: [] });

      const ids = (key: string) => [...new Set(rows.map((row: any) => row[key]).filter(Boolean))];
      const documentIds = ids("id");
      const userIds = ids("uploader_id");
      const classIds = [...new Set([...ids("school_class_id")])];

      const [profilesResult, classesResult, seriesResult, subjectsResult, offeringsResult, filesResult, linksResult] = await Promise.all([
        userIds.length ? admin.from("profiles").select("id,display_name,username").in("id", userIds) : Promise.resolve({ data: [], error: null }),
        classIds.length ? admin.from("school_classes").select("id,name").in("id", classIds) : Promise.resolve({ data: [], error: null }),
        ids("series_id").length ? admin.from("series").select("id,name").in("id", ids("series_id")) : Promise.resolve({ data: [], error: null }),
        ids("subject_id").length ? admin.from("subjects").select("id,name").in("id", ids("subject_id")) : Promise.resolve({ data: [], error: null }),
        ids("class_offering_id").length ? admin.from("class_offerings").select("id,display_name").in("id", ids("class_offering_id")) : Promise.resolve({ data: [], error: null }),
        admin.from("document_files").select("document_id,original_name,storage_path,bucket_id,mime_type").in("document_id", documentIds),
        admin.from("document_classes").select("document_id,class_id").in("document_id", documentIds),
      ]);

      const related = [profilesResult, classesResult, seriesResult, subjectsResult, offeringsResult, filesResult, linksResult];
      const failed = related.find((result: any) => result.error);
      if (failed) {
        console.error("admin-pending-documents: related data query failed", failed.error);
        return json({ error: "Impossible de charger les détails des épreuves en attente." }, 500);
      }

      const byId = (items: any[] | null) => new Map((items ?? []).map((item: any) => [item.id, item]));
      const profiles = byId(profilesResult.data);
      const classes = byId(classesResult.data);
      const series = byId(seriesResult.data);
      const subjects = byId(subjectsResult.data);
      const offerings = byId(offeringsResult.data);
      const extraClassIds = [...new Set((linksResult.data ?? []).map((link: any) => link.class_id).filter(Boolean))];
      const extraClassesResult = extraClassIds.length
        ? await admin.from("school_classes").select("id,name").in("id", extraClassIds)
        : { data: [], error: null };
      if (extraClassesResult.error) {
        console.error("admin-pending-documents: extra classes query failed", extraClassesResult.error);
        return json({ error: "Impossible de charger les classes des épreuves." }, 500);
      }
      const extraClasses = byId(extraClassesResult.data);
      const filesByDocument = new Map<string, any[]>();
      for (const file of filesResult.data ?? []) {
        const current = filesByDocument.get(file.document_id) ?? [];
        current.push(file);
        filesByDocument.set(file.document_id, current);
      }
      const classesByDocument = new Map<string, any[]>();
      for (const link of linksResult.data ?? []) {
        const current = classesByDocument.get(link.document_id) ?? [];
        const schoolClass = extraClasses.get(link.class_id);
        if (schoolClass) current.push({ school_classes: { name: schoolClass.name } });
        classesByDocument.set(link.document_id, current);
      }

      const docs = await Promise.all(rows.map(async (doc: any) => {
        const documentFiles = filesByDocument.get(doc.id) ?? [];
        const file = documentFiles[0];
        let fileUrl = null;
        if (file) {
          const signed = await admin.storage.from(file.bucket_id).createSignedUrl(file.storage_path, 3600);
          if (!signed.error) fileUrl = signed.data?.signedUrl ?? null;
          else console.error("admin-pending-documents: signed URL failed", signed.error);
        }
        return {
          ...doc,
          profiles: profiles.get(doc.uploader_id) ?? null,
          school_classes: classes.get(doc.school_class_id) ?? null,
          series: series.get(doc.series_id) ?? null,
          subjects: subjects.get(doc.subject_id) ?? null,
          class_offerings: offerings.get(doc.class_offering_id) ?? null,
          document_classes: classesByDocument.get(doc.id) ?? [],
          document_files: documentFiles,
          fileUrl,
        };
      }));

      return json({ documents: docs });
    }
    if (action === "admin-review-document") {
      const reviewer=await requirePermission(req,"review_documents");
      const id=String(body.documentId||"");
      const decision=String(body.decision||"");
      const reviewNote=String(body.reviewNote||"").trim();
      if(!/^[0-9a-f-]{36}$/i.test(id)||!["publish","reject"].includes(decision))return json({error:"Document ou décision invalide."},400);
      if(decision==="reject"&&(reviewNote.length<3||reviewNote.length>1000))return json({error:"Indique un motif de refus (3 à 1 000 caractères)."},400);
      const update={status:decision==="publish"?"published":"rejected",reviewer_id:reviewer.id,review_note:decision==="publish"?null:reviewNote,published_at:decision==="publish"?new Date().toISOString():null};
      const {data:updated,error}=await admin.from("documents").update(update).eq("id",id).eq("status","pending").select("id").maybeSingle();
      if(error)return json({error:"Impossible d'enregistrer la décision."},500);
      if(!updated)return json({error:"Cette épreuve n'est plus en attente. Actualise la liste."},409);
      return json({success:true,message:decision==="publish"?"Document publié.":"Document refusé."});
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
