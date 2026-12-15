import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import build_site


class StaticBuildTests(unittest.TestCase):
    def test_seo_and_internal_contact_form(self):
        data = {
            "source_url": "https://forfaitsmobileboxfr.wordpress.com",
            "items": [
                {
                    "type": "page", "id": "1", "title": "Contact",
                    "slug": "contact", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/contact/",
                    "content": "<h1>Contact</h1><form><input name='secret'></form>",
                },
                {
                    "type": "post", "id": "2", "title": "Guide test",
                    "slug": "guide-test", "date": "2026-12-13",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/2026/12/13/guide-test/",
                    "content": "<p>Un guide de test.</p>",
                },
                {
                    "type": "page", "id": "3", "title": "Merci",
                    "slug": "merci", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/merci/",
                    "content": "<h1>Merci</h1>",
                },
            ],
        }
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "dist"
            count = build_site.build_site(data, output, "", "https://example.test")
            self.assertEqual(count, 3)
            contact = (output / "contact" / "index.html").read_text(encoding="utf-8")
            self.assertIn('<link rel="canonical" href="https://example.test/contact/">', contact)
            self.assertIn('action="/api/leads"', contact)
            self.assertIn('name="phone" type="tel"', contact)
            self.assertIn('name="consent_processing"', contact)
            self.assertIn('name="contact_email_reply"', contact)
            self.assertIn('name="contact_phone_call"', contact)
            self.assertIn('name="marketing_opt_in"', contact)
            self.assertIn('name="partner_transfer"', contact)
            self.assertNotIn('12 mois', contact)
            self.assertIn("traitée en interne", contact)
            self.assertNotIn("name='secret'", contact)
            self.assertTrue((output / "sitemap.xml").exists())
            self.assertIn("https://example.test/articles/guide-test/", (output / "sitemap.xml").read_text(encoding="utf-8"))
            self.assertIn("Sitemap: https://example.test/sitemap.xml", (output / "robots.txt").read_text(encoding="utf-8"))
            thank_you = (output / "merci" / "index.html").read_text(encoding="utf-8")
            self.assertIn('content="noindex,nofollow"', thank_you)
            self.assertNotIn("https://example.test/merci/", (output / "sitemap.xml").read_text(encoding="utf-8"))

    def test_prospect_retention_is_not_scheduled_before_policy_approval(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        wrangler = (ROOT / "wrangler.toml").read_text(encoding="utf-8")
        self.assertIn("LEAD_COLLECTION_ENABLED", worker)
        self.assertIn("AES-GCM", worker)
        self.assertIn("Cf-Access-Jwt-Assertion", worker)
        self.assertIn("/api/admin/submissions.csv", worker)
        self.assertIn("/api/admin/prospects.csv", worker)
        self.assertIn("Prevent spreadsheet formula execution", worker)
        self.assertIn(r"/^[\u0000-\u0020]*[=+@-]/", worker)
        self.assertIn("INSERT INTO submissions", worker)
        self.assertIn("INSERT INTO prospects", worker)
        self.assertIn("scheduled(_event, env, ctx)", worker)
        self.assertNotIn("365 * 24 * 60 * 60", worker)
        self.assertIn("[triggers]", wrangler)
        self.assertIn('crons = ["* * * * *"]', wrangler)
        self.assertIn("admin_notification_outbox", worker)
        self.assertIn("deliverAdminNotifications", worker)

    def test_mvno_worker_endpoint_validates_and_queues_private_request(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        schema = json.loads((ROOT / "schemas" / "mvno-lead-submission.schema.json").read_text(encoding="utf-8"))
        self.assertIn("/api/mvno/requests", worker)
        self.assertIn("validateMvnoPayload", worker)
        self.assertIn("additionalProperties", schema)
        self.assertIn("email_required_for_reply", worker)
        self.assertIn("phone_required_for_callback", worker)
        self.assertIn("partner_transfer_requires_specific_notice", worker)
        self.assertIn("INSERT INTO admin_notification_outbox", worker)
        self.assertIn("INSERT INTO consent_events", worker)
        self.assertIn("INSERT INTO submission_workflow", worker)
        self.assertIn("await env.DB.batch(statements)", worker)
        self.assertIn('consents.geolocation && body.location_method !== "browser_geolocation"', worker)
        self.assertIn('consents.email_marketing && !contact.email', worker)
    def test_wordpress_form_snapshot_separates_contact_permissions(self):
        snapshot = json.loads((ROOT / "content" / "site-content.json").read_text(encoding="utf-8"))
        contact = next(item for item in snapshot["items"] if item["id"] == "52")
        comparison = next(item for item in snapshot["items"] if item["id"] == "16")
        self.assertIn("field-consent", contact["content"])
        self.assertIn("field-consent", comparison["content"])
        for content in (contact["content"], comparison["content"]):
            self.assertIn("J'autorise une réponse par e-mail", content)
            self.assertIn("J'autorise un appel téléphonique", content)
            self.assertIn("informations commerciales de Forfait Mobile Box", content)
            self.assertNotIn("Durée de conservation de ma demande", content)
            self.assertNotIn("autorise la transmission de mes coordonnées", content)
            self.assertNotIn("12 mois après le dernier contact", content)

    def test_progressive_diagnostic_requires_explicit_geocoding_consent(self):
        diagnostic = (ROOT / "src" / "diagnostic.js").read_text(encoding="utf-8")
        connectivity = (ROOT / "src" / "connectivity.js").read_text(encoding="utf-8")
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        self.assertIn('name="geocode_consent"', diagnostic)
        self.assertIn("if(!street||!consent)return true", diagnostic)
        self.assertIn("fetch('/api/diagnostic/network'", diagnostic)
        self.assertIn("body?.consent !== true", connectivity)
        self.assertIn('request.headers.get("Origin") !== requestOrigin', connectivity)
        self.assertIn('url.pathname === "/api/diagnostic/network"', worker)
        self.assertNotIn("provider:", connectivity)
        self.assertNotIn("sourceUrl", connectivity)
        self.assertNotIn("IGN Géoplateforme", diagnostic)
        self.assertIn("resolveAddressCoordinates", connectivity)
        self.assertIn('role="progressbar"', diagnostic)
        self.assertIn('aria-valuenow', diagnostic)
        self.assertIn('role="status" aria-live="polite"', diagnostic)
        self.assertIn("Choisissez au moins un service à comparer", diagnostic)
        self.assertNotIn("alert(", diagnostic)
        self.assertIn(r"/^\d{5}$/", connectivity)
        engine = (ROOT / "src" / "network-engine.js").read_text(encoding="utf-8")
        self.assertIn("weightedMedian", engine)
        self.assertIn("technology", engine)
        self.assertIn("network_grid", engine)
        self.assertIn("qos_download_observations", engine)
        self.assertIn("qos_upload_observations", engine)
        schema = (ROOT / "migrations" / "0003_create_network_grid.sql").read_text(encoding="utf-8")
        self.assertIn("qos_download_observations", schema)
        self.assertIn("qos_upload_observations", schema)
        self.assertIn("q.technology", diagnostic)
        self.assertNotIn("provider:", connectivity)
        self.assertNotIn("sourceUrl", connectivity)

    def test_arcep_coverage_importer_is_local_and_restricted_to_4g_data(self):
        importer = ROOT / "tools" / "import_arcep_coverage.py"
        source = importer.read_text(encoding="utf-8")
        compile(source, str(importer), "exec")
        self.assertIn('row.get("techno"', source)
        self.assertIn('!= "4G"', source)
        self.assertIn('row.get("usage"', source)
        self.assertIn('!= "data"', source)
        self.assertIn('frame.crs.is_projected', source)
        self.assertIn('EPSG:4326', source)
        self.assertNotIn("wrangler", source.lower())
        self.assertTrue((ROOT / "tools" / "requirements-geo.txt").exists())


    def test_coverage_importer_normalizes_numeric_operator_codes(self):
        import importlib.util
        importer = ROOT / "tools" / "import_arcep_coverage.py"
        spec = importlib.util.spec_from_file_location("arcep_coverage_importer", importer)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.operator_code({"operateur": 20801.0}), "OF")
        self.assertEqual(module.operator_code({"operateur": 20810}), "SFR0")
        self.assertEqual(module.operator_code({"operateur_infra": "FREE"}), "FREE")

    def test_qos_importer_keeps_only_indoor_download_and_upload_protocols(self):
        import csv
        importer = ROOT / "tools" / "import_arcep_qos.py"
        source = importer.read_text(encoding="utf-8")
        compile(source, str(importer), "exec")
        fields = ["operator", "latitude_start", "longitude_start", "techno_start",
                  "descoping", "territory", "bitrate_dl", "bitrate_ul",
                  "protocole", "situation"]
        rows = [
            ["Orange", "48.8566", "2.3522", "4G", "0", "METROPOLE", "100", "", "DOWNLOAD", "INDOOR"],
            ["Orange", "48.8566", "2.3522", "4G", "0", "METROPOLE", "", "20", "UPLOAD", "INDOOR"],
            ["Orange", "48.8566", "2.3522", "4G", "0", "METROPOLE", "999", "", "WEB", "INDOOR"],
            ["Orange", "48.8566", "2.3522", "4G", "0", "METROPOLE", "999", "", "DOWNLOAD", "OUTDOOR"],
        ]
        with tempfile.TemporaryDirectory() as temp:
            csv_path, sql_path = Path(temp) / "sample.csv", Path(temp) / "result.sql"
            with csv_path.open("w", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle, delimiter=";")
                writer.writerow(fields)
                writer.writerows(rows)
            subprocess.run([sys.executable, str(importer), str(csv_path),
                            "--version", "2026", "--output", str(sql_path)], check=True)
            sql = sql_path.read_text(encoding="utf-8")
            self.assertIn("100.0", sql)
            self.assertIn("20.0", sql)
            self.assertNotIn("999", sql)
            self.assertIn("ARCEP-QoS-2026", sql)
            self.assertIn("qos_download_observations", sql)
            self.assertIn("qos_upload_observations", sql)

    def test_missing_site_origin_is_rejected(self):
        data = {"source_url": "https://example.test", "items": []}
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(ValueError):
                build_site.build_site(data, Path(temp) / "dist", "", "")

    def test_mvno_api_cors_preflight_is_restricted_to_allowed_headers(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        handler = worker[worker.index("async function handleMvnoSubmission"):worker.index("async function handleLead")]
        self.assertIn('request.method === "OPTIONS"', handler)
        self.assertIn('requestedMethod !== "POST"', handler)
        self.assertIn('header !== "content-type"', handler)
        self.assertIn('Access-Control-Allow-Origin', worker)
        self.assertIn('Access-Control-Allow-Methods', worker)
        self.assertIn('Access-Control-Allow-Headers', worker)
        self.assertNotIn('Access-Control-Allow-Credentials', worker)

    def test_admin_notification_delivery_is_disabled_without_explicit_flag(self):
        sender = (ROOT / "src" / "notification-outbox.js").read_text(encoding="utf-8")
        config = (ROOT / "wrangler.toml").read_text(encoding="utf-8")
        self.assertIn('ADMIN_NOTIFICATIONS_ENABLED = "false"', config)
        self.assertIn('if (env.ADMIN_NOTIFICATIONS_ENABLED !== "true")', sender)
        self.assertIn('reason: "notifications_disabled"', sender)

    def test_private_admin_dashboard_is_access_controlled_and_audited(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        dashboard = (ROOT / "src" / "admin-dashboard.js").read_text(encoding="utf-8")
        migration = (ROOT / "migrations" / "0005_create_admin_action_events.sql").read_text(encoding="utf-8")
        self.assertIn('import { adminDashboardPage, handleAdminApi }', worker)
        self.assertIn('return handleAdminApi(request, env, { adminAuthorized, decryptRecord });', worker)
        self.assertIn('if (!await adminAuthorized(request, env))', worker)
        self.assertIn('if (env.ADMIN_API_ENABLED !== "true") return false;', worker)
        self.assertIn('Cf-Access-Jwt-Assertion', worker)
        self.assertIn('request.method === "PATCH"', dashboard)
        self.assertIn('env.ADMIN_API_ENABLED !== "true"', dashboard)
        self.assertIn('request.headers.get("Origin") !== url.origin', dashboard)
        self.assertIn('payload_too_large', dashboard)
        self.assertIn('Object.keys(body).some((key) => key !== "status")', dashboard)
        self.assertIn('STATUSES.has(body.status)', dashboard)
        self.assertIn('decryptRecord', dashboard)
        self.assertIn('admin_action_events', dashboard)
        self.assertIn('FOREIGN KEY (submission_id) REFERENCES submissions(id)', migration)
        self.assertIn('content-security-policy', dashboard)
        self.assertIn('aria-live', dashboard)
        self.assertIn("Historique des changements", dashboard)
        self.assertIn("x.history.map", dashboard)
        self.assertIn("COALESCE(w.status, 'new') <> ?", dashboard)
        self.assertIn("WHERE submission_workflow.status <> excluded.status", dashboard)
        self.assertIn("const changed = Number(results?.[0]?.meta?.changes || 0) > 0", dashboard)
        self.assertIn("trg_admin_action_events_no_update", migration)
        self.assertIn("trg_admin_action_events_no_delete", migration)
        self.assertIn("RAISE(ABORT, 'admin_action_events is append-only')", migration)


    def test_admin_notifications_require_explicit_environment_flag(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        sender = (ROOT / "src" / "notification-outbox.js").read_text(encoding="utf-8")
        config = (ROOT / "wrangler.toml").read_text(encoding="utf-8")
        self.assertIn('ADMIN_NOTIFICATIONS_ENABLED = "false"', config)
        self.assertIn('if (env.ADMIN_NOTIFICATIONS_ENABLED !== "true")', sender)
        self.assertIn('reason: "notifications_disabled"', sender)
        self.assertIn('scheduled(_event, env, ctx)', worker)
        import re
        preview_ids = re.findall(r'\[\[previews\.d1_databases\]\][\s\S]*?database_id = "([^"]+)"', config)
        production_ids = re.findall(r'\[\[d1_databases\]\][\s\S]*?database_id = "([^"]+)"', config)
        self.assertEqual(len(preview_ids), 1)
        self.assertEqual(len(production_ids), 1)
        self.assertNotEqual(preview_ids[0], production_ids[0])
        self.assertIn('database_name = "forfaitsmobileboxfr-contact-preview"', config)

    def test_mvno_endpoint_supports_restricted_cors_preflight(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        handler = worker[worker.index("async function handleMvnoSubmission"):worker.index("async function handleLead")]
        self.assertIn('request.method === "OPTIONS"', handler)
        self.assertIn('requestedMethod !== "POST"', handler)
        self.assertIn('header !== "content-type"', handler)
        self.assertIn('return new Response(null, { status: 204 })', handler)
        self.assertIn('Access-Control-Allow-Origin', worker)
        self.assertIn('Access-Control-Allow-Methods', worker)
        self.assertIn('Access-Control-Allow-Headers', worker)
        self.assertIn('headers.append("Vary", "Origin")', worker)
        self.assertNotIn('Access-Control-Allow-Credentials', worker)

    def test_notification_outbox_has_retry_and_idempotency_controls(self):
        sender = (ROOT / "src" / "notification-outbox.js").read_text(encoding="utf-8")
        self.assertIn("const MAX_ATTEMPTS = 5", sender)
        self.assertIn("const RETRY_DELAYS_SECONDS = [60, 300, 900, 3600]", sender)
        self.assertIn('idempotency-key', sender)
        self.assertIn("admin-notification-${claimedSubmissionKey}", sender)
        self.assertIn("delivery_lease_expired", sender)
        self.assertIn("exhausted ? \"failed\" : \"retry\"", sender)

    def test_admin_workflow_statuses_match_database_constraint(self):
        dashboard = (ROOT / "src" / "admin-dashboard.js").read_text(encoding="utf-8")
        migration = (ROOT / "migrations" / "0004_create_admin_notification_outbox.sql").read_text(encoding="utf-8")
        expected = ["new", "to_process", "contacted", "waiting", "processed", "do_not_solicit", "archived"]
        for status in expected:
            self.assertIn(f'"{status}"', dashboard)
            self.assertIn(f"'{status}'", migration)
        self.assertNotIn("'reply_authorized'", migration)
        self.assertNotIn("'callback_authorized'", migration)
        self.assertNotIn("'no_callback_authorized'", migration)

if __name__ == "__main__":
    unittest.main()
