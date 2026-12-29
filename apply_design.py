"""Overlay the approved design (design.zip) on the generated site, keeping our secure forms."""
import re
import sys
import zipfile
from pathlib import Path

OLD = "https://forfait-mobile-box.netlify.app"
OWN_MAIN = ("contact/index.html", "mentions-legales-et-confidentialite/index.html", "merci/index.html")
MAIN = re.compile(r"<main\b.*?</main>", re.S)
FORM = re.compile(r'<form class="lead-form".*?</form>', re.S)
ROBOTS = re.compile(r'<meta name="robots"[^>]*>')


def apply(dist: Path, site_url: str, archive: Path) -> None:
    with zipfile.ZipFile(archive) as z:
        for name in z.namelist():
            if name.endswith("/") or name in ("netlify.toml", "robots.txt") or ".." in name:
                continue
            target = dist / name
            data = z.read(name)
            if name.endswith(".html"):
                page = ROBOTS.sub("", data.decode("utf-8")).replace(OLD, site_url)
                own = target.read_text("utf-8") if target.exists() else ""
                meta = ROBOTS.search(own)
                if meta:
                    page = page.replace("</head>", meta.group(0) + "</head>", 1)
                if name in OWN_MAIN and MAIN.search(own):
                    page = MAIN.sub(lambda _: MAIN.search(own).group(0), page, count=1)
                elif FORM.search(page) and FORM.search(own):
                    page = FORM.sub(lambda _: FORM.search(own).group(0), page, count=1)
                data = page.replace(" data-preview-form", "").encode("utf-8")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)


if __name__ == "__main__":
    apply(Path(sys.argv[1]), sys.argv[2].rstrip("/"), Path(__file__).with_name("design.zip"))
