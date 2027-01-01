import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";

// D1 stand-in on real SQLite, using the real migrations.
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_create_leads", "0002_encrypted_submission_registers"]) db.exec(readFileSync(`migrations/${f}.sql`, "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { db, prepare: (sql) => stmt(sql), batch: async (list) => { db.exec("BEGIN"); try { for (const s of list) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
const origin = "https://forfaitsmobilebox.com";
const env = () => ({ DB: d1(), LEAD_COLLECTION_ENABLED: "true", ALLOWED_ORIGINS: origin, LEAD_ENCRYPTION_KEY: key(), LEAD_INDEX_KEY: key() });
const base = { name: "Test Fictif", email: "test@example.com", request_type: "Box fibre", postal_code: "75001", city: "Paris", consent_processing: "yes" };
const send = (e, fields = {}, from = origin) => worker.fetch(new Request(`${origin}/api/leads`, { method: "POST", headers: { Origin: from }, body: new URLSearchParams({ ...base, ...fields }) }), e);
const count = (e, t) => e.DB.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;

test("stores one encrypted request, no duplicate on resend", async () => {
  const e = env();
  assert.equal((await send(e)).status, 303);
  assert.equal((await send(e)).status, 303);
  assert.equal(count(e, "submissions"), 1);
  assert.equal(count(e, "prospects"), 0);
  assert.ok(!JSON.stringify(e.DB.db.prepare("SELECT * FROM submissions").all()).includes("test@example.com"));
});
test("contact consent creates a prospect", async () => {
  const e = env();
  await send(e, { contact_email_reply: "yes" });
  assert.equal(count(e, "prospects"), 1);
});
test("refusals write nothing", async () => {
  const e = env();
  assert.equal((await send(e, { consent_processing: "" })).status, 400);
  assert.equal((await send(e, {}, "https://example.org")).status, 403);
  assert.equal((await send({ ...e, LEAD_COLLECTION_ENABLED: "false" })).status, 503);
  assert.equal((await send({ ...e, LEAD_ENCRYPTION_KEY: undefined })).status, 503);
  assert.equal(count(e, "submissions"), 0);
});
test("rate limit and closed admin export", async () => {
  const e = env();
  let last; for (let i = 0; i < 6; i++) last = await send(e, { message: `m${i}` });
  assert.equal(last.status, 429);
  assert.equal((await worker.fetch(new Request(`${origin}/api/admin/submissions.csv`), e)).status, 401);
});
test("purge removes only requests older than 12 months", async () => {
  const e = env();
  await send(e, { contact_email_reply: "yes" });
  const run = async (when) => { const jobs = []; worker.scheduled({ scheduledTime: when }, e, { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs); };
  await run(Date.now() + 300 * 86400e3);
  assert.equal(count(e, "submissions"), 1);
  await run(Date.now() + 370 * 86400e3);
  assert.equal(count(e, "submissions") + count(e, "prospects"), 0);
});
test("simple contact request needs a message, not a city", async () => {
  const e = env();
  const contact = { request_type: "Contact", city: "" };
  assert.equal((await send(e, contact)).status, 400);
  assert.equal((await send(e, { ...contact, message: "Bonjour" })).status, 303);
  assert.equal(count(e, "submissions"), 1);
});

const coverageSample = {
  code_insee: "75056",
  commune: "Paris",
  departement: "Paris",
  locaux: 1688186,
  technologies: {
    ftth: { eligibles: 1634350, couverture: 96.8 },
    coaxial: { eligibles: 1091990, couverture: 64.7 },
    cuivre: { eligibles: 1688034, couverture: 100 },
    quatre_g_fixe: { eligibles: 1688159, couverture: 100 },
    thd_radio: { eligibles: 0, couverture: 0 },
    satellite: { eligibles: 1688159, couverture: 100 },
  },
  millesime: "2026-09-30",
  source: "ARCEP — Ma connexion internet",
  licence: "Licence Ouverte 2.0",
};
async function withCoverageSource(run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://data.geopf.fr/geocodage/search")) {
      return new Response(JSON.stringify({ features: [{
        geometry: { coordinates: [2.35, 48.86] },
        properties: { citycode: "75056" },
      }] }), { headers: { "content-type": "application/json" } });
    }
    if (url === "https://comparateurinternet.fr/api/v1/communes/75056") {
      return new Response(JSON.stringify(coverageSample), { headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected external request: ${url}`);
  };
  try { await run(); } finally { globalThis.fetch = originalFetch; }
}
async function requestEligibility(e, consent = true) {
  return worker.fetch(new Request(`${origin}/api/fixed-eligibility`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      street: "10 rue de Rivoli",
      postal_code: "75001",
      city: "Paris",
      consent,
    }),
  }), e);
}
async function decryptLead(e) {
  const record = e.DB.db.prepare("SELECT encrypted_data, iv FROM submissions").get();
  const keyMaterial = Buffer.from(e.LEAD_ENCRYPTION_KEY, "base64");
  const key = await crypto.subtle.importKey("raw", keyMaterial, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: Buffer.from(record.iv, "base64"),
  }, key, Buffer.from(record.encrypted_data, "base64"));
  return JSON.parse(new TextDecoder().decode(plaintext));
}

test("fixed eligibility needs consent and returns normalized commune data", async () => {
  await withCoverageSource(async () => {
    const e = env();
    assert.equal((await requestEligibility(e, false)).status, 400);
    const response = await requestEligibility(e);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.result.codeInsee, "75056");
    assert.equal(body.result.commune, "Paris");
    assert.equal(body.result.technologies.length, 6);
    assert.equal(body.result.millesime, "2026-09-30");
    assert.ok(body.receipt);

    assert.equal((await send(e, { eligibility_receipt: body.receipt })).status, 303);
    const stored = await decryptLead(e);
    assert.equal(stored.eligibility_result.codeInsee, "75056");
    assert.equal(stored.eligibility_result.technologies[0].coveragePercent, 96.8);
  });
});

test("fixed eligibility receipt cannot be forged or reused with another postal code", async () => {
  await withCoverageSource(async () => {
    const e = env();
    const response = await requestEligibility(e);
    const { receipt } = await response.json();
    assert.equal((await send(e, { eligibility_receipt: `${receipt}tampered` })).status, 400);
    assert.equal((await send(e, { eligibility_receipt: receipt, postal_code: "75002" })).status, 400);
    assert.equal(count(e, "submissions"), 0);
  });
});

test("fixed eligibility falls back to postal commune lookup", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://data.geopf.fr/geocodage/search")) {
      return new Response("unavailable", { status: 503 });
    }
    if (url.startsWith("https://geo.api.gouv.fr/communes")) {
      return new Response(JSON.stringify([{
        code: "75056",
        nom: "Paris",
        codesPostaux: ["75016"],
        centre: { coordinates: [2.35, 48.86] },
      }]), { headers: { "content-type": "application/json" } });
    }
    if (url === "https://comparateurinternet.fr/api/v1/communes/75056") {
      return new Response(JSON.stringify(coverageSample), { headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected external request: ${url}`);
  };
  try {
    const e = env();
    const response = await requestEligibility(e);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.result.codeInsee, "75056");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("PTO reference is accepted for operator verification", async () => {
  const e = env();
  const response = await worker.fetch(new Request(`${origin}/api/fixed-eligibility`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      query_type: "pto",
      pto: "PTO-75-ABC-123",
      consent: true,
    }),
  }), e);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.result.queryType, "pto");
  assert.equal(body.result.status, "operator_check_required");
  assert.equal(body.result.pto, "PTO-75-ABC-123");
  assert.equal((await send(e, { pto: "PTO-75-ABC-123" })).status, 303);
});
