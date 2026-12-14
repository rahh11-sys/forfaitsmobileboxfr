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
    source_path = normalize_path(urlsplit(item.get("url", "")).path)
    if source_path != "/" and re.fullmatch(r"/(?:[a-z0-9][a-z0-9-]*/)*[a-z0-9][a-z0-9-]*", source_path):
        return f"{source_path}/"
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


def layout(
    title: str,
    description: str,
    body: str,
    baseurl: str,
    route: str = "/",
    site_origin: str = "",
    indexable: bool = False,
    content_type: str = "website",
) -> str:
    logo = site_url("/assets/logo.png", baseurl)
    stylesheet = site_url("/assets/site.css", baseurl)
    public_url = site_origin + site_url(route, baseurl) if site_origin else ""
    canonical = (
        f'<link rel="canonical" href="{escape(public_url)}">\n'
        if indexable and public_url
        else ""
    )
    robots = "" if indexable else '<meta name="robots" content="noindex, nofollow">\n'
    social_url = (
        f'<meta property="og:url" content="{escape(public_url)}">\n'
        f'<meta property="og:image" content="{escape(site_origin + logo)}">\n'
        f'<meta name="twitter:image" content="{escape(site_origin + logo)}">\n'
        if site_origin
        else ""
    )
    nav = [
        ("Accueil", "/"),
        ("Forfaits mobiles", "/forfaits-mobiles/"),
        ("Box fibre", "/box-fibre/"),
        ("Box 4G / 5G", "/box-4g/"),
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
  {robots}{canonical}<meta property="og:locale" content="fr_FR">
  <meta property="og:type" content="{escape(content_type)}">
  <meta property="og:title" content="{escape(title)}">
  <meta property="og:description" content="{escape(description[:300])}">
  {social_url}<meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="{escape(title)}">
  <meta name="twitter:description" content="{escape(description[:300])}">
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


def request_form(slug: str, baseurl: str) -> str:
    if slug not in {"contact", "demander-une-comparaison"}:
        return ""
    is_fibre = slug == "contact"
    title = "Demande de vérification fibre" if is_fibre else "Votre demande de comparaison"
    kind_options = (
        '<option value="adresse">Par adresse</option>'
        '<option value="pto">Par référence PTO</option>'
        '<option value="adresse-et-pto">Par adresse et référence PTO</option>'
        if is_fibre
        else '<option value="mobile">Forfait mobile</option>'
        '<option value="fibre">Box fibre</option>'
        '<option value="4g-5g">Box 4G / 5G</option>'
        '<option value="autre">Autre besoin télécom</option>'
    )
    address_fields = (
        '<label>Adresse : numéro et nom de la voie'
        '<input name="adresse" autocomplete="street-address"></label>'
        '<label>Complément d’adresse (facultatif)'
        '<input name="complement-adresse" autocomplete="address-line2"></label>'
        '<div class="form-grid">'
        '<label>Code postal<input name="code-postal" inputmode="numeric" '
        'autocomplete="postal-code" maxlength="5" pattern="[0-9]{5}"></label>'
        '<label>Commune<input name="commune" autocomplete="address-level2"></label>'
        '</div>'
    )
    pto_field = (
        '<label>Référence PTO (facultatif)'
        '<input name="reference-pto" autocomplete="off">'
        '<small>Recopiez-la exactement si vous l’avez. Ne la publiez pas ailleurs.</small>'
        '</label>'
        if is_fibre
        else ""
    )
    budget_field = (
        ""
        if is_fibre
        else '<label>Budget mensuel envisagé (facultatif)'
        '<input name="budget-mensuel" inputmode="decimal" autocomplete="off"></label>'
    )
    operator_choices = "".join(
        f'<label class="checkbox-label"><input type="checkbox" name="operateurs[]" '
        f'value="{escape(operator)}"> {escape(operator)}</label>'
        for operator in (
            "Orange", "SFR", "Bouygues Telecom", "Free",
            "RED by SFR", "Sosh", "Autre", "Aucun pour le moment",
        )
    )
    message_label = (
        "Précisions utiles ou résultat déjà obtenu (facultatif)"
        if is_fibre
        else "Votre besoin ou votre offre actuelle (facultatif)"
    )
    return f"""<section class="request-panel" aria-labelledby="request-form-title">
  <h2 id="request-form-title">{title}</h2>
  <p>Les informations envoyées sont enregistrées par Netlify Forms pour être traitées par Forfait Mobile Box. Elles ne sont pas transmises automatiquement aux opérateurs. Toute transmission nécessitera votre accord explicite ultérieur.</p>
  <form name="{'verification-fibre' if is_fibre else 'demande-comparaison'}"
        method="POST" data-netlify="true" netlify-honeypot="bot-field"
        action="{site_url('/merci/', baseurl)}">
    <input type="hidden" name="form-name" value="{'verification-fibre' if is_fibre else 'demande-comparaison'}">
    <p class="form-honeypot"><label>Ne pas remplir<input name="bot-field" tabindex="-1" autocomplete="off"></label></p>
    <div class="form-grid">
      <label>Nom et prénom<input name="nom" autocomplete="name" required></label>
      <label>Adresse e-mail<input name="email" type="email" autocomplete="email" required></label>
      <label>Téléphone (facultatif)<input name="telephone" type="tel" autocomplete="tel"></label>
      <label>Type de {'vérification souhaitée' if is_fibre else 'besoin'}<select name="type-demande" required>
        <option value="" selected disabled>Choisissez une option</option>{kind_options}
      </select></label>
    </div>
    {address_fields}{pto_field}{budget_field}
    <fieldset>
      <legend>Opérateur(s) à examiner (facultatif)</legend>
      <p class="field-help">Votre choix sert à préparer la réponse et ne vaut pas autorisation de partager vos coordonnées.</p>
      <div class="checkbox-grid">{operator_choices}</div>
    </fieldset>
    <fieldset>
      <legend>Contact téléphonique (facultatif)</legend>
      <label class="checkbox-label"><input type="checkbox" name="accord-appel" value="oui">
        J’autorise Forfait Mobile Box à me contacter par téléphone au sujet de cette demande.</label>
      <label>Créneau souhaité (facultatif)<select name="creneau-appel">
        <option value="">Aucun créneau indiqué</option>
        <option value="matin">Matin</option><option value="apres-midi">Après-midi</option>
      </select></label>
    </fieldset>
    <label>{message_label}<textarea name="message" rows="5"></textarea></label>
    <label>Durée de conservation souhaitée
      <select name="duree-conservation" required>
        <option value="immediate">Jusqu’à la réponse, puis suppression immédiate</option>
        <option value="3-mois">3 mois maximum après le dernier contact</option>
        <option value="6-mois">6 mois maximum après le dernier contact</option>
        <option value="12-mois" selected>12 mois maximum après le dernier contact (par défaut)</option>
      </select>
    </label>
    <label class="checkbox-label consent-label">
      <input type="checkbox" name="confirmation-traitement" value="oui" required>
      J’ai pris connaissance des <a href="{site_url('/mentions-legales-et-confidentialite/', baseurl)}">informations sur le traitement de mes données</a> et transmets ces informations pour le traitement de ma demande.
    </label>
    <button class="submit-button" type="submit">Envoyer ma demande</button>
  </form>
</section>"""


def site_origin(value: str) -> str:
    value = value.strip().rstrip("/")
    if not value:
        return ""
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.path:
        raise ValueError(f"Invalid site origin: {value!r}")
    return value


def parse_boolean(value: str) -> bool:
    if value.lower() not in {"true", "false"}:
        raise argparse.ArgumentTypeError("expected true or false")
    return value.lower() == "true"


def write_privacy_addendum(body: str) -> str:
    old_hosting_notice = (
        "<p>Le site est hébergé par Automattic Inc. (WordPress.com), "
        "60 29th Street #343, San Francisco, CA 94110, États-Unis.</p>"
    )
    new_hosting_notice = (
        "<p>Cette copie du site est hébergée par Netlify. Le site WordPress "
        "d’origine est distinct et reste hébergé séparément par Automattic "
        "(WordPress.com).</p>"
    )
    body = body.replace(old_hosting_notice, new_hosting_notice)
    addendum = (
        '<aside class="static-notice" role="note"><strong>Formulaires de cette copie :</strong> '
        "les données envoyées sont enregistrées par Netlify Forms dans le compte Netlify "
        "du site afin que Forfait Mobile Box traite la demande. Aucune transmission à un "
        "opérateur n’est automatique. Les délais de conservation choisis doivent être "
        "respectés par suppression des soumissions dans Netlify.</aside>"
    )
    return addendum + body


def write_page(
    item: dict[str, str],
    output: Path,
    baseurl: str,
    source_host: str,
    routes_by_path: dict[str, str],
    routes_by_id: dict[str, str],
    origin: str,
    indexable: bool,
) -> None:
    body = sanitize_content(
        item.get("content", ""), source_host, baseurl, routes_by_path, routes_by_id
    )
    if item["slug"] == "mentions-legales-et-confidentialite":
        body = write_privacy_addendum(body)
    if item["slug"] in {"contact", "demander-une-comparaison"}:
        body += request_form(item["slug"], baseurl)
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
    route = route_for(item)
    output.write_text(
        layout(
            item["title"], description, body, baseurl, route,
            origin, indexable, "article" if item["type"] == "post" else "website",
        ),
        encoding="utf-8",
    )


def render_article_index(
    items: list[dict[str, str]], baseurl: str, origin: str, indexable: bool
) -> str:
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
        "/articles/",
        origin,
        indexable,
    )


