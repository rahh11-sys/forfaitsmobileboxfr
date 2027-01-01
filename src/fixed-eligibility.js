import { resolveAddressCoordinates } from "./connectivity.js";

const API_BASE = "https://comparateurinternet.fr/api/v1/communes/";
const TECHNOLOGIES = [
  ["ftth", "Fibre (FttH)"],
  ["coaxial", "Câble coaxial"],
  ["cuivre", "Cuivre / DSL"],
  ["quatre_g_fixe", "4G fixe"],
  ["thd_radio", "THD radio"],
  ["satellite", "Satellite"],
];
const inFlight = new Map();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  }});
}
function clean(value, max) {
  return String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}
function base64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  const raw = atob(value);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}
function base64Url(bytes) {
  return base64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function receiptKey(env) {
  if (!env.LEAD_INDEX_KEY) throw new Error("missing_index_key");
  const raw = fromBase64(env.LEAD_INDEX_KEY);
  if (raw.byteLength < 32) throw new Error("invalid_index_key");
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
function normalizeCoverage(data, requestedCode) {
  if (!data || data.code_insee !== requestedCode ||
      typeof data.commune !== "string" || !data.commune.trim() ||
      !validCount(data.locaux) || !data.technologies ||
      typeof data.technologies !== "object" ||
      typeof data.millesime !== "string" ||
      typeof data.source !== "string" ||
      typeof data.licence !== "string") return null;

  const technologies = [];
  for (const [key, label] of TECHNOLOGIES) {
    const item = data.technologies[key];
    if (!item || !validCount(item.eligibles) ||
        typeof item.couverture !== "number" ||
        !Number.isFinite(item.couverture) || item.couverture < 0 || item.couverture > 100) return null;
    technologies.push({
      key, label, eligiblePremises: item.eligibles,
      coveragePercent: item.couverture,
    });
  }
  return {
    codeInsee: data.code_insee,
    commune: clean(data.commune, 120),
    departement: clean(data.departement, 120),
    premises: data.locaux,
    technologies,
    millesime: data.millesime,
    source: clean(data.source, 160),
    licence: clean(data.licence, 80),
    sourceUrl: "https://comparateurinternet.fr/api-couverture",
  };
}
async function fetchCoverage(code) {
  const current = inFlight.get(code);
  if (current) return current;
  const pending = (async () => {
    let response;
    try {
      response = await fetch(`${API_BASE}${encodeURIComponent(code)}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(7000),
        cf: { cacheTtl: 86400, cacheEverything: true },
      });
    } catch {
      throw new Error("source_unavailable");
    }
    if (response.status === 404) throw new Error("commune_not_found");
    if (response.status === 429) throw new Error("source_rate_limited");
    if (!response.ok) throw new Error("source_unavailable");
    let data;
    try { data = await response.json(); } catch { throw new Error("source_invalid_response"); }
    const result = normalizeCoverage(data, code);
    if (!result) throw new Error("source_invalid_response");
    return result;
  })();
  inFlight.set(code, pending);
  try { return await pending; }
  finally { inFlight.delete(code); }
}
async function makeReceipt(result, postalCode, env) {
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({
    version: 1,
    expiresAt: Math.floor(Date.now() / 1000) + 1800,
    postalCode,
    result,
  })));
  const key = await receiptKey(env);
  const message = new TextEncoder().encode(`fmb:eligibility:v1:${payload}`);
  const signature = await crypto.subtle.sign("HMAC", key, message);
  return `${payload}.${base64Url(new Uint8Array(signature))}`;
}
export async function verifyEligibilityReceipt(receipt, postalCode, env) {
  if (typeof receipt !== "string" || receipt.length > 4096) throw new Error("eligibility_receipt_invalid");
  const [payloadPart, signaturePart, extra] = receipt.split(".");
  if (!payloadPart || !signaturePart || extra !== undefined) throw new Error("eligibility_receipt_invalid");
  const key = await receiptKey(env);
  const message = new TextEncoder().encode(`fmb:eligibility:v1:${payloadPart}`);
  let valid = false;
  try {
    const signature = fromBase64(signaturePart.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - signaturePart.length % 4) % 4));
    valid = await crypto.subtle.verify("HMAC", key, signature, message);
  } catch { throw new Error("eligibility_receipt_invalid"); }
  if (!valid) throw new Error("eligibility_receipt_invalid");
  let payload;
  try {
    const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    payload = JSON.parse(new TextDecoder().decode(fromBase64(normalized + "=".repeat((4 - normalized.length % 4) % 4))));
  } catch { throw new Error("eligibility_receipt_invalid"); }
  if (payload.version !== 1 || !Number.isSafeInteger(payload.expiresAt) ||
      payload.expiresAt <= Math.floor(Date.now() / 1000) ||
      payload.postalCode !== postalCode || !payload.result?.codeInsee) {
    throw new Error("eligibility_receipt_invalid");
  }
  return payload.result;
}
export async function checkFixedEligibility(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const requestOrigin = new URL(request.url).origin;
  if (request.headers.get("Origin") !== requestOrigin ||
      (request.headers.get("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) {
    return json({ error: "origin_not_allowed" }, 403);
  }
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
    return json({ error: "unsupported_content_type" }, 415);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  if (body?.consent !== true) return json({ error: "explicit_geocoding_consent_required" }, 400);
  if (body?.query_type === "pto") {
    const pto = clean(body.pto, 80);
    if (!pto || pto.length < 4) return json({ error: "pto_incomplete" }, 400);
    return json({
      result: {
        queryType: "pto",
        status: "operator_check_required",
        pto,
      },
    });
  }
  const street = clean(body.street, 180);
  const postalCode = clean(body.postal_code, 5);
  const city = clean(body.city, 100);
  if (!street || !/^\d{5}$/.test(postalCode) || !city) return json({ error: "address_incomplete" }, 400);

  let address;
  try { address = await resolveAddressCoordinates({ street, postal_code: postalCode, city, consent: true }); }
  catch (error) {
    if (error.message === "address_incomplete" || error.message === "consent_required") {
      return json({ error: "address_incomplete" }, 400);
    }
    return json({ error: "geocoder_unavailable", fallback: "postal_commune_unavailable" }, 502);
  }
  if (!address?.inseeCode || !/^[0-9A-Z]{5}$/.test(address.inseeCode)) {
    return json({ error: "commune_code_unavailable" }, 422);
  }
  try {
    const result = await fetchCoverage(address.inseeCode);
    const receipt = await makeReceipt(result, postalCode, env);
    return json({ result, receipt });
  } catch (error) {
    const statuses = {
      commune_not_found: 404,
      source_rate_limited: 503,
      source_invalid_response: 502,
      source_unavailable: 502,
      missing_index_key: 503,
      invalid_index_key: 503,
    };
    return json({ error: statuses[error.message] ? error.message : "eligibility_unavailable" }, statuses[error.message] || 503);
  }
}
