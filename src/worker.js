const MAX_BODY_BYTES = 12_000;
const MAX_FIELD_LENGTHS = {
  name: 120, email: 254, phone: 30, request_type: 80, street: 180,
  address_extra: 180, postal_code: 5, city: 100, pto: 80, operator: 160, message: 3000,
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function htmlMessage(title, message, status = 400) {
  const safeTitle = String(title).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const safeMessage = String(message).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safeTitle}</title><main><h1>${safeTitle}</h1><p>${safeMessage}</p><p><a href="/contact/">Retour au formulaire</a></p></main></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function clean(value, maxLength) {
  return String(value ?? "").trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, maxLength);
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  const configured = (env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
  if (!origin || !configured.includes(origin)) return null;
  return origin;
}

async function handleLead(request, env) {
  const origin = allowedOrigin(request, env);
  if (!origin) return htmlMessage("Demande non acceptée", "L'origine de la requête n'est pas autorisée.", 403);

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) return htmlMessage("Formulaire trop volumineux", "Réduisez le contenu du formulaire et réessayez.", 413);

  let form;
  try {
    form = await request.formData();
  } catch {
    return htmlMessage("Formulaire invalide", "Impossible de lire les champs envoyés.");
  }

  // Honeypot: silently discard automated submissions.
  if (clean(form.get("website"), 200)) return Response.redirect(new URL("/merci/?sent=1", origin), 303);

  const lead = {};
  for (const [key, maxLength] of Object.entries(MAX_FIELD_LENGTHS)) {
    lead[key] = clean(form.get(key), maxLength);
  }

  if (!lead.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) {
    return htmlMessage("Informations manquantes", "Indiquez votre nom et une adresse e-mail valide.");
  }
  if (!/^\d{5}$/.test(lead.postal_code) || !lead.city || !lead.request_type) {
    return htmlMessage("Informations manquantes", "Le type de demande, le code postal et la commune sont obligatoires.");
  }
  if (form.get("consent") !== "yes") {
    return htmlMessage("Consentement requis", "Vous devez accepter l'utilisation de vos informations pour traiter cette demande.");
  }
  if (!env.DB) return htmlMessage("Service momentanément indisponible", "Le stockage des demandes n'est pas encore configuré. Réessayez ultérieurement.", 503);

  const sourcePath = (() => {
    try {
      const ref = new URL(request.headers.get("Referer") || origin);
      return ref.origin === origin ? ref.pathname.slice(0, 240) : "/";
    } catch { return "/"; }
  })();

  try {
    await env.DB.prepare(`
      INSERT INTO leads (
        name, email, phone, request_type, street, address_extra,
        postal_code, city, pto, operator, message, consent_at, source_path, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      lead.name, lead.email, lead.phone || null, lead.request_type,
      lead.street || null, lead.address_extra || null, lead.postal_code,
      lead.city, lead.pto || null, lead.operator || null, lead.message || null,
      new Date().toISOString(), sourcePath, Math.floor(Date.now() / 1000),
    ).run();
  } catch (error) {
    console.error("Lead storage failed", error);
    return htmlMessage("Envoi impossible", "Votre demande n'a pas pu être enregistrée. Réessayez plus tard.", 503);
  }

  return Response.redirect(new URL("/merci/?sent=1", origin), 303);
}

async function route(request, env, ctx) {
  const url = new URL(request.url);

  if (url.pathname === "/api/health" && request.method === "GET") {
    if (!env.DB) return json({ ok: false, database: "not_configured" }, 503);
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();
      return json({ ok: true, database: "connected" });
    } catch {
      return json({ ok: false, database: "unavailable" }, 503);
    }
  }

  if (url.pathname === "/api/leads") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    return handleLead(request, env);
  }

  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  fetch(request, env, ctx) {
    return route(request, env, ctx);
  },
  async scheduled(_event, env, ctx) {
    if (!env.DB) return;
    // Matches the published privacy notice: no more than 12 months after submission.
    ctx.waitUntil(env.DB.prepare(
      "DELETE FROM leads WHERE created_at < ?"
    ).bind(Math.floor(Date.now() / 1000) - 365 * 24 * 60 * 60).run());
  },
};
