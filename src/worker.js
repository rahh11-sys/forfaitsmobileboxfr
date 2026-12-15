import { diagnosticPage } from "./diagnostic.js";
import { geocodeAddress } from "./connectivity.js";
import { analyzeNetwork } from "./network-engine.js";
import { deliverAdminNotifications } from "./notification-outbox.js";
import { adminDashboardPage, handleAdminApi } from "./admin-dashboard.js";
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
  const configured = (env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
  return origin && configured.includes(origin) ? origin : null;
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
  // Prevent spreadsheet formula execution when an exported value is user-controlled.
  const safe = /^[\u0000-\u0020]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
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

const MVNO_TECHNOLOGIES = new Set(["4G", "5G"]);
const MVNO_USAGES = new Set(["basic", "streaming", "work_video", "gaming", "travel", "multi_sim"]);
const MVNO_NETWORKS = new Set(["orange", "sfr", "bouygues", "free", "no_preference"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validOptionalCode(value, pattern, max) {
  return value === undefined || value === null || (typeof value === "string" && value.length <= max && pattern.test(value));
}
function validateMvnoPayload(body) {
  if (!isPlainObject(body) || Object.keys(body).some((key) => !["region_code","department_code","commune_code","location_method","location_precision","needs","contact_request","consents","privacy_notice_version"].includes(key))) return "invalid_object";
  if (typeof body.region_code !== "string" || body.region_code.length < 2 || body.region_code.length > 12 || !/^[A-Za-z0-9_-]+$/.test(body.region_code)) return "invalid_region";
  if (!validOptionalCode(body.department_code, /^[0-9A-Z]{2,3}$/, 3) || !validOptionalCode(body.commune_code, /^[0-9A-Z]{5}$/, 5)) return "invalid_location_code";
  const methods = ["manual_region","manual_department","manual_commune","browser_geolocation","none"];
  const precisions = ["region","department","commune","approximate_coordinates","none"];
  if (body.location_method !== undefined && !methods.includes(body.location_method)) return "invalid_location_method";
  if (body.location_precision !== undefined && !precisions.includes(body.location_precision)) return "invalid_location_precision";
  if (!isPlainObject(body.needs) || Object.keys(body.needs).some((key) => !["budget_eur","data_gb","technology","usage","preferred_host_networks","keep_number"].includes(key))) return "invalid_needs";
  const n = body.needs;
  if (!Object.hasOwn(n, "budget_eur") || !(n.budget_eur === null || (typeof n.budget_eur === "number" && Number.isFinite(n.budget_eur) && n.budget_eur >= 0 && n.budget_eur <= 300))) return "invalid_budget";
  if (!Object.hasOwn(n, "data_gb") || !(n.data_gb === null || (typeof n.data_gb === "number" && Number.isFinite(n.data_gb) && n.data_gb >= 0 && n.data_gb <= 10000))) return "invalid_data";
  for (const [key, allowed, max] of [["technology",MVNO_TECHNOLOGIES,2],["usage",MVNO_USAGES,6],["preferred_host_networks",MVNO_NETWORKS,5]]) {
    const list = n[key] === undefined ? [] : n[key];
    if (!Array.isArray(list) || list.length > max || new Set(list).size !== list.length || list.some((v) => typeof v !== "string" || !allowed.has(v))) return "invalid_" + key;
  }
  if (n.keep_number !== undefined && n.keep_number !== null && typeof n.keep_number !== "boolean") return "invalid_keep_number";
  if (body.contact_request !== undefined && body.contact_request !== null) {
    const contact = body.contact_request;
    if (!isPlainObject(contact) || Object.keys(contact).some((key) => !["first_name","last_name","email","phone","message"].includes(key))) return "invalid_contact_request";
    for (const [key,max] of [["first_name",100],["last_name",100],["email",254],["phone",30],["message",2000]]) {
      if (contact[key] !== undefined && (typeof contact[key] !== "string" || contact[key].length > max)) return "invalid_contact_" + key;
    }
    if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return "invalid_contact_email";
    if (contact.phone && !/^[+0-9().\s-]{6,30}$/.test(contact.phone)) return "invalid_contact_phone";
  }
  const consents = body.consents;
  if (!isPlainObject(consents) || Object.keys(consents).some((key) => !["request_reply","phone_callback","email_marketing","partner_transfer","geolocation"].includes(key))) return "invalid_consents";
  for (const key of ["request_reply","phone_callback","email_marketing","partner_transfer","geolocation"]) if (typeof consents[key] !== "boolean") return "invalid_consent_" + key;
  const contact = body.contact_request || {};
  if (consents.request_reply && !contact.email) return "email_required_for_reply";
  if (consents.email_marketing && !contact.email) return "email_required_for_marketing";
  if (consents.phone_callback && !contact.phone) return "phone_required_for_callback";
  if (consents.partner_transfer) return "partner_transfer_requires_specific_notice";
  if (consents.geolocation && body.location_method !== "browser_geolocation") return "geolocation_method_mismatch";
  if (!consents.geolocation && body.location_method === "browser_geolocation") return "geolocation_permission_missing";
  if (typeof body.privacy_notice_version !== "string" || !body.privacy_notice_version.trim() || body.privacy_notice_version.length > 40) return "invalid_privacy_notice_version";
  return null;
}

async function handleMvnoSubmission(request, env) {
  const origin = allowedOrigin(request, env);
  if (!origin) return json({ error: "origin_not_allowed" }, 403);
  if (request.method === "OPTIONS") {
    const requestedMethod = request.headers.get("Access-Control-Request-Method");
    const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
      .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (requestedMethod !== "POST" || requestedHeaders.some((header) => header !== "content-type")) {
      return json({ error: "preflight_not_allowed" }, 403);
    }
    return new Response(null, { status: 204 });
  }
  if (env.LEAD_COLLECTION_ENABLED !== "true") return json({ error: "collection_disabled" }, 503);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) return json({ error: "unsupported_content_type" }, 415);
  if (!env.DB) return json({ error: "database_unavailable" }, 503);
  let raw;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
    raw = JSON.parse(text);
  } catch { return json({ error: "invalid_json" }, 400); }
  const validationError = validateMvnoPayload(raw);
  if (validationError) return json({ error: validationError }, 400);

  const consents = raw.consents;
  const contact = raw.contact_request || {};
  const id = crypto.randomUUID();
  const createdAt = Math.floor(Date.now() / 1000);
  const record = {
    form_type: "mvno_guide",
    region_code: raw.region_code,
    department_code: raw.department_code || null,
    commune_code: raw.commune_code || null,
    location_method: raw.location_method || "none",
    location_precision: raw.location_precision || "none",
    needs: raw.needs,
    contact_request: {
      first_name: clean(contact.first_name,100),
      last_name: clean(contact.last_name,100),
      email: clean(contact.email,254).toLowerCase(),
      phone: clean(contact.phone,30),
      message: clean(contact.message,2000),
    },
    privacy_notice_version: raw.privacy_notice_version,
    submitted_at: new Date(createdAt * 1000).toISOString(),
  };
  const permissions = {
    email_reply: consents.request_reply,
    phone_call: consents.phone_callback,
    other_contact: false,
    marketing_opt_in: consents.email_marketing,
    partner_transfer: consents.partner_transfer,
  };
  try {
    const encrypted = await encryptRecord({ ...record, permissions }, env);
    const statements = [
      env.DB.prepare("INSERT INTO submissions (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, encrypted.ciphertext, encrypted.iv, encrypted.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)),
      env.DB.prepare("INSERT INTO admin_notification_outbox (id, submission_id, event_type, status, attempts, created_at, next_attempt_at, idempotency_key) VALUES (?, ?, 'mvno_guide_request', 'queued', 0, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, createdAt, createdAt, "mvno_guide_request:" + id),
      env.DB.prepare("INSERT INTO submission_workflow (submission_id, status, updated_at, updated_by) VALUES (?, 'new', ?, 'system')")
        .bind(id, createdAt),
    ];
    const events = [
      ["request_reply","email",consents.request_reply],
      ["phone_callback","phone",consents.phone_callback],
      ["email_marketing","email",consents.email_marketing],
      ["partner_transfer","partner",consents.partner_transfer],
      ["geolocation","device_location",consents.geolocation],
    ];
    for (const [purpose, channel, granted] of events) {
      statements.push(env.DB.prepare("INSERT INTO consent_events (id, submission_id, purpose, channel, decision, policy_version, captured_at, evidence_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, purpose, channel, granted ? "granted" : "denied", clean(raw.privacy_notice_version,40), createdAt, "mvno-guide-form"));
    }
    if (Object.values(permissions).some(Boolean)) {
      const prospect = await encryptRecord({ ...record, permissions }, env);
      statements.push(env.DB.prepare("INSERT INTO prospects (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, prospect.ciphertext, prospect.iv, prospect.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)));
    }
    await env.DB.batch(statements);
    return json({ ok: true, request_id: id }, 201);
  } catch {
    return json({ error: "submission_not_saved" }, 503);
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
    const statements = [
      env.DB.prepare("INSERT INTO submissions (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, encrypted.ciphertext, encrypted.iv, encrypted.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)),
      env.DB.prepare("INSERT INTO admin_notification_outbox (id, submission_id, event_type, status, attempts, created_at, next_attempt_at, idempotency_key) VALUES (?, ?, 'new_submission', 'queued', 0, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, createdAt, createdAt, "new_submission:" + id),
      env.DB.prepare("INSERT INTO submission_workflow (submission_id, status, updated_at, updated_by) VALUES (?, 'new', ?, 'system')")
        .bind(id, createdAt),
    ];
    const consentRows = [
      ["request_reply", "email", permissions.email_reply],
      ["phone_callback", "phone", permissions.phone_call],
      ["email_marketing", "email", permissions.marketing_opt_in],
      ["partner_transfer", "partner", permissions.partner_transfer],
    ];
    for (const [purpose, channel, granted] of consentRows) {
      statements.push(env.DB.prepare("INSERT INTO consent_events (id, submission_id, purpose, channel, decision, policy_version, captured_at, evidence_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), id, purpose, channel, granted ? "granted" : "denied", "2026-12-v1", createdAt, "legacy-contact-form"));
    }
    if (permissions.email_reply || permissions.phone_call || permissions.other_contact || permissions.marketing_opt_in) {
      const prospect = await encryptRecord(data, env);
      statements.push(env.DB.prepare("INSERT INTO prospects (id, encrypted_data, iv, key_version, created_at, email_reply, phone_call, other_contact, marketing_opt_in, partner_transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, prospect.ciphertext, prospect.iv, prospect.keyVersion, createdAt, ...Object.values(permissions).map(Boolean)));
    }
    // D1 batch is transactional: request, permissions, workflow and outbox commit together.
    await env.DB.batch(statements);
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
async function route(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/admin" && request.method === "GET") {
    if (!await adminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
    return adminDashboardPage();
  }
  if (url.pathname.startsWith("/api/admin/requests")) return handleAdminApi(request, env, { adminAuthorized, decryptRecord });
  if ((url.pathname === "/diagnostic" || url.pathname === "/diagnostic/") && request.method === "GET") return diagnosticPage();
  if (url.pathname === "/api/diagnostic/geocode") return geocodeAddress(request);
  if (url.pathname === "/api/diagnostic/network") return analyzeNetwork(request, env);
  if (url.pathname === "/api/health" && request.method === "GET") {
    if (!env.DB) return json({ ok: false, database: "not_configured" }, 503);
    try { await env.DB.prepare("SELECT 1 AS ok").first(); return json({ ok: true, database: "connected" }); }
    catch { return json({ ok: false, database: "unavailable" }, 503); }
  }
  if (url.pathname === "/api/mvno/requests") {
    const response = await handleMvnoSubmission(request, env);
    const origin = allowedOrigin(request, env);
    if (!origin) return response;
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "600");
    headers.append("Vary", "Origin");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  if (url.pathname === "/api/leads") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    return handleLead(request, env);
  }
  if (url.pathname === "/api/admin/submissions.csv" && request.method === "GET") return exportRows(request, env, "submissions");
  if (url.pathname === "/api/admin/prospects.csv" && request.method === "GET") return exportRows(request, env, "prospects");
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default {
  fetch(request, env) { return route(request, env); },
  scheduled(_event, env, ctx) { ctx.waitUntil(deliverAdminNotifications(env, 10)); },
};
