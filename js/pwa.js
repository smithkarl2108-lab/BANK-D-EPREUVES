(() => {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(error => console.warn("PWA: service worker non enregistré", error)));
  let installPrompt = null;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Installer l'application";
  button.setAttribute("aria-label", "Installer BANK D'EPREUVES sur cet appareil");
  Object.assign(button.style, { position:"fixed", right:"18px", bottom:"18px", zIndex:"9999", border:"0", borderRadius:"999px", padding:"13px 18px", background:"#155078", color:"#fff", font:"600 14px system-ui,sans-serif", boxShadow:"0 8px 24px rgba(10,40,65,.22)", cursor:"pointer", display:"none" });
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(button));
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (!isStandalone()) button.style.display = "block";
  window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); installPrompt = event; button.style.display = "block"; });
  window.addEventListener("appinstalled", () => { installPrompt = null; button.style.display = "none"; });
  button.addEventListener("click", async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      if (isStandalone()) button.style.display = "none";
      return;
    }
    const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    alert(isiOS ? "Pour installer BANK D'EPREUVES : ouvre le menu Partager de Safari, puis choisis « Sur l'écran d'accueil »." : "Pour installer BANK D'EPREUVES, ouvre le menu de ton navigateur et choisis « Installer l'application » ou « Ajouter à l'écran d'accueil ».");
  });
})();
