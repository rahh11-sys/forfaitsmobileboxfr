#!/usr/bin/env python3
"""Build a dependency-free static version of the published WordPress content."""

from __future__ import annotations

import argparse
import html
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit


ROOT = Path(__file__).resolve().parent
CONTENT_PATH = ROOT / "content" / "site-content.json"
ASSETS_PATH = ROOT / "assets"
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}
DROP_CONTENT_TAGS = {"button", "embed", "form", "iframe", "object", "script", "style"}
ALLOWED_ATTRIBUTES = {
    "alt", "cite", "class", "colspan", "controls", "datetime", "decoding",
    "height", "href", "id", "loading", "poster", "rel", "rowspan", "scope",
    "src", "start", "style", "target", "title", "type", "width",
}
EMAIL_RE = re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}")


def normalize_path(path: str) -> str:
    path = unquote(path or "/")
    if not path.startswith("/"):
        path = "/" + path
    return path.rstrip("/") or "/"


def normalize_baseurl(baseurl: str) -> str:
    baseurl = baseurl.strip()
    return "" if not baseurl or baseurl == "/" else "/" + baseurl.strip("/")


def site_url(path: str, baseurl: str) -> str:
    if not path.startswith("/"):
        path = "/" + path
    return baseurl + path


def route_for(item: dict[str, str]) -> str:
    slug = item["slug"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
        raise ValueError(f"Unsafe or empty WordPress slug: {slug!r}")
    if item["type"] == "page":
        return "/" if slug == "accueil" else f"/{slug}/"
    return f"/articles/{slug}/"


def make_route_maps(items: list[dict[str, str]]) -> tuple[dict[str, str], dict[str, str]]:
    by_path: dict[str, str] = {}
    by_id: dict[str, str] = {}
    for item in items:
        route = route_for(item)
        parsed = urlsplit(item.get("url", ""))
        if parsed.path or parsed.netloc:
            by_path[normalize_path(parsed.path)] = route
        by_id[item["id"]] = route
    return by_path, by_id


def rewrite_url(
    value: str,
    source_host: str,
    baseurl: str,
    routes_by_path: dict[str, str],
    routes_by_id: dict[str, str],
) -> str:
    parsed = urlsplit(value)
    if parsed.scheme and parsed.scheme.lower() not in {"http", "https"}:
        return "" if parsed.scheme.lower() in {"mailto", "javascript", "vbscript", "data", "tel"} else value

    route = None
    if parsed.hostname and parsed.hostname.lower() == source_host:
        post_ids = parse_qs(parsed.query).get("p", [])
        if post_ids:
            route = routes_by_id.get(post_ids[0])
        if route is None:
            route = routes_by_path.get(normalize_path(parsed.path))
        if route is None:
            return value
        return site_url(route, baseurl) + (f"#{parsed.fragment}" if parsed.fragment else "")

    if not parsed.scheme and not parsed.netloc and value.startswith("/"):
        route = routes_by_path.get(normalize_path(parsed.path))
        path = route or parsed.path
        return urlunsplit(("", "", site_url(path, baseurl), parsed.query, parsed.fragment))
    return value


class SafeContentParser(HTMLParser):
    def __init__(
        self,
        source_host: str,
        baseurl: str,
        routes_by_path: dict[str, str],
        routes_by_id: dict[str, str],
    ) -> None:
        super().__init__(convert_charrefs=True)
        self.source_host = source_host
        self.baseurl = baseurl
        self.routes_by_path = routes_by_path
        self.routes_by_id = routes_by_id
        self.output: list[str] = []
        self.suppressed: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self.suppressed:
            if tag in DROP_CONTENT_TAGS:
                self.suppressed.append(tag)
            return
        if tag in DROP_CONTENT_TAGS:
            self.suppressed.append(tag)
            return

        rendered_attrs = []
        for name, value in attrs:
            if value is None or name not in ALLOWED_ATTRIBUTES or name.startswith("on"):
                continue
            if name in {"href", "src", "cite", "poster"}:
                value = rewrite_url(
                    value, self.source_host, self.baseurl,
                    self.routes_by_path, self.routes_by_id,
                )
                if not value:
                    continue
            if name == "style":
                value = re.sub(r"url\s*\([^)]*\)|expression\s*\([^)]*\)", "", value, flags=re.I)
                value = re.sub(r"behavior\s*:[^;]+;?", "", value, flags=re.I)
            rendered_attrs.append(f' {name}="{html.escape(value, quote=True)}"')
        self.output.append(f"<{tag}{''.join(rendered_attrs)}>")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS and not self.suppressed:
            self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        if self.suppressed:
            if tag == self.suppressed[-1]:
                self.suppressed.pop()
            return
        if tag not in VOID_TAGS:
            self.output.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        if not self.suppressed:
            self.output.append(html.escape(data))

    def handle_entityref(self, name: str) -> None:
        if not self.suppressed:
            self.output.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if not self.suppressed:
            self.output.append(f"&#{name};")


def sanitize_content(
    source: str,
    source_host: str,
    baseurl: str,
    routes_by_path: dict[str, str],
    routes_by_id: dict[str, str],
) -> str:
    parser = SafeContentParser(source_host, baseurl, routes_by_path, routes_by_id)
    parser.feed(source)
    parser.close()
    return EMAIL_RE.sub("[coordonnées retirées]", "".join(parser.output))


def plain_text(markup: str) -> str:
    text = re.sub(r"<[^>]*>", " ", markup)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def escape(value: str) -> str:
    return html.escape(value, quote=True)


def format_date(value: str) -> str:
    return value[:10] if len(value) >= 10 else value


def layout(title: str, description: str, body: str, baseurl: str) -> str:
    logo = site_url("/assets/logo.png", baseurl)
    stylesheet = site_url("/assets/site.css", baseurl)
    nav = [
        ("Accueil", "/"),
        ("Forfaits mobiles", "/forfaits-mobiles/"),
        ("Box fibre", "/box-fibre/"),
        ("Guides", "/guides-et-conseils/"),
        ("Articles", "/articles/"),
        ("À propos", "/a-propos/"),
    ]
    nav_html = "".join(
        f'<a href="{site_url(path, baseurl)}">{escape(label)}</a>' for label, path in nav
    )
    return f"""<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(description[:300])}">
  <title>{escape(title)} | Forfait Mobile Box</title>
  <link rel="icon" type="image/png" href="{site_url('/assets/favicon.png', baseurl)}">
  <link rel="stylesheet" href="{stylesheet}">
</head>
<body>
  <a class="skip-link" href="#contenu">Aller au contenu</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="{site_url('/', baseurl)}" aria-label="Forfait Mobile Box, accueil">
        <img src="{logo}" width="56" height="52" alt="">
        <span>Forfait <strong>Mobile Box</strong></span>
      </a>
      <nav aria-label="Navigation principale">{nav_html}</nav>
    </div>
  </header>
  <main id="contenu" class="site-main">{body}</main>
  <footer class="site-footer">
    <div class="footer-inner">
      <p><strong>Forfait Mobile Box</strong> — le conseil télécom neutre, du côté du client.</p>
      <nav aria-label="Informations">
        <a href="{site_url('/mentions-legales-et-confidentialite/', baseurl)}">Mentions légales et confidentialité</a>
        <a href="{site_url('/contact/', baseurl)}">Contact</a>
        <a href="{site_url('/plan-de-site/', baseurl)}">Plan de site</a>
      </nav>
    </div>
  </footer>
</body>
</html>
"""


def static_notice(slug: str) -> str:
    if slug in {"contact", "demander-une-comparaison"}:
        return (
            '<aside class="static-notice" role="note"><strong>Information :</strong> '
            "cette version statique ne propose pas de formulaire. Aucun renseignement "
            "personnel n'est collecté ni transmis depuis cette page.</aside>"
        )
    if slug == "merci":
        return (
            '<aside class="static-notice" role="note"><strong>À noter :</strong> '
            "cette page est conservée à titre informatif. Ce site statique n'a envoyé "
            "ni enregistré aucune demande.</aside>"
        )
    return ""


def write_page(
    item: dict[str, str],
    output: Path,
    baseurl: str,
    source_host: str,
    routes_by_path: dict[str, str],
    routes_by_id: dict[str, str],
) -> None:
    body = sanitize_content(
        item.get("content", ""), source_host, baseurl, routes_by_path, routes_by_id
    )
    notice = static_notice(item["slug"])
    has_h1 = re.search(r"<h1(?:\s|>)", body, re.I) is not None
    heading = "" if has_h1 else f"<h1>{escape(item['title'])}</h1>"
    if item["type"] == "post":
        heading = ""
        if not has_h1:
            heading = f"<h1>{escape(item['title'])}</h1>"
        body = (
            f'<article class="article"><header class="article-heading">{heading}'
            f'<p class="article-date"><time datetime="{escape(format_date(item["date"]))}">'
            f'{escape(format_date(item["date"]))}</time></p></header>{body}</article>'
        )
    else:
        body = f'<article class="page-content">{heading}{body}</article>'
    output.parent.mkdir(parents=True, exist_ok=True)
    description = plain_text(body)
    output.write_text(
        layout(item["title"], description, notice + body, baseurl),
        encoding="utf-8",
    )


def render_article_index(items: list[dict[str, str]], baseurl: str) -> str:
    posts = sorted(
        (item for item in items if item["type"] == "post"),
        key=lambda item: (item["date"], item["title"]),
        reverse=True,
    )
    entries = []
    for item in posts:
        excerpt = plain_text(item.get("content", ""))[:260]
        link = site_url(route_for(item), baseurl)
        date = format_date(item["date"])
        entries.append(
            '<article class="article-card">'
            f'<p class="article-date"><time datetime="{escape(date)}">{escape(date)}</time></p>'
            f'<h2><a href="{link}">{escape(item["title"])}</a></h2>'
            f'<p>{escape(excerpt)}{ "…" if len(plain_text(item.get("content", ""))) > 260 else ""}</p>'
            f'<a class="read-more" href="{link}">Lire l’article <span aria-hidden="true">→</span></a>'
            '</article>'
        )
    body = (
        '<section class="listing-intro"><p class="eyebrow">Conseils et actualités</p>'
        '<h1>Articles et guides télécom</h1>'
        f'<p>Retrouvez les {len(posts)} articles publiés par Forfait Mobile Box.</p></section>'
        f'<div class="article-list">{"".join(entries)}</div>'
    )
    return layout(
        "Articles et guides télécom",
        "Guides pratiques, comparatifs et conseils pour choisir une offre mobile ou Internet.",
        body,
        baseurl,
    )


def build_site(data: dict, output: Path, baseurl: str) -> int:
    baseurl = normalize_baseurl(baseurl)
    items = data["items"]
    source_host = urlsplit(data["source_url"]).hostname or ""
    routes_by_path, routes_by_id = make_route_maps(items)

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    for item in items:
        route = route_for(item)
        target = output / ("index.html" if route == "/" else Path(route.strip("/")) / "index.html")
        write_page(item, target, baseurl, source_host, routes_by_path, routes_by_id)

    articles_index = output / "articles" / "index.html"
    articles_index.parent.mkdir(parents=True, exist_ok=True)
    articles_index.write_text(render_article_index(items, baseurl), encoding="utf-8")

    (output / "assets").mkdir(parents=True, exist_ok=True)
    for asset in ("logo.png", "favicon.png"):
        shutil.copy2(ASSETS_PATH / asset, output / "assets" / asset)
    (output / "assets" / "site.css").write_text(STYLESHEET, encoding="utf-8")
    return len(items)


STYLESHEET = """\
:root {
  color-scheme: light;
  --navy: #0b2a4a;
  --blue: #11618d;
  --ink: #203246;
  --muted: #64748b;
  --line: #dce5ed;
  --paper: #ffffff;
  --wash: #f3f7fa;
  --accent: #ffb27a;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  color: var(--ink);
  background: var(--paper);
  font: 16px/1.7 system-ui, -apple-system, "Segoe UI", sans-serif;
}
a { color: var(--blue); text-underline-offset: .18em; }
a:hover { color: var(--navy); }
.skip-link {
  position: absolute; left: -9999px; top: 0; z-index: 3;
  padding: .6rem 1rem; color: white; background: var(--navy);
}
.skip-link:focus { left: 1rem; }
.site-header { border-bottom: 1px solid var(--line); background: white; }
.header-inner, .footer-inner {
  width: min(1180px, calc(100% - 2.5rem));
  margin: auto;
}
.header-inner {
  min-height: 82px; display: flex; align-items: center;
  justify-content: space-between; gap: 1.5rem;
}
.brand {
  display: inline-flex; align-items: center; gap: .75rem;
  color: var(--navy); font-size: 1.08rem; line-height: 1.2;
  text-decoration: none; white-space: nowrap;
}
.brand img { object-fit: contain; }
.header-inner nav, .site-footer nav {
  display: flex; flex-wrap: wrap; align-items: center; gap: .4rem 1.15rem;
}
.header-inner nav a {
  color: var(--ink); font-size: .92rem; font-weight: 600; text-decoration: none;
}
.header-inner nav a:hover, .site-footer nav a:hover { color: var(--blue); }
.site-main { width: min(1080px, calc(100% - 2.5rem)); margin: 2rem auto 4rem; }
.page-content, .article { overflow-wrap: anywhere; }
.page-content > *, .article > * { max-width: 100%; }
.page-content img, .article img { max-width: 100%; height: auto; }
.page-content table, .article table { display: block; max-width: 100%; overflow-x: auto; }
.page-content h1, .article h1, .listing-intro h1 {
  color: var(--navy); line-height: 1.18; letter-spacing: -.025em;
}
.article-heading { border-bottom: 1px solid var(--line); margin-bottom: 2rem; }
.article-heading h1 { font-size: clamp(2rem, 5vw, 3.2rem); }
.article-date, .eyebrow { color: var(--muted); font-size: .9rem; }
.eyebrow { color: var(--blue); font-weight: 750; letter-spacing: .08em; text-transform: uppercase; }
.article-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 1rem; }
.article-card {
  padding: 1.4rem; border: 1px solid var(--line); border-radius: 14px;
  background: white; box-shadow: 0 6px 24px #0b2a4a08;
}
.article-card h2 { margin: .25rem 0 .65rem; font-size: 1.25rem; line-height: 1.35; }
.article-card h2 a { color: var(--navy); text-decoration: none; }
.article-card > p:not(.article-date) { color: #4a5b6d; }
.read-more { font-weight: 700; text-decoration: none; }
.static-notice {
  margin: 0 0 1.5rem; padding: 1rem 1.2rem;
  border-left: 4px solid var(--accent); border-radius: 8px;
  background: #fff7f0;
}
.site-footer { padding: 2rem 0; color: #eaf1f7; background: var(--navy); }
.site-footer p { margin: 0 0 .8rem; }
.site-footer nav a { color: #eaf1f7; font-size: .9rem; }
.site-footer nav a:hover { color: var(--accent); }
@media (max-width: 760px) {
  .header-inner { align-items: flex-start; flex-direction: column; padding: .8rem 0 1rem; gap: .5rem; }
  .header-inner nav { gap: .35rem .85rem; }
  .header-inner nav a { font-size: .86rem; }
  .site-main { margin-top: 1.25rem; }
}
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=CONTENT_PATH)
    parser.add_argument("--output", type=Path, default=ROOT / "site")
    parser.add_argument(
        "--baseurl",
        default=os.environ.get("PAGES_BASEURL", "/forfaitsmobileboxfr"),
        help="URL prefix for project Pages (use an empty string for a custom domain).",
    )
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    count = build_site(data, args.output, args.baseurl)
    print(f"Built {count} published pages and posts in {args.output}")


if __name__ == "__main__":
    main()
