import { diagnosticPage } from "./diagnostic.js";
import { geocodeAddress } from "./connectivity.js";
import { analyzeNetwork } from "./network-engine.js";
const MAX_BODY_BYTES = 12_000;
const MAX_FIELD_LENGTHS = {
  name: 120, email: 254, phone: 30, request_type: 80, street: 180,
  address_extra: 180, postal_code: 5, city: 100, pto: 80, operator: 160, message: 3000,
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders },
  });
}

function htmlMessage(title, message, status = 400) {
  const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><main><h1>${esc(title)}</h1><p>${esc(message)}</p><p><a href="/contact/">Retour au formulaire</a></p></main></html>`, {
    status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function clean(value, maxLength) {
  return String(value ?? "").trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, maxLength);
}
function checked(form, name) { return form.get(name) === "yes"; }
function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  // Accept a browser POST from the exact same origin as the page. This is
  // essential for isolated Cloudflare preview hostnames, which are ephemeral
  // and cannot be enumerated in ALLOWED_ORIGINS. Cross-origin requests still
  // require an explicit allow-list entry.
  try {
    if (origin === new URL(request.url).origin) return origin;
  } catch {
    return null;
  }
  const configured = (env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
  return configured.includes(origin) ? origin : null;
}
async function readLimitedFormData(request) {
  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.startsWith("multipart/form-data") && !contentType.startsWith("application/x-www-form-urlencoded")) throw new Error("unsupported_content_type");
  if (!request.body) throw new Error("empty_body");
  const reader = request.body.getReader(), chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("body_too_large"); }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return new Response(body, { headers: { "Content-Type": contentType } }).formData();
}
function fromBase64(value) {
  const raw = atob(value);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function toBase64(bytes) {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
}
async function encryptionKey(env, version = env.LEAD_ENCRYPTION_KEY_VERSION || "1") {
  const configured = env[`LEAD_ENCRYPTION_KEY_V${version}`] || env.LEAD_ENCRYPTION_KEY;
  if (!configured) throw new Error("missing_encryption_key");
  const raw = fromBase64(configured);
  if (raw.byteLength !== 32) throw new Error("invalid_encryption_key");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function rateLimitKey(email, env) {
  if (!env.LEAD_INDEX_KEY) throw new Error("missing_index_key");
  const raw = fromBase64(env.LEAD_INDEX_KEY);
  if (raw.byteLength < 32) throw new Error("invalid_index_key");
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email.trim().toLowerCase()));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function encryptRecord(value, env) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return { ciphertext: toBase64(new Uint8Array(ciphertext)), iv: toBase64(iv), keyVersion: clean(env.LEAD_ENCRYPTION_KEY_VERSION || "1", 20) };
}
async function decryptRecord(record, env) {
  const key = await encryptionKey(env, record.key_version || env.LEAD_ENCRYPTION_KEY_VERSION || "1");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(record.iv) }, key, fromBase64(record.ciphertext));
  return JSON.parse(new TextDecoder().decode(plaintext));
}
function b64urlJson(part) {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(new TextDecoder().decode(fromBase64(normalized + "=".repeat((4 - normalized.length % 4) % 4))));
}
async function verifyAccess(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ADMIN_EMAIL) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const header = b64urlJson(parts[0]), claims = b64urlJson(parts[1]);
    const domain = String(env.ACCESS_TEAM_DOMAIN).replace(/^https?:\/\//, "").replace(/\/$/, "");
    const issuer = `https://${domain}`;
    if (claims.iss !== issuer || !Array.isArray(claims.aud) || !claims.aud.includes(env.ACCESS_AUD)) return false;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now)) return false;
    if (String(claims.email || "").toLowerCase() !== String(env.ADMIN_EMAIL).toLowerCase()) return false;
    if (header.alg !== "RS256" || !header.kid) return false;
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`, { headers: { "accept": "application/json" } });
    if (!response.ok) return false;
    const jwks = await response.json();
    const jwk = (jwks.keys || []).find((item) => item.kid === header.kid && item.kty === "RSA");
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, fromBase64(parts[2].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - parts[2].length % 4) % 4)), data);
  } catch { return false; }
}
async function adminAuthorized(request, env) {
  if (env.ADMIN_API_ENABLED !== "true") return false;
  return verifyAccess(request, env);
}
function csvCell(value) {
  const text = String(value ?? "").replace(/\r?\n/g, " ");
  return '"' + text.replace(/"/g, '""') + '"';
}
function makeCsv(rows) {
  const columns = ["id", "created_at", "name", "email", "phone", "request_type", "street", "address_extra", "postal_code", "city", "pto", "operator", "message", "email_reply", "phone_call", "other_contact", "marketing_opt_in", "partner_transfer"];
  const lines = [columns.map(csvCell).join(";")];
  for (const row of rows) lines.push(columns.map((key) => csvCell(key === "id" ? row.id : key === "created_at" ? new Date(row.created_at * 1000).toISOString() : row.data[key] ?? row.permissions?.[key] ?? "")).join(";"));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
async function exportRows(request, env, table) {
  if (!await adminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  if (!env.DB) return json({ error: "database_unavailable" }, 503);
  const url = new URL(request.url);
  if ((url.searchParams.get("format") || "csv").toLowerCase() !== "csv") return json({ error: "format_not_supported_yet", supported: ["csv"], message: "Le CSV UTF-8 est compatible avec Excel." }, 400);
  try {
    const result = await env.DB.prepare(`SELECT id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer FROM ${table} ORDER BY created_at DESC LIMIT 5000`).all();
    const rows = [];
    for (const record of result.results || []) {
      const data = await decryptRecord({ ciphertext: record.encrypted_data, iv: record.iv, key_version: record.key_version }, env);
      rows.push({
        id: record.id, created_at: record.created_at, data,
        permissions: {
          email_reply: record.email_reply ? "oui" : "non",
          phone_call: record.phone_call ? "oui" : "non",
          other_contact: record.other_contact ? "oui" : "non",
          marketing_opt_in: record.marketing_opt_in ? "oui" : "non",
          partner_transfer: record.partner_transfer ? "oui" : "non",
        },
      });
    }
    await env.DB.prepare("INSERT INTO audit_events (event_type, record_count, created_at) VALUES (?, ?, ?)")
      .bind(table === "prospects" ? "export_prospects_csv" : "export_submissions_csv", rows.length, Math.floor(Date.now() / 1000)).run();
    const csv = makeCsv(rows);
    const filename = table === "prospects" ? "prospects-consentants.csv" : "demandes-site.csv";
    return new Response(csv, { headers: {
      "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store, private", "x-content-type-options": "nosniff",
    }});
  } catch (error) {
    return json({ error: "export_failed" }, 503);
  }
}
async function handleLead(request, env) {
  if (env.LEAD_COLLECTION_ENABLED !== "true") return htmlMessage("Formulaire temporairement indisponible", "La réception des demandes est en cours de sécurisation. Réessayez ultérieurement.", 503);
  const origin = allowedOrigin(request, env);
  if (!origin) return htmlMessage("Demande non acceptée", "L'origine de la requête n'est pas autorisée.", 403);
  let form;
  try { form = await readLimitedFormData(request); }
  catch (error) { return htmlMessage("Formulaire invalide", error.message === "body_too_large" ? "Réduisez le contenu du formulaire." : "Impossible de lire les champs envoyés.", error.message === "body_too_large" ? 413 : 400); }
  if (clean(form.get("website"), 200)) return Response.redirect(new URL("/merci/?sent=1", origin), 303);

  const lead = {};
  for (const [key, maxLength] of Object.entries(MAX_FIELD_LENGTHS)) lead[key] = clean(form.get(key), maxLength);
  if (!lead.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) return htmlMessage("Informations manquantes", "Indiquez votre nom et une adresse e-mail valide.");
  if (!/^\d{5}$/.test(lead.postal_code) || !lead.city || !lead.request_type) return htmlMessage("Informations manquantes", "Le type de demande, le code postal et la commune sont obligatoires.");
  const allowedTypes = new Set(["Adresse", "Référence PTO", "Adresse et PTO", "Forfait mobile", "Box fibre", "Box 4G", "Box 5G", "Fibre + mobile"]);
  if (!allowedTypes.has(lead.request_type)) return htmlMessage("Type de demande invalide", "Choisissez un type de demande proposé.");
  if (lead.phone && !/^[+0-9().\s-]{6,30}$/.test(lead.phone)) return htmlMessage("Numéro invalide", "Vérifiez le numéro ou laissez le champ vide.");
  if (!checked(form, "consent_processing")) return htmlMessage("Consentement requis", "Vous devez accepter le traitement nécessaire à votre demande.");
  if (!env.DB) return htmlMessage("Service indisponible", "Le stockage n'est pas configuré.", 503);

  const permissions = {
    email_reply: checked(form, "contact_email_reply"),
    phone_call: checked(form, "contact_phone_call"),
    other_contact: checked(form, "contact_other"),
    marketing_opt_in: checked(form, "marketing_opt_in"),
    partner_transfer: checked(form, "partner_transfer"),
  };
  const id = crypto.randomUUID();
  const createdAt = Math.floor(Date.now() / 1000);
  const sourcePath = (() => {
    try {
      const ref = new URL(request.headers.get("Referer") || origin);
      return ref.origin === origin ? ref.pathname.slice(0, 240) : "/";
    } catch { return "/"; }
  })();
  const data = { ...lead, source_path: sourcePath, permissions, consent_version: "2026-12-v1", consented_at: new Date().toISOString() };
  try {
    const windowStart = Math.floor(createdAt / 3600) * 3600;
    const emailKey = await rateLimitKey(lead.email, env);
    const rate = await env.DB.prepare(`
      INSERT INTO submission_limits (email_hash, window_start, submission_count)
      VALUES (?, ?, 1)
      ON CONFLICT(email_hash) DO UPDATE SET
        submission_count = CASE WHEN submission_limits.window_start = excluded.window_start
          THEN submission_limits.submission_count + 1 ELSE 1 END,
        window_start = excluded.window_start
      RETURNING submission_count
    `).bind(emailKey, windowStart).first();
    if (!rate || rate.submission_count > 5) return htmlMessage("Limite temporaire atteinte", "Cinq demandes maximum par adresse e-mail et par heure. Réessayez plus tard.", 429);
    const encrypted = await encryptRecord(data, env);
    await env.DB.prepare(`INSERT INTO submissions (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, encrypted.ciphertext, encrypted.iv, encrypted.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)).run();
    if (permissions.email_reply || permissions.phone_call || permissions.other_contact || permissions.marketing_opt_in) {
      const prospect = await encryptRecord(data, env);
      await env.DB.prepare(`INSERT INTO prospects (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, prospect.ciphertext, prospect.iv, prospect.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)).run();
    }
  } catch (error) {
    return htmlMessage("Envoi impossible", "La demande n'a pas pu être enregistrée de façon sécurisée. Réessayez plus tard.", 503);
  }
  return Response.redirect(new URL("/merci/?sent=1", origin), 303);
}
async function adminPage(request, env) {
  if (!await adminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  const page = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Administration privée — Forfait Mobile Box</title><body><main><h1>Administration privée</h1><p>Exports réservés à l'administrateur connecté via Cloudflare Access.</p><ul><li><a href="/api/admin/submissions.csv?format=csv">Exporter les demandes générales (CSV compatible Excel)</a></li><li><a href="/api/admin/prospects.csv?format=csv">Exporter les prospects consentants (CSV compatible Excel)</a></li></ul><p>Les exports sont limités aux 5 000 dossiers les plus récents et chaque export est journalisé sans coordonnées personnelles.</p></main></body></html>`;
  return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private", "x-content-type-options": "nosniff" } });
}
async function proxyPublicSite(request, env) {
  // Opt-in only: unset/false keeps the existing Worker ASSETS behavior.
  if (env.PUBLIC_SITE_PROXY_ENABLED !== "true" || !env.PUBLIC_SITE_ORIGIN) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  let origin;
  try { origin = new URL(env.PUBLIC_SITE_ORIGIN); } catch { return json({ error: "invalid_public_site_origin" }, 500); }
  // Prevent this configurable origin from becoming an arbitrary outbound proxy.
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".netlify.app") ||
      origin.port || origin.pathname !== "/" || origin.username || origin.password || origin.search || origin.hash) {
    return json({ error: "public_site_origin_not_allowed" }, 500);
  }

  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  // Send only ordinary representation hints. Never forward Cloudflare Access
  // assertions, cookies, authorization, client IPs, or arbitrary caller headers
  // to the separate Netlify origin.
  const headers = new Headers();
  for (const name of ["accept", "accept-language", "user-agent", "range"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const upstreamRequest = new Request(target, {
    method: request.method,
    headers,
    redirect: "manual",
  });

  let upstream;
  try { upstream = await fetch(upstreamRequest); }
  catch { return new Response("Le site public est momentanément indisponible.", {
    status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  }); }

  const responseHeaders = new Headers(upstream.headers);
  const location = responseHeaders.get("location");
  if (location) {
    try {
      const redirectUrl = new URL(location, origin);
      if (redirectUrl.origin === origin.origin) {
        responseHeaders.set("location", incoming.origin + redirectUrl.pathname + redirectUrl.search + redirectUrl.hash);
      }
    } catch { /* Preserve non-URL Location values unchanged. */ }
  }
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
  responseHeaders.set("X-Frame-Options", "SAMEORIGIN");
  responseHeaders.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // Deliberately preserve upstream X-Robots-Tag and HTML metadata until
  // the Netlify site is verified and its production indexing policy is configured.
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

async function route(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/admin" && request.method === "GET") return adminPage(request, env);
  if ((url.pathname === "/diagnostic" || url.pathname === "/diagnostic/") && request.method === "GET") return diagnosticPage();
  if (url.pathname === "/api/diagnostic/geocode") return geocodeAddress(request);
  if (url.pathname === "/api/diagnostic/network") return analyzeNetwork(request, env);
  if (url.pathname === "/api/health" && request.method === "GET") {
    if (!env.DB) return json({ ok: false, database: "not_configured" }, 503);
    try { await env.DB.prepare("SELECT 1 AS ok").first(); return json({ ok: true, database: "connected" }); }
    catch { return json({ ok: false, database: "unavailable" }, 503); }
  }
  if (url.pathname === "/api/leads") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    return handleLead(request, env);
  }
  if (url.pathname === "/api/admin/submissions.csv" && request.method === "GET") return exportRows(request, env, "submissions");
  if (url.pathname === "/api/admin/prospects.csv" && request.method === "GET") return exportRows(request, env, "prospects");
  const proxied = await proxyPublicSite(request, env);
  if (proxied) return proxied;
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default { fetch(request, env) { return route(request, env); } };
