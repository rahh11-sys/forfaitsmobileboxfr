#!/usr/bin/env python3
"""Prepare the validated Netlify visual export for the FMB-FR custom domain.

This build step preserves the exported design and routes, fixes preview-only SEO
metadata, writes an indexable robots.txt and sitemap, and carries legacy redirects
into Netlify's _redirects file. Lead forms deliberately remain in preview mode.
"""
from __future__ import annotations

import re
import shutil
import tomllib
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "netlify-export"
OUTPUT = ROOT / "dist"
SITE = "https://forfaitsmobilebox.com"
PREVIEW_HOST = "https://forfait-mobile-box.netlify.app"


def route_for(html_file: Path) -> str:
    relative = html_file.relative_to(OUTPUT).parent.as_posix()
    return "/" if relative == "." else f"/{relative}/"


def patch_html(html_file: Path) -> None:
    content = html_file.read_text(encoding="utf-8")
    route = route_for(html_file)
    canonical = SITE + route
    is_confirmation = route.rstrip("/") == "/merci"

    robots = "noindex,nofollow" if is_confirmation else "index,follow,max-image-preview:large"
    robots_tag = f'<meta name="robots" content="{robots}">'
    pattern = r'<meta\s+name=["\']robots["\']\s+content=["\'][^"\']*["\']\s*/?>'
    if re.search(pattern, content, flags=re.I):
        content = re.sub(pattern, robots_tag, content, count=1, flags=re.I)
    else:
        content = re.sub(r"</head>", f"  {robots_tag}\n</head>", content, count=1, flags=re.I)

    canonical_tag = f'<link rel="canonical" href="{canonical}">'
    canonical_pattern = r'<link\s+rel=["\']canonical["\']\s+href=["\'][^"\']*["\']\s*/?>'
    if re.search(canonical_pattern, content, flags=re.I):
        content = re.sub(canonical_pattern, canonical_tag, content, count=1, flags=re.I)
    else:
        content = re.sub(r"</head>", f"  {canonical_tag}\n</head>", content, count=1, flags=re.I)

    content = content.replace(PREVIEW_HOST + route, canonical)
    content = re.sub(
        r'(<meta\s+property=["\']og:url["\']\s+content=["\'])[^"\']*(["\']\s*/?>)',
        lambda match: match.group(1) + canonical + match.group(2),
        content,
        flags=re.I,
    )
    html_file.write_text(content, encoding="utf-8")


def write_redirects() -> int:
    config_path = SOURCE / "netlify.toml"
    config = tomllib.loads(config_path.read_text(encoding="utf-8"))
    rules = config.get("redirects", [])
    lines: list[str] = []
    for rule in rules:
        if any(rule.get(key) for key in ("query", "conditions", "headers")):
            raise RuntimeError("A legacy redirect uses advanced conditions; refusing to drop it.")
        source = rule.get("from")
        target = rule.get("to")
        status = int(rule.get("status", 301))
        if not source or not target:
            raise RuntimeError("Invalid legacy redirect without from/to.")
        suffix = "!" if rule.get("force", False) else ""
        lines.append(f"{source} {target} {status}{suffix}")
    (OUTPUT / "_redirects").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(lines)


def main() -> None:
    if not SOURCE.is_dir():
        raise SystemExit("Missing netlify-export directory; build aborted.")
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    shutil.copytree(SOURCE, OUTPUT, ignore=shutil.ignore_patterns("netlify.toml"))

    pages = sorted(OUTPUT.rglob("*.html"))
    if not pages:
        raise SystemExit("No exported HTML pages found; build aborted.")
    for page in pages:
        patch_html(page)

    (OUTPUT / "robots.txt").write_text(
        "User-agent: *\nAllow: /\nSitemap: " + SITE + "/sitemap.xml\n",
        encoding="utf-8",
    )

    sitemap_urls = [
        SITE + route_for(page)
        for page in pages
        if route_for(page).rstrip("/") != "/merci"
    ]
    sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n'
    sitemap += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    sitemap += "".join(f"  <url><loc>{escape(url)}</loc></url>\n" for url in sitemap_urls)
    sitemap += "</urlset>\n"
    (OUTPUT / "sitemap.xml").write_text(sitemap, encoding="utf-8")

    redirect_count = write_redirects()
    print(
        f"Prepared {len(pages)} pages, {redirect_count} legacy redirects, "
        f"{len(sitemap_urls)} sitemap URLs. Lead forms remain disabled."
    )


if __name__ == "__main__":
    main()
