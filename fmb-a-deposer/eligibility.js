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
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    const ptoInput = document.querySelector('input[name="pto"]');
    if (ptoInput && stored?.pto) ptoInput.value = stored.pto;
  } catch {}
  if (location.pathname === "/merci/" && new URLSearchParams(location.search).get("sent") === "1") {
    try { sessionStorage.removeItem(storageKey); } catch {}
  }

  const form = document.getElementById("eligibility-form");
  if (!form) return;
  const status = form.querySelector(".eligibility-status");
  const button = form.querySelector('button[type="submit"]');
  const results = document.getElementById("eligibility-results");
  const contactLink = document.getElementById("eligibility-contact");
  const modeButtons = Array.from(form.querySelectorAll(".eligibility-mode"));
  const addressFields = Array.from(form.querySelectorAll(".address-field"));
  const ptoField = form.querySelector(".pto-field");
  let searchMode = "address";

  function setSearchMode(mode) {
    searchMode = mode;
    modeButtons.forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    addressFields.forEach((field) => {
      field.hidden = mode !== "address";
      field.querySelectorAll("input").forEach((input) => {
        input.required = mode === "address";
      });
    });
    ptoField.hidden = mode !== "pto";
    ptoField.querySelector("input").required = mode === "pto";
  }

  modeButtons.forEach((button) => button.addEventListener("click", () => setSearchMode(button.dataset.mode)));
  setSearchMode("address");
  const messages = {
    address_incomplete: "Vérifiez l’adresse, le code postal et la commune.",
    pto_incomplete: "Saisissez une référence PTO complète.",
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
          query_type: searchMode,
          street: fields.get("street"),
          postal_code: fields.get("postal_code"),
          city: fields.get("city"),
          pto: fields.get("pto"),
          consent: fields.get("consent") === "on",
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "source_unavailable");

      const result = body.result;
      if (result.queryType === "pto") {
        document.getElementById("eligibility-result-title").textContent =
          "Référence PTO enregistrée";
        document.getElementById("eligibility-result-meta").textContent =
          "La référence doit être vérifiée auprès de l’opérateur pour confirmer une offre disponible.";
      } else {
        const ftth = (result.technologies || []).find((technology) => technology.key === "ftth");
        const eligible = Boolean(ftth && ftth.coveragePercent > 0);
        document.getElementById("eligibility-result-title").textContent =
          eligible ? "Fibre potentiellement disponible" : "Fibre non identifiée";
        document.getElementById("eligibility-result-meta").textContent =
          eligible
            ? "Selon les données disponibles pour cette commune. Confirmez l’éligibilité exacte auprès de l’opérateur."
            : "Aucune couverture fibre n’est identifiée pour cette commune. Vérifiez l’adresse exacte avec un opérateur.";
      }
      const list = document.getElementById("eligibility-technologies");
      list.replaceChildren();
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({
          token: body.receipt || "",
          pto: result.queryType === "pto" ? result.pto : "",
          savedAt: Date.now(),
        }));
        const ptoInput = document.querySelector('input[name="pto"]');
        if (ptoInput && result.queryType === "pto") ptoInput.value = result.pto;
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
