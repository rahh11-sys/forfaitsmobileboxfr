# Forfait Mobile Box

French-language static copy of the 156 published pages and posts in the
WordPress.com export. Published WordPress paths (including dated article URLs)
are preserved. The build uses only Python's standard library.

## Build locally

```sh
python build_site.py --output dist --baseurl "" --site-origin https://example.netlify.app
```

The generated site is written to `dist/`. Preview builds are `noindex` by
default. Netlify Deploy Previews use their unique `DEPLOY_PRIME_URL` and stay
`noindex`; the Netlify production context uses the stable HTTPS `URL`, enables
indexing, and generates canonical links and a sitemap.

## Netlify preview

The preview site is `forfaitsmobileboxfr-preview` at
https://forfaitsmobileboxfr-preview.netlify.app. It is intentionally configured
not to be indexed. Connect this repository and the preview branch in the
Netlify project’s Git settings; `netlify.toml` sets the build command and
publish directory.

Netlify form detection is enabled for this project. A deploy is still required
for Netlify to register the forms. Contact and comparison requests are stored
in the Netlify Forms dashboard for Forfait Mobile Box; they are not
automatically sent to operators. Configure an appropriate submission
notification and regularly delete submissions according to the visitor’s
chosen retention period before opening the site to the public. Do not use real
personal information when testing the preview. The WordPress newsletter
subscriber list and mailing service were not included in the export; newsletter
signup remains unavailable until a mailing provider and its opt-in list are
configured.

The legal notice identifies this as a separate copy hosted by Netlify; the
original WordPress site remains separately hosted. This repository does not
change the WordPress production site or its DNS.

## Other deployment options

The existing GitHub Pages workflow and Wrangler configuration can also build
the same static output. For a site hosted at a path prefix instead of a domain
root, set `--baseurl` to that prefix, for example `/forfaitsmobileboxfr`.

```sh
npx wrangler deploy
```
