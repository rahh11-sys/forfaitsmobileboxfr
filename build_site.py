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


def layout(title: str, description: str, body: str, baseurl: str, canonical_url: str, robots_directive: str = "index,follow,max-image-preview:large") -> str:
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
  <meta name="robots" content="{escape(robots_directive)}">
  <link rel="canonical" href="{escape(canonical_url)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="{escape(title)} | Forfait Mobile Box">
  <meta property="og:description" content="{escape(description[:300])}">
  <meta property="og:url" content="{escape(canonical_url)}">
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


def lead_form(slug: str, baseurl: str) -> str:
    comparison = slug == "demander-une-comparaison"
    heading = "Demande de comparaison" if comparison else "Demande de vérification fibre"
    type_label = "Offre recherchée" if comparison else "Type de vérification souhaitée"
    type_options = (
        '<option value="Forfait mobile">Forfait mobile</option>'
        '<option value="Box fibre">Box fibre</option>'
        '<option value="Box 4G">Box 4G</option>'
        '<option value="Box 5G">Box 5G</option>'
        '<option value="Fibre + mobile">Fibre + mobile</option>'
    ) if comparison else (
        '<option value="Adresse">Par adresse</option>'
        '<option value="Référence PTO">Par référence PTO</option>'
        '<option value="Adresse et PTO">Par adresse et PTO</option>'
    )
    return f"""<section id="formulaire" class="lead-form-wrap" aria-labelledby="lead-form-title">
  <h2 id="lead-form-title">{heading}</h2>
  <p>Votre demande est traitée en interne par Forfait Mobile Box. Aucune transmission à un opérateur ou partenaire commercial n'est effectuée par ce formulaire.</p>
  <form class="lead-form" method="post" action="{site_url('/api/leads', baseurl)}">
    <label>Nom et prénom <input name="name" type="text" maxlength="120" autocomplete="name" required></label>
    <label>Adresse e-mail <input name="email" type="email" maxlength="254" autocomplete="email" required></label>
    <input type="hidden" name="eligibility_receipt" value="">
    <label>Téléphone (facultatif) <input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
    <label>{type_label} <select name="request_type" required><option value="">Choisir</option>{type_options}</select></label>
    <label>Adresse ou voie (facultatif) <input name="street" type="text" maxlength="180" autocomplete="street-address"></label>
    <label>Complément d'adresse (facultatif) <input name="address_extra" type="text" maxlength="180"></label>
    <div class="form-row">
      <label>Code postal <input name="postal_code" inputmode="numeric" pattern="[0-9]{{5}}" maxlength="5" autocomplete="postal-code" required></label>
      <label>Commune <input name="city" type="text" maxlength="100" autocomplete="address-level2" required></label>
    </div>
    <label>Référence PTO (facultatif) <input name="pto" type="text" maxlength="80"></label>
    <label>Opérateur(s) à vérifier (facultatif) <input name="operator" type="text" maxlength="160"></label>
    <label>Votre message (facultatif) <textarea name="message" rows="5" maxlength="3000"></textarea></label>
    <label class="honeypot" aria-hidden="true">Ne pas remplir <input name="website" tabindex="-1" autocomplete="off"></label>
    <fieldset class="consent-group"><legend>Traitement de votre demande</legend>
      <label class="consent-label"><input type="checkbox" name="consent_processing" value="yes" required> J'accepte que Forfait Mobile Box traite les informations fournies pour étudier et gérer cette demande.</label>
    </fieldset>
    <fieldset class="consent-group"><legend>Vos choix de contact (facultatifs)</legend>
      <label class="consent-label"><input type="checkbox" name="contact_email_reply" value="yes"> J'autorise une réponse par e-mail au sujet de cette demande.</label>
      <label class="consent-label"><input type="checkbox" name="contact_phone_call" value="yes"> J'autorise un appel téléphonique au sujet de cette demande.</label>
      <label class="consent-label"><input type="checkbox" name="contact_other" value="yes"> J'autorise un autre moyen de contact, à préciser dans mon message.</label>
      <label class="consent-label"><input type="checkbox" name="marketing_opt_in" value="yes"> J'accepte de recevoir ultérieurement des informations et offres commerciales de Forfait Mobile Box.</label>
      <label class="consent-label"><input type="checkbox" name="partner_transfer" value="yes"> Je souhaite être recontacté au sujet d'une transmission à un opérateur ou partenaire identifié ; cette transmission nécessitera une confirmation spécifique avant tout partage.</label>
    </fieldset>
    <p class="form-privacy">Téléphone facultatif. Les demandes envoyées et les autorisations de contact sont enregistrées séparément. Les cases facultatives sont décochées par défaut. Aucune transmission à un partenaire n'est effectuée sur la seule base de ce formulaire. Consultez les <a href="{site_url('/mentions-legales-et-confidentialite/', baseurl)}">informations sur les données personnelles</a>.</p>
    <button type="submit">Envoyer ma demande</button>
    <p class="form-status" role="status" aria-live="polite"></p>
  </form>
</section>"""


