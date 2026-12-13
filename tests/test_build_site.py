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


if __name__ == "__main__":
    unittest.main()
