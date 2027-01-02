"""Retire SFR/RED du site généré. Usage : python retire_sfr.py dist"""
import re, shutil, sys
from pathlib import Path

dist = Path(sys.argv[1])
pages = ["sfr", "red-by-sfr", "comparatifs-operateurs/sfr", "comparatifs-operateurs/red-by-sfr",
         "articles/red-by-sfr-ou-sosh-quelle-offre-choisir", "articles/orange-ou-sfr-quel-operateur-choisir"]
gone = r"(?:/(?:red-by-)?sfr/|(?:red-by-sfr-ou-sosh-quelle-offre|orange-ou-sfr-quel-operateur)-choisir/)"
for p in pages:
    shutil.rmtree(dist / p, ignore_errors=True)
for f in dist.rglob("*.html"):
    s = f.read_text("utf-8")
    s = re.sub(r'<li\b[^>]*>(?:(?!</li>).)*?href="[^"]*%s"(?:(?!</li>).)*?</li>' % gone, "", s, flags=re.S)
    s = re.sub(r'<a\b[^>]*href="[^"]*%s"[^>]*>(.*?)</a>' % gone, r"\1", s, flags=re.S)
    s = re.sub(r"Introduction\s*:\s*la vraie question[^<\"|]*", "La vraie question avant de choisir son offre ", s)
    if f.parent.name == "orange-sfr-free-bouygues-quel-operateur-choisir":
        s = re.sub(r"<h2[^>]*>SFR :.*?(?=<h2)", "", s, flags=re.S)
        s = re.sub(r"<table.*?</table>", lambda m: re.sub(
            r"(<tr>(?:<t[hd][^>]*>(?:(?!</t[hd]>).)*</t[hd]>){2})<t[hd][^>]*>(?:(?!</t[hd]>).)*</t[hd]>",
            r"\1", m[0], flags=re.S), s, flags=re.S)
        s = s.replace("Orange, SFR, Free", "Orange, Free").replace("Les offres SFR et RED by SFR seront ajoutées", "Les nouvelles offres seront ajoutées")
    f.write_text(s.replace("&amp;#8217;", "’"), "utf-8")
sitemap = dist / "sitemap.xml"
if sitemap.exists():
    sitemap.write_text(re.sub(r"\s*<url>(?:(?!</url>).)*?%s</loc>(?:(?!</url>).)*?</url>" % gone, "", sitemap.read_text("utf-8"), flags=re.S), "utf-8")
(dist / "_redirects").write_text("".join(f"/{p}/ /forfaits-mobiles/ 301\n" for p in pages), "utf-8")