def contact_form(baseurl: str) -> str:
    """Simple contact form; keeps the consent blocks of the shared lead form."""
    full = lead_form("demander-une-comparaison", baseurl)
    start = full.index("    <label>Téléphone (facultatif)")
    end = full.index('    <label class="honeypot"')
    fields = """    <label>Téléphone (facultatif) <input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
    <label>Code postal <input name="postal_code" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" autocomplete="postal-code" required></label>
    <label>Votre message <textarea name="message" rows="5" maxlength="3000" required></textarea></label>
    <input type="hidden" name="request_type" value="Contact">
"""
    form = full[:start] + fields + full[end:]
    return form.replace("Demande de comparaison</h2>", "Envoyez votre message</h2>")


def static_notice(slug: str, baseurl: str) -> str:
    if slug == "contact":
        return contact_form(baseurl)
    if slug in {"demander-une-comparaison"}:
        return lead_form(slug, baseurl)
    if slug == "merci":
        return (
            '<aside class="static-notice" role="note"><strong>Confirmation :</strong> '
            "si vous arrivez ici après l'envoi du formulaire, votre demande a été enregistrée "
            "et sera traitée en interne. Aucune transmission à un partenaire commercial n'est effectuée.</aside>"
        )
    return ""


def write_page(
    item: dict[str, str],
    output: Path,
    baseurl: str,
    source_host: str,
    routes_by_path: dict[str, str],
    routes_by_id: dict[str, str],
    site_origin: str,
) -> None:
    body = sanitize_content(
        item.get("content", ""), source_host, baseurl, routes_by_path, routes_by_id
    )
    notice = static_notice(item["slug"], baseurl)
    if item["slug"] == "contact":
        body = ""  # the imported text describes the former fibre-check form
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
    canonical_url = absolute_url(route_for(item), baseurl, site_origin)
    output.write_text(
        layout(item["title"], description, notice + body, baseurl, canonical_url, "noindex,nofollow" if item["slug"] == "merci" else "index,follow,max-image-preview:large"),
        encoding="utf-8",
    )


def render_article_index(items: list[dict[str, str]], baseurl: str, site_origin: str) -> str:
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
        absolute_url("/articles/", baseurl, site_origin),
    )


def absolute_url(path: str, baseurl: str, site_origin: str) -> str:
    return site_origin.rstrip("/") + site_url(path, baseurl)


