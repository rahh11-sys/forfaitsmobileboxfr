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
