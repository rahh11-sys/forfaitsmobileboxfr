"""Overlay the approved design on the generated site without exposing preview forms."""
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath

OLD = "https://forfait-mobile-box.netlify.app"
OWN_MAIN = (
    "contact/index.html",
    "mentions-legales-et-confidentialite/index.html",
    "merci/index.html",
)
MAIN = re.compile(r"<main\b.*?</main>", re.S)
FORM = re.compile(
    r'<form\b(?=[^>]*\bclass=["\'][^"\']*\blead-form\b[^"\']*["\'])[^>]*>.*?</form>',
    re.S,
)
ROBOTS = re.compile(r'<meta\s+name=["\']robots["\'][^>]*>', re.I)


def safe_target(root: Path, name: str) -> Path:
    # ZIP names are POSIX paths. Reject absolute paths, traversal and Windows separators.
    member = PurePosixPath(name)
    if member.is_absolute() or ".." in member.parts or "\\" in name:
        raise ValueError(f"Unsafe path in design archive: {name!r}")
    target = root.joinpath(*member.parts)
    if root.resolve() not in target.resolve().parents and target.resolve() != root.resolve():
        raise ValueError(f"Archive path escapes output directory: {name!r}")
    return target


def apply(dist: Path, site_url: str, archive: Path) -> None:
    dist = dist.resolve()
    if not dist.is_dir():
        raise FileNotFoundError(f"Generated site directory does not exist: {dist}")
    site_url = site_url.rstrip("/")

    with zipfile.ZipFile(archive) as z:
        for info in z.infolist():
            name = info.filename.replace("\\", "/")  # ZIPs built on Windows
            if name.endswith("/") or info.is_dir() or name in ("netlify.toml", "robots.txt"):
                continue

            target = safe_target(dist, name)
            data = z.read(info)

            if name.endswith(".html"):
                page = ROBOTS.sub("", data.decode("utf-8")).replace(OLD, site_url)
                own = target.read_text("utf-8") if target.is_file() else ""
                own_meta = ROBOTS.search(own)
                if own_meta:
                    page = page.replace("</head>", own_meta.group(0) + "</head>", 1)

                if name in OWN_MAIN:
                    own_main = MAIN.search(own)
                    if own_main:
                        page_main = MAIN.search(page)
                        if page_main:
                            page = page[:page_main.start()] + own_main.group(0) + page[page_main.end():]
                    elif "data-preview-form" in page:
                        raise RuntimeError(
                            f"{name}: preview form found but no generated secure page exists to preserve."
                        )
                else:
                    design_form = FORM.search(page)
                    if design_form and "data-preview-form" in design_form.group(0):
                        own_form = FORM.search(own)
                        if not own_form or "data-preview-form" in own_form.group(0):
                            raise RuntimeError(
                                f"{name}: refusing to publish a preview form without a generated secure form."
                            )
                        page = page[:design_form.start()] + own_form.group(0) + page[design_form.end():]
                        page = re.sub(r'<p class=["\']preview-note["\'][^>]*>.*?</p>', "", page, flags=re.S)

                if "data-preview-form" in page:
                    raise RuntimeError(f"{name}: preview form marker remains after overlay.")
                data = page.encode("utf-8")

            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)


COOKIES = ('<section id="cookies"><h2>7. Cookies et mesure d’audience</h2><p>Avec votre accord uniquement, nous utilisons Google Analytics 4 (Google) '
           'pour compter les visites et quelques actions : demande envoyée, clic vers la comparaison ou le test d’éligibilité. '
           'Le contenu des formulaires n’est pas transmis. Les cookies durent au maximum 13 mois et votre choix est conservé 6 mois. '
           'Google peut traiter ces données hors de l’Union européenne. Vous pouvez changer d’avis avec le lien « Gérer les cookies » en bas de page.</p></section>')


def apply_home(dist: Path) -> None:
    here = Path(__file__).parent
    links = [("/", "Accueil"), ("/forfaits-mobiles/", "Forfaits mobiles"), ("/box-fibre/", "Box fibre"),
             ("/guides-et-conseils/", "Guides"), ("/articles/", "Articles"), ("/a-propos/", "À propos")]
    for file in dist.rglob("index.html"):
        page = file.read_text("utf-8")
        here_url = "/" + file.parent.relative_to(dist).as_posix().strip(".") + "/"
        nav = "".join(f'<a class="{"on" if u == here_url.replace("//", "/") else ""}" href="{u}">{t}</a>' for u, t in links)
        header = ('<header class="mh"><div><a class="l" href="/"><img src="/assets/logo-m.webp" alt=""><span><b>FMB-FR</b>'
                  f'<small>Forfait Mobile Box</small></span></a><nav>{nav}</nav><a class="k" href="/contact/">✉ Contact</a>'
                  f'<details><summary aria-label="Menu">☰</summary>{nav}<a href="/contact/">Contact</a></details></div></header>')
        page = re.sub(r"<header\b.*?</header>", lambda _: header, page, count=1, flags=re.S)
        page = re.sub(
            r'<script\s+src=["\']/assets/site\.js["\'][^>]*></script>',
            "",
            page,
            count=1,
        )
        if file == dist / "index.html":
            home = (here / "home-modern.html").read_text("utf-8")
            page = MAIN.sub(lambda _: home, page, count=1)
        if file.parent.name == "mentions-legales-et-confidentialite":
            page, n = re.subn(r"<h[23][^>]*>\s*(?:<strong>)?\s*7\. Cookies.*?(?=<h[23][^>]*>\s*(?:<strong>)?\s*8\.)", lambda _: COOKIES, page, count=1, flags=re.S)
            if not n:
                raise ValueError("Privacy section 7 not found")
        page = page.replace("</body>", '<script src="/assets/consent.js" defer></script><script src="/assets/eligibility.js" defer></script></body>', 1)
        file.write_text(page.replace("</head>", '<link rel="stylesheet" href="/assets/home-m.css"></head>', 1), "utf-8")
    for source in [here / "home-m.css", here / "consent.js", here / "eligibility.js",
                   *here.glob("*.webp"), *here.glob("design-*.png")]:
        (dist / "assets" / source.name).write_bytes(source.read_bytes())


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python apply_design.py <generated-site-dir> <public-site-url>")
    here = Path(__file__).resolve().parent
    archive = here / "design.zip"
    if not archive.is_file():
        archive = here.parent / "design.zip"
    if not archive.is_file():
        raise SystemExit("Design archive introuvable (design.zip)")
    apply(Path(sys.argv[1]), sys.argv[2], archive)
    apply_home(Path(sys.argv[1]))