def write_seo_files(items: list[dict[str, str]], output: Path, baseurl: str, site_origin: str) -> None:
    urls = {"/articles/"}
    urls.update(route_for(item) for item in items if item["slug"] != "merci")
    entries = []
    for path in sorted(urls):
        matching = [item for item in items if route_for(item) == path]
        lastmod = max((format_date(item.get("date", "")) for item in matching), default="")
        lastmod_tag = f"<lastmod>{escape(lastmod)}</lastmod>" if lastmod else ""
        entries.append(
            f"<url><loc>{escape(absolute_url(path, baseurl, site_origin))}</loc>{lastmod_tag}</url>"
        )
    sitemap = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(entries)
        + "\n</urlset>\n"
    )
    (output / "sitemap.xml").write_text(sitemap, encoding="utf-8")
    (output / "robots.txt").write_text(
        "User-agent: *\nAllow: /\n"
        f"Sitemap: {site_origin.rstrip('/')}{site_url('/sitemap.xml', baseurl)}\n",
        encoding="utf-8",
    )


def build_site(data: dict, output: Path, baseurl: str, site_origin: str) -> int:
    baseurl = normalize_baseurl(baseurl)
    if not site_origin.startswith(("https://", "http://")):
        raise ValueError("Set --site-url or SITE_URL to the public HTTPS site origin.")
    items = data["items"]
    source_host = urlsplit(data["source_url"]).hostname or ""
    routes_by_path, routes_by_id = make_route_maps(items)

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    for item in items:
        route = route_for(item)
        target = output / ("index.html" if route == "/" else Path(route.strip("/")) / "index.html")
        write_page(item, target, baseurl, source_host, routes_by_path, routes_by_id, site_origin)

    articles_index = output / "articles" / "index.html"
    articles_index.parent.mkdir(parents=True, exist_ok=True)
    articles_index.write_text(render_article_index(items, baseurl, site_origin), encoding="utf-8")
    write_seo_files(items, output, baseurl, site_origin)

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
.lead-form-wrap {
  margin: 1.5rem 0 2rem; padding: clamp(1rem, 4vw, 2rem);
  border: 1px solid var(--line); border-radius: 16px; background: var(--wash);
}
.lead-form { display: grid; gap: 1rem; }
.lead-form label { display: grid; gap: .35rem; font-weight: 650; }
.lead-form input:not([type="checkbox"]), .lead-form select, .lead-form textarea {
  width: 100%; min-height: 46px; padding: .7rem .8rem;
  border: 1px solid #aebdca; border-radius: 8px; background: white;
  color: var(--ink); font: inherit;
}
.lead-form input:focus, .lead-form select:focus, .lead-form textarea:focus {
  outline: 3px solid #11618d33; border-color: var(--blue);
}
.form-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 1rem; }
.lead-form .consent-label { display: flex; align-items: flex-start; gap: .65rem; font-weight: 500; }
.consent-label input { margin-top: .4rem; }
.form-privacy { margin: 0; color: var(--muted); font-size: .9rem; }
.lead-form button {
  justify-self: start; min-height: 48px; padding: .7rem 1.3rem;
  border: 0; border-radius: 8px; color: white; background: var(--blue);
  font: inherit; font-weight: 750; cursor: pointer;
}
.lead-form button:hover { background: var(--navy); }
.honeypot { position: absolute !important; left: -10000px !important; width: 1px; height: 1px; overflow: hidden; }
@media (max-width: 560px) { .form-row { grid-template-columns: 1fr; } }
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
/* Accueil et blocs importés de WordPress */
.wp-block-buttons { display: flex; flex-wrap: wrap; gap: .9rem; margin: 1.6rem 0 1rem; }
.wp-block-button__link { display: inline-block; padding: .85rem 1.5rem; border: 1px solid transparent; border-style: solid; border-radius: 10px; font-weight: 700; line-height: 1.3; text-decoration: none; transition: transform .15s, box-shadow .15s; }
.wp-block-button__link:hover { transform: translateY(-2px); box-shadow: 0 8px 20px #0b2a4a40; }
a:focus-visible, button:focus-visible { outline: 3px solid #e8650a; outline-offset: 3px; }
.wp-block-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: 1.25rem; margin-top: 1.75rem; }
.wp-block-column { background: #fff; color: var(--ink); border-top: 4px solid #e8650a; border-radius: 4px 4px 16px 16px; padding: 1.25rem 1.4rem; box-shadow: 0 10px 30px #0b2a4a14; }
.site-main:has(.alignfull) { width: 100%; margin: 0; }
.site-main .alignfull { padding-inline: max(24px, calc(50% - 540px)) !important; }
.alignfull h2 { line-height: 1.2; letter-spacing: -.02em; max-width: 24ch; }
.alignfull p { max-width: 65ch; }
/* Bandeau : ondes d'une antenne */
.page-content > .alignfull:first-child { position: relative; overflow: hidden; background: repeating-radial-gradient(circle at 92% 108%, transparent 0 58px, #ffffff1c 59px 61px), radial-gradient(circle at 92% 108%, #e8650a 0 26px, transparent 27px), linear-gradient(120deg, #071d36, #11618d) !important; }
.alignfull:first-child h1 { max-width: 22ch; margin: .4rem 0 1rem; font-size: clamp(2.4rem, 6vw, 4.4rem) !important; line-height: 1.05 !important; letter-spacing: -.035em; }
.alignfull:first-child > p:first-child { text-transform: none !important; letter-spacing: 0 !important; font-size: 1.05rem !important; }
@media (max-width: 620px) { .header-inner { flex-direction: column; padding-block: .8rem; gap: .5rem; } .wp-block-button, .wp-block-button__link { width: 100%; text-align: center; } }
@media (prefers-reduced-motion: reduce) { .wp-block-button__link { transition: none; } }
/* Palette du blog : bleu nuit, or champagne, crème */
:root { --navy: #101d35; --ink: #26384a; --blue: #7b6133; --line: #e8e2d5; --wash: #f8f7f3; --accent: #d8b878; }
body { background: #f8f7f3; }
.site-header { background: #101d35; border-bottom: 1px solid #c8a96b; }
.brand, .header-inner nav a { color: #f5dfaa; }
.header-inner nav a:hover { color: #fff; }
.brand img { border-radius: 8px; }
.site-footer { background: #101d35 !important; border-top: 1px solid #c8a96b; }
.page-content > .alignfull:first-child { background: repeating-radial-gradient(circle at 92% 108%, transparent 0 58px, #d8b87833 59px 61px), radial-gradient(ellipse at 50% 0%, #30486a, #172b49 48%, #101d35) !important; }
.alignfull:first-child > p:first-child { color: #f5dfaa !important; }
.alignfull[style*="#eef4fb"], .alignfull[style*="#fff4ec"], .alignfull[style*="#fff5ec"] { background: #f3ecdd !important; }
.alignfull[style*="background-color:#e8650a"] { background: linear-gradient(135deg, #101d35, #263d5d) !important; color: #fffaf0 !important; }
.alignfull[style*="background-color:#e8650a"] :is(h2, p) { color: #fffaf0 !important; }
.wp-block-button__link, .lead-form button { background: linear-gradient(135deg, #f5dfaa, #c9a45e) !important; color: #15213a !important; border-color: #c8a96b !important; border-radius: 30px !important; }
.alignfull:first-child .wp-block-button + .wp-block-button a { background: transparent !important; color: #f5dfaa !important; }
.wp-block-column, .alignfull [style*="border"]:not(a) { border-color: #c8a96b !important; }
.page-content [style*="color:#e8650a"] { color: #80622b !important; }
.page-content .alignfull a:not(.wp-block-button__link) { color: #7b6133 !important; }
a:focus-visible, button:focus-visible { outline-color: #c9a45e; }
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
    parser.add_argument(
        "--site-url",
        default=os.environ.get("SITE_URL", ""),
        help="Public HTTPS origin used for canonical URLs and the sitemap.",
    )
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    count = build_site(data, args.output, args.baseurl, args.site_url)
    print(f"Built {count} published pages and posts in {args.output}")


if __name__ == "__main__":
    main()