def build_site(
    data: dict,
    output: Path,
    baseurl: str,
    origin: str = "",
    indexable: bool = False,
) -> int:
    baseurl = normalize_baseurl(baseurl)
    origin = site_origin(origin)
    if indexable and not origin:
        raise ValueError("An HTTPS site origin is required for an indexable build")
    if indexable and urlsplit(origin).scheme != "https":
        raise ValueError("An HTTPS site origin is required for an indexable build")
    items = data["items"]
    source_host = urlsplit(data["source_url"]).hostname or ""
    routes_by_path, routes_by_id = make_route_maps(items)

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    for item in items:
        route = route_for(item)
        target = output / ("index.html" if route == "/" else Path(route.strip("/")) / "index.html")
        write_page(
            item, target, baseurl, source_host, routes_by_path, routes_by_id,
            origin, indexable,
        )

    articles_index = output / "articles" / "index.html"
    articles_index.parent.mkdir(parents=True, exist_ok=True)
    articles_index.write_text(
        render_article_index(items, baseurl, origin, indexable), encoding="utf-8"
    )

    (output / "assets").mkdir(parents=True, exist_ok=True)
    for asset in ("logo.png", "favicon.png"):
        shutil.copy2(ASSETS_PATH / asset, output / "assets" / asset)
    (output / "assets" / "site.css").write_text(STYLESHEET, encoding="utf-8")
    if indexable:
        locations = [
            origin + site_url(route_for(item), baseurl) for item in items
        ]
        locations.append(origin + site_url("/articles/", baseurl))
        sitemap = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "".join(
                f"  <url><loc>{escape(location)}</loc></url>\n"
                for location in locations
            )
            + "</urlset>\n"
        )
        (output / "sitemap.xml").write_text(sitemap, encoding="utf-8")
        robots = f"User-agent: *\nAllow: /\nSitemap: {origin}/sitemap.xml\n"
    else:
        robots = "User-agent: *\nDisallow: /\n"
    (output / "robots.txt").write_text(robots, encoding="utf-8")
    (output / "_headers").write_text(
        "/*\n"
        "  X-Content-Type-Options: nosniff\n"
        "  Referrer-Policy: strict-origin-when-cross-origin\n"
        "  X-Frame-Options: DENY\n"
        "  Permissions-Policy: camera=(), microphone=(), geolocation=()\n"
        "  Content-Security-Policy: default-src 'self'; img-src 'self' https: data:; "
        "style-src 'self' 'unsafe-inline'; form-action 'self'; base-uri 'self'; "
        "object-src 'none'; frame-ancestors 'none'\n"
        "\n/assets/*\n"
        "  Cache-Control: public, max-age=86400\n",
        encoding="utf-8",
    )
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
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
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
.page-content iframe, .article iframe { max-width: 100%; }
.page-content :focus-visible, .article :focus-visible, .site-header a:focus-visible,
.site-footer a:focus-visible, .request-panel :focus-visible {
  outline: 3px solid #d86b1c; outline-offset: 3px;
}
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
.request-panel {
  margin: 2rem auto; padding: clamp(1.1rem, 3vw, 2rem);
  max-width: 800px; border: 1px solid var(--line); border-radius: 16px;
  background: var(--wash);
}
.request-panel h2 { margin-top: 0; color: var(--navy); line-height: 1.25; }
.request-panel form { display: grid; gap: 1rem; }
.request-panel label { display: grid; gap: .35rem; font-weight: 650; }
.request-panel input:not([type="checkbox"]), .request-panel select,
.request-panel textarea {
  width: 100%; min-height: 2.8rem; padding: .65rem .75rem;
  color: var(--ink); font: inherit; border: 1px solid #9aabba;
  border-radius: 8px; background: white;
}
.request-panel textarea { min-height: 8rem; resize: vertical; }
.request-panel input[type="checkbox"] { width: 1.1rem; height: 1.1rem; accent-color: var(--blue); }
.form-grid, .checkbox-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.checkbox-grid { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.request-panel .checkbox-label {
  display: flex; align-items: flex-start; gap: .6rem; font-weight: 450;
}
.request-panel fieldset { min-width: 0; margin: 0; padding: 1rem; border: 1px solid var(--line); border-radius: 10px; }
.request-panel legend { padding: 0 .35rem; color: var(--navy); font-weight: 700; }
.field-help, .request-panel small { color: #4a5b6d; font-size: .9rem; }
.consent-label { padding: .8rem; border-radius: 8px; background: white; }
.submit-button {
  justify-self: start; min-height: 2.9rem; padding: .65rem 1.2rem;
  border: 0; border-radius: 8px; color: white; background: var(--blue);
  font: inherit; font-weight: 750; cursor: pointer;
}
.submit-button:hover { background: var(--navy); }
.form-honeypot { display: none !important; }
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
@media (max-width: 560px) {
  .header-inner, .footer-inner, .site-main { width: min(1080px, calc(100% - 1.5rem)); }
  .form-grid { grid-template-columns: 1fr; gap: .8rem; }
  .request-panel { border-radius: 12px; }
  .submit-button { width: 100%; }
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
    parser.add_argument(
        "--site-origin",
        default=os.environ.get("DEPLOY_PRIME_URL", os.environ.get("URL", "")),
        help="Absolute URL origin for canonical, social, and sitemap metadata.",
    )
    parser.add_argument(
        "--indexable",
        type=parse_boolean,
        default=os.environ.get("SITE_INDEXABLE", "").lower() == "true",
        help="Generate indexable metadata and a sitemap instead of blocking crawlers.",
    )
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    count = build_site(data, args.output, args.baseurl, args.site_origin, args.indexable)
    print(f"Built {count} published pages and posts in {args.output}")


if __name__ == "__main__":
    main()
