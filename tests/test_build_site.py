from pathlib import Path
import tempfile
import tomllib
import unittest

from build_site import (
    build_site,
    make_route_maps,
    rewrite_url,
    sanitize_content,
    write_privacy_addendum,
)


class BuildSiteTests(unittest.TestCase):
    def setUp(self):
        self.items = [
            {
                "type": "page",
                "id": "8",
                "slug": "accueil",
                "title": "Accueil",
                "date": "2026-12-01",
                "content": "<h1>Accueil</h1>",
                "url": "https://example.wordpress.com/",
            },
            {
                "type": "page",
                "id": "16",
                "slug": "contact",
                "title": "Contact",
                "date": "2026-12-01",
                "content": "<h1>Contact</h1>",
                "url": "https://example.wordpress.com/contact/",
            },
            {
                "type": "post",
                "id": "25",
                "slug": "guide-5g",
                "title": "Guide 5G",
                "date": "2026-12-01",
                "content": "<h1>Guide</h1>",
                "url": "https://example.wordpress.com/2026/12/guide-5g/",
            },
        ]
        self.routes_by_path, self.routes_by_id = make_route_maps(self.items)

    def test_internal_permalink_and_post_id_use_project_prefix(self):
        self.assertEqual(
            rewrite_url(
                "https://example.wordpress.com/contact/",
                "example.wordpress.com",
                "/forfaitsmobileboxfr",
                self.routes_by_path,
                self.routes_by_id,
            ),
            "/forfaitsmobileboxfr/contact/",
        )
        self.assertEqual(
            rewrite_url(
                "https://example.wordpress.com/?p=25",
                "example.wordpress.com",
                "/forfaitsmobileboxfr",
                self.routes_by_path,
                self.routes_by_id,
            ),
            "/forfaitsmobileboxfr/2026/12/guide-5g/",
        )

    def test_post_routes_keep_the_published_wordpress_permalink(self):
        self.assertEqual(
            rewrite_url(
                "https://example.wordpress.com/2026/12/guide-5g/",
                "example.wordpress.com",
                "",
                self.routes_by_path,
                self.routes_by_id,
            ),
            "/2026/12/guide-5g/",
        )

    def test_external_links_remain_and_active_content_is_removed(self):
        content = (
            '<p onclick="run()">Contact <a href="mailto:person@example.com">'
            "person@example.com</a></p><script>run()</script>"
            '<a href="https://example.org/guide">source</a>'
        )
        result = sanitize_content(
            content,
            "example.wordpress.com",
            "/forfaitsmobileboxfr",
            self.routes_by_path,
            self.routes_by_id,
        )
        self.assertNotIn("onclick", result)
        self.assertNotIn("script", result)
        self.assertNotIn("mailto:", result)
        self.assertNotIn("person@example.com", result)
        self.assertIn("https://example.org/guide", result)

    def test_preview_build_restores_forms_and_blocks_indexing(self):
        items = [
            self.items[0],
            {**self.items[1], "title": "Contact", "content": "<h1>Contact</h1>"},
        ]
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "preview"
            build_site(
                {"source_url": "https://example.wordpress.com", "items": items},
                output,
                "",
                "https://preview.example.netlify.app",
            )
            contact = (output / "contact" / "index.html").read_text(encoding="utf-8")
            self.assertIn('data-netlify="true"', contact)
            self.assertIn('name="verification-fibre"', contact)
            self.assertIn('action="/merci/"', contact)
            self.assertIn('content="noindex, nofollow"', contact)
            self.assertFalse((output / "sitemap.xml").exists())
            self.assertIn("Disallow: /", (output / "robots.txt").read_text(encoding="utf-8"))

    def test_indexable_build_writes_canonical_urls_and_sitemap(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "public"
            build_site(
                {"source_url": "https://example.wordpress.com", "items": self.items},
                output,
                "",
                "https://example.fr",
                indexable=True,
            )
            article = (output / "2026" / "12" / "guide-5g" / "index.html").read_text(
                encoding="utf-8"
            )
            sitemap = (output / "sitemap.xml").read_text(encoding="utf-8")
            self.assertIn('rel="canonical" href="https://example.fr/2026/12/guide-5g/"', article)
            self.assertIn("<loc>https://example.fr/2026/12/guide-5g/</loc>", sitemap)
            self.assertIn("Allow: /", (output / "robots.txt").read_text(encoding="utf-8"))

    def test_indexable_build_requires_https_origin(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                build_site(
                    {"source_url": "https://example.wordpress.com", "items": self.items},
                    Path(directory) / "public",
                    "",
                    "http://example.fr",
                    indexable=True,
                )

    def test_netlify_contexts_only_enable_indexing_for_production(self):
        config = tomllib.loads(Path("netlify.toml").read_text(encoding="utf-8"))
        self.assertEqual(config["build"]["environment"]["SITE_INDEXABLE"], "false")
        self.assertEqual(config["context"]["production"]["environment"]["SITE_INDEXABLE"], "true")
        self.assertEqual(config["context"]["deploy-preview"]["environment"]["SITE_INDEXABLE"], "false")
        command = config["build"]["command"]
        self.assertIn('if [ "$CONTEXT" = "production" ]', command)
        self.assertIn('SITE_ORIGIN="$URL"', command)
        self.assertIn("${DEPLOY_PRIME_URL:-${URL:-}}", command)
        with tempfile.TemporaryDirectory() as directory:
            production_origin = "https://forfaitsmobileboxfr.netlify.app"
            preview_origin = "https://deploy-preview-42--forfaitsmobileboxfr.netlify.app"
            production_output = Path(directory) / "production"
            preview_output = Path(directory) / "deploy-preview"
            build_site(
                {"source_url": "https://example.wordpress.com", "items": self.items},
                production_output,
                "",
                production_origin,
                config["context"]["production"]["environment"]["SITE_INDEXABLE"] == "true",
            )
            build_site(
                {"source_url": "https://example.wordpress.com", "items": self.items},
                preview_output,
                "",
                preview_origin,
                config["context"]["deploy-preview"]["environment"]["SITE_INDEXABLE"] == "true",
            )
            production_home = (production_output / "index.html").read_text(encoding="utf-8")
            preview_home = (preview_output / "index.html").read_text(encoding="utf-8")
            self.assertIn(f'rel="canonical" href="{production_origin}/"', production_home)
            self.assertNotIn("noindex, nofollow", production_home)
            self.assertTrue((production_output / "sitemap.xml").exists())
            self.assertIn(f'property="og:url" content="{preview_origin}/"', preview_home)
            self.assertIn("noindex, nofollow", preview_home)
            self.assertFalse((preview_output / "sitemap.xml").exists())

    def test_legal_notice_names_netlify_copy_and_separate_wordpress_source(self):
        result = write_privacy_addendum(
            "<p>Le site est hébergé par Automattic Inc. (WordPress.com), "
            "60 29th Street #343, San Francisco, CA 94110, États-Unis.</p>"
        )
        self.assertIn("Cette copie du site est hébergée par Netlify.", result)
        self.assertIn("reste hébergé séparément par Automattic (WordPress.com)", result)
        self.assertNotIn("60 29th Street", result)


if __name__ == "__main__":
    unittest.main()
