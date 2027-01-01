(() => {
  const storageKey = "fmb-fixed-eligibility-v1";
  const statusMessage = (element, message, isError = false) => {
    element.textContent = message;
    element.dataset.error = String(isError);
  };
  function readReceipt() {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (!stored?.token || Date.now() - stored.savedAt > 25 * 60 * 1000) {
        sessionStorage.removeItem(storageKey);
        return "";
      }
      return stored.token;
    } catch {
      return "";
    }
  }

  const receiptInput = document.querySelector('input[name="eligibility_receipt"]');
  if (receiptInput) receiptInput.value = readReceipt();
  if (location.pathname === "/merci/" && new URLSearchParams(location.search).get("sent") === "1") {
    try { sessionStorage.removeItem(storageKey); } catch {}
  }

  const form = document.getElementById("eligibility-form");
  if (!form) return;
  const status = form.querySelector(".eligibility-status");
  const button = form.querySelector('button[type="submit"]');
  const results = document.getElementById("eligibility-results");
  const contactLink = document.getElementById("eligibility-contact");
  const messages = {
    address_incomplete: "Vérifiez l’adresse, le code postal et la commune.",
    geocoder_unavailable: "La vérification de l’adresse est momentanément indisponible.",
    commune_code_unavailable: "La commune n’a pas pu être identifiée avec certitude.",
    commune_not_found: "Aucune donnée de couverture n’est disponible pour cette commune.",
    source_rate_limited: "La source reçoit trop de demandes. Réessayez dans quelques instants.",
    source_invalid_response: "La source de couverture a renvoyé des données inattendues.",
    source_unavailable: "Les données de couverture sont momentanément indisponibles.",
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    button.disabled = true;
    statusMessage(status, "Recherche des données de couverture…");
    results.hidden = true;
    contactLink.hidden = true;
    try {
      const response = await fetch("/api/fixed-eligibility", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          street: fields.get("street"),
          postal_code: fields.get("postal_code"),
          city: fields.get("city"),
          consent: fields.get("consent") === "on",
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "source_unavailable");

      const result = body.result;
      document.getElementById("eligibility-result-title").textContent =
        `Couverture internet à ${result.commune}${result.departement ? ` (${result.departement})` : ""}`;
      document.getElementById("eligibility-result-meta").textContent =
        `${new Intl.NumberFormat("fr-FR").format(result.premises)} locaux · millésime ${result.millesime} · ${result.source} · agrégation Comparateur Internet · ${result.licence}`;
      document.getElementById("eligibility-source").href = result.sourceUrl;
      const list = document.getElementById("eligibility-technologies");
      list.replaceChildren();
      for (const technology of result.technologies) {
        const item = document.createElement("li");
        const label = document.createElement("strong");
        label.textContent = technology.label;
        const detail = document.createElement("span");
        detail.textContent = `${technology.coveragePercent.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % · ${new Intl.NumberFormat("fr-FR").format(technology.eligiblePremises)} locaux éligibles`;
        item.append(label, detail);
        list.append(item);
      }
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ token: body.receipt, savedAt: Date.now() }));
        contactLink.hidden = false;
      } catch {
        statusMessage(status, "Résultat affiché, mais votre navigateur ne permet pas de le joindre automatiquement à la demande.");
      }
      results.hidden = false;
      if (contactLink.hidden) {
        statusMessage(status, "Résultat affiché. Vous pouvez demander conseil, mais ce résultat ne sera pas joint automatiquement.");
      } else {
        statusMessage(status, "Résultat obtenu. Vous pouvez le joindre à votre demande de contact.");
      }
    } catch (error) {
      statusMessage(status, messages[error.message] || "La vérification n’a pas abouti. Réessayez plus tard.", true);
    } finally {
      button.disabled = false;
    }
  });
})();
