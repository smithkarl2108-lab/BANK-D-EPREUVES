/* Espace privé, changement obligatoire après reset et gestion admin. */
"use strict";
(async () => {
  const config = window.BANK_SUPABASE_CONFIG;
  const lib = window.supabase;
  const message = document.getElementById("accountMessage");
  const say = (text, type = "info") => {
    message.textContent = text;
    message.className = "auth-message " + type;
    message.hidden = false;
  };
  if (!config || !lib?.createClient) {
    say("Le service de compte est indisponible.", "error");
    return;
  }

  const client = lib.createClient(config.url, config.publishableKey);
  const endpoint = config.url + "/functions/v1/account";
  const { data: { session } } = await client.auth.getSession();
  if (!session) {
    window.location.replace("connexion.html");
    return;
  }

  const { data: profile, error } = await client.from("profiles")
    .select("display_name,username,role,is_active")
    .eq("id", session.user.id).single();

  if (error || !profile) {
    say("Ton profil n'est pas encore disponible. Contacte l'administration.", "error");
    return;
  }
  if (!profile.is_active) {
    await client.auth.signOut();
    say("Ce compte est désactivé. Contacte l'administration.", "error");
    return;
  }


  if (session.user.app_metadata?.must_change_password === true) {
    // Révéler la page de changement de mot de passe ; le tableau de bord reste masqué.
    document.body.classList.remove("auth-routing-pending");
    document.getElementById("changePasswordPanel").hidden = false;
    document.getElementById("accountCard").hidden = true;
    document.getElementById("changePasswordForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const currentPassword = document.getElementById("currentTemporaryPassword").value;
      const password = document.getElementById("newPassword").value;
      const confirmation = document.getElementById("confirmNewPassword").value;
      if (!currentPassword) return say("Saisis d’abord le mot de passe temporaire fourni par l’administration.", "error");
      if (password !== confirmation) return say("Les deux mots de passe ne correspondent pas.", "error");
      const button = event.currentTarget.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const { data: { session: currentSession } } = await client.auth.getSession();
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: config.publishableKey,
            Authorization: "Bearer " + currentSession.access_token,
          },
          body: JSON.stringify({ action: "change-password", currentPassword, password })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Le changement de mot de passe a échoué.");
        say(result.message, "success");
        await client.auth.refreshSession();
        window.location.reload();
      } catch (error) {
        say(error.message, "error");
        button.disabled = false;
      }
    });
    return;
  }

  if (profile.role === "admin") { window.location.replace("admin.html"); return; }

  // Afficher l'espace utilisateur uniquement après validation du compte et du rôle.
  document.body.classList.remove("auth-routing-pending");
  const dashboardCard = document.getElementById("accountCard");
  dashboardCard.hidden = false;
  if (typeof window.initUserDashboard === "function") {
    await window.initUserDashboard({ client, profile, session });
  }

  document.getElementById("logoutButton")?.addEventListener("click", async () => {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) say("La déconnexion a échoué : " + error.message, "error");
    else window.location.replace("connexion.html");
  });
})().catch((error) => {
  document.body.classList.remove("auth-routing-pending");
  const message = document.getElementById("accountMessage");
  if (message) {
    message.textContent = "Une erreur empêche le chargement de ton espace : " + (error?.message || "réessaie dans quelques instants.");
    message.className = "auth-message error";
    message.hidden = false;
  }
});
