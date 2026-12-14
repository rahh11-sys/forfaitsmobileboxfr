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
            ],
        }
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "dist"
            count = build_site.build_site(data, output, "", "https://example.test")
            self.assertEqual(count, 2)
            contact = (output / "contact" / "index.html").read_text(encoding="utf-8")
            self.assertIn('<link rel="canonical" href="https://example.test/contact/">', contact)
            self.assertIn('action="/api/leads"', contact)
            self.assertIn('name="phone" type="tel"', contact)
            self.assertIn('name="consent"', contact)
            self.assertIn("traitée en interne", contact)
            self.assertNotIn("name='secret'", contact)
            self.assertTrue((output / "sitemap.xml").exists())
            self.assertIn("https://example.test/articles/guide-test/", (output / "sitemap.xml").read_text(encoding="utf-8"))
            self.assertIn("Sitemap: https://example.test/sitemap.xml", (output / "robots.txt").read_text(encoding="utf-8"))

    def test_missing_site_origin_is_rejected(self):
        data = {"source_url": "https://example.test", "items": []}
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(ValueError):
                build_site.build_site(data, Path(temp) / "dist", "", "")


if __name__ == "__main__":
    unittest.main()
