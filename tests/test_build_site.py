import unittest

from build_site import make_route_maps, rewrite_url, sanitize_content


class BuildSiteTests(unittest.TestCase):
    def setUp(self):
        self.items = [
            {
                "type": "page",
                "id": "8",
                "slug": "accueil",
                "url": "https://example.wordpress.com/",
            },
            {
                "type": "page",
                "id": "16",
                "slug": "contact",
                "url": "https://example.wordpress.com/contact/",
            },
            {
                "type": "post",
                "id": "25",
                "slug": "guide-5g",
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
            "/forfaitsmobileboxfr/articles/guide-5g/",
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

    def test_published_snapshot_internal_links_resolve_to_published_routes(self):
        from pathlib import Path
        from urllib.parse import urlsplit
        import json
        import re

        root = Path(__file__).resolve().parents[1]
        snapshot = json.loads((root / "content" / "site-content.json").read_text(encoding="utf-8"))
        source_host = urlsplit(snapshot["source_url"]).hostname
        routes_by_path, _ = make_route_maps(snapshot["items"])
        checked = 0
        for item in snapshot["items"]:
            for href in re.findall(r"""href\s*=\s*["']([^"']+)["']""", item.get("content", ""), re.I):
                if not href or href.startswith("#") or href.lower().startswith(("mailto:", "tel:", "javascript:")):
                    continue
                parsed = urlsplit(href)
                if parsed.hostname and parsed.hostname.lower() != source_host:
                    continue
                if parsed.scheme and parsed.scheme.lower() not in {"http", "https"}:
                    continue
                path = (parsed.path or "/").rstrip("/") or "/"
                self.assertIn(path, routes_by_path, f"Lien interne sans destination publiée : {href} (page {item['slug']})")
                checked += 1
        self.assertGreater(checked, 500)

    def test_generated_stylesheet_supports_keyboard_and_mobile_navigation(self):
        from build_site import STYLESHEET

        self.assertIn(":focus-visible", STYLESHEET)
        self.assertIn("min-height: 44px", STYLESHEET)
        self.assertIn("@media (max-width: 760px)", STYLESHEET)
        self.assertIn("@media (prefers-reduced-motion: reduce)", STYLESHEET)

    def test_network_diagnostic_rejects_unbounded_or_unconsented_input(self):
        from pathlib import Path

        source = (Path(__file__).resolve().parents[1] / "src" / "network-engine.js").read_text(encoding="utf-8")
        self.assertIn('declaredLength > 8192', source)
        self.assertIn('byteLength > 8192', source)
        self.assertIn('body.consent !== true', source)
        self.assertIn('invalid_address_or_consent', source)
        self.assertIn('Object.keys(body).some', source)

    def test_network_diagnostic_exposes_data_provenance_and_freshness(self):
        from pathlib import Path

        source = (Path(__file__).resolve().parents[1] / "src" / "network-engine.js").read_text(encoding="utf-8")
        self.assertIn("source_version, granularity, method, updated_at", source)
        self.assertIn("sourceVersions", source)
        self.assertIn("granularities", source)
        self.assertIn("methods", source)
        self.assertIn('freshness: "unknown"', source)
        self.assertIn('ageDays > 400 ? "old" : "recent"', source)
        self.assertIn('"theoretical"', source)
        self.assertIn('"observed_measurements"', source)

    def test_network_diagnostic_keeps_coverage_and_qos_versions_separate(self):
        from pathlib import Path

        root = Path(__file__).resolve().parents[1]
        engine = (root / "src" / "network-engine.js").read_text(encoding="utf-8")
        page = (root / "src" / "diagnostic.js").read_text(encoding="utf-8")
        self.assertIn('startsWith("ARCEP-COVERAGE-")', engine)
        self.assertIn('startsWith("ARCEP-QoS-")', engine)
        self.assertIn('status: !rows.length ? "missing"', engine)
        self.assertIn('"mixed_versions"', engine)
        self.assertIn('ageDays > 400 ? "old" : "recent"', engine)
        self.assertIn('comparison:queryLimitReached ? "incomplete_query_no_reliable_comparison" : "separate_datasets_no_combined_score"', engine)
        self.assertIn("Aucun score global combinant ces données", page)
        self.assertIn("Couverture 4G", page)
        self.assertIn("Mesures QoS", page)

    def test_network_diagnostic_marks_partial_data_without_claiming_reliable_comparison(self):
        from pathlib import Path

        source = (Path(__file__).resolve().parents[1] / "src" / "network-engine.js").read_text(encoding="utf-8")
        self.assertIn('status: hasAnyUsableDataset ? "available" : "partial"', source)
        self.assertIn('status: coverageQuality.status', source)
        self.assertIn('qosStatus: qosQuality.status', source)
        self.assertIn('versions.length > 1 ? "mixed_versions"', source)
        self.assertIn('freshness.freshness === "old" ? "old" : "available"', source)
        self.assertIn("queryLimitReached", source)
        self.assertIn("incomplete_query_no_reliable_comparison", source)
        self.assertIn("cells: rows.length", source)

    def test_arcep_importers_replace_only_their_own_dataset_and_stamp_qos(self):
        from pathlib import Path

        root = Path(__file__).resolve().parents[1]
        coverage = (root / "tools" / "import_arcep_coverage.py").read_text(encoding="utf-8")
        qos = (root / "tools" / "import_arcep_qos.py").read_text(encoding="utf-8")
        self.assertIn("DELETE FROM network_grid WHERE source_version LIKE 'ARCEP-COVERAGE-%'", coverage)
        self.assertIn("DELETE FROM network_grid WHERE source_version LIKE 'ARCEP-QoS-%'", qos)
        self.assertNotIn("DELETE FROM network_grid;", coverage)
        self.assertNotIn("DELETE FROM network_grid;", qos)
        self.assertIn("now = int(time.time())", qos)
        self.assertIn('"ARCEP-QoS-{campaign_year}"', qos)
        self.assertIn("BEGIN TRANSACTION;", coverage)
        self.assertIn("BEGIN TRANSACTION;", qos)
        self.assertIn("COMMIT;", coverage)
        self.assertIn("COMMIT;", qos)


if __name__ == "__main__":
    unittest.main()
