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
            self.assertIn('name="eligibility_receipt"', contact)
            self.assertIn('id="formulaire"', contact)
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

    def test_homepage_has_responsive_fixed_coverage_test(self):
        home = (ROOT / "fmb-a-deposer" / "home-modern.html").read_text(encoding="utf-8")
        css = (ROOT / "fmb-a-deposer" / "home-m.css").read_text(encoding="utf-8")
        script = (ROOT / "fmb-a-deposer" / "eligibility.js").read_text(encoding="utf-8")
        self.assertIn('id="eligibility-form"', home)
        self.assertIn('name="consent" type="checkbox" required', home)
        self.assertIn('id="eligibility-technologies"', home)
        self.assertIn('data-mode="pto"', home)
        self.assertIn('name="pto"', home)
        self.assertIn("Fibre potentiellement disponible", script)
        self.assertIn("Référence PTO enregistrée", script)
        for refined_asset in ("hero-refined.webp", "service-mobile-refined.webp",
                              "service-fibre-refined.webp", "4g-refined.webp",
                              "5g-refined.webp", "conseil-refined.webp"):
            self.assertIn(refined_asset, home)
            self.assertTrue((ROOT / "fmb-a-deposer" / refined_asset).is_file())
        self.assertIn("grid-template-columns:1fr", css)
        self.assertIn("/api/fixed-eligibility", script)
        self.assertIn("sessionStorage.setItem", script)
        self.assertNotIn("border-right:1px solid #e7ca7d88", css)
        self.assertNotIn("border-bottom:1px solid #e7ca7d55", css)

    def test_visual_overlay_resolves_design_archive_from_repository_root(self):
        data = {
            "source_url": "https://forfaitsmobileboxfr.wordpress.com",
            "items": [
                {
                    "type": "page", "id": "1", "title": "Accueil",
                    "slug": "accueil", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/",
                    "content": "<h1>Accueil</h1>",
                },
                {
                    "type": "page", "id": "52", "title": "Contact",
                    "slug": "contact", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/contact/",
                    "content": "<h1>Contact</h1><form class='lead-form'><input name='secret'></form>",
                },
                {
                    "type": "page", "id": "16", "title": "Demander une comparaison",
                    "slug": "demander-une-comparaison", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/demander-une-comparaison/",
                    "content": "<h1>Comparaison</h1><form class='lead-form'><input name='secret'></form>",
                },
                {
                    "type": "page", "id": "53", "title": "Mentions",
                    "slug": "mentions-legales-et-confidentialite", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/mentions-legales-et-confidentialite/",
                    "content": "<h2>7. Cookies</h2><p>Ancien texte</p><h2>8. Autres</h2>",
                },
                {
                    "type": "page", "id": "54", "title": "Merci",
                    "slug": "merci", "date": "2026-12-14",
                    "url": "https://forfaitsmobileboxfr.wordpress.com/merci/",
                    "content": "<h1>Merci</h1>",
                },
            ],
        }
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "dist"
            build_site.build_site(data, output, "", "https://example.test")
            overlay = ROOT / "fmb-a-deposer" / "apply_design.py"
            subprocess.run(
                [sys.executable, str(overlay), str(output), "https://example.test"],
                check=True,
            )
            home = (output / "index.html").read_text(encoding="utf-8")
            self.assertIn('id="eligibility-form"', home)
            self.assertIn('href="/assets/home-m.css"', home)

    def test_retention_is_twelve_months_as_approved(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        wrangler = (ROOT / "wrangler.toml").read_text(encoding="utf-8")
        self.assertIn("LEAD_COLLECTION_ENABLED", worker)
        self.assertIn("AES-GCM", worker)
        self.assertIn("Cf-Access-Jwt-Assertion", worker)
        self.assertIn("/api/admin/submissions.csv", worker)
        self.assertIn("/api/admin/prospects.csv", worker)
        self.assertIn("INSERT INTO submissions", worker)
        self.assertIn("INSERT INTO prospects", worker)
        self.assertIn("getUTCMonth() - 12", worker)
        self.assertNotIn("365 * 24 * 60 * 60", worker)
        self.assertIn("crons =", wrangler)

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
        self.assertIn("op.technology", diagnostic)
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


    def test_csv_export_neutralizes_spreadsheet_formulas(self):
        worker = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
        self.assertIn("Prevent spreadsheet formula execution", worker)
        self.assertIn(r"/^[\\u0000-\\u0020]*[=+@-]/", worker)
        self.assertIn("? \"'\" + text : text", worker)


if __name__ == "__main__":
    unittest.main()
