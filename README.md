# Forfait Mobile Box

Static French-language migration of the published pages and posts from the
WordPress.com export. The build uses only Python's standard library and includes
the public logo assets; unpublished records and WordPress author metadata are
not part of the migrated content.

## Build locally

```sh
python build_site.py --output site --baseurl /forfaitsmobileboxfr
```

The generated site is written to `site/`. For a custom domain hosted at the
domain root, use `--baseurl ""`.

## Publish with GitHub Pages

In the repository, open **Settings → Pages** and set **Build and deployment**
to **GitHub Actions**. The workflow builds the static site and deploys it when
changes are pushed to `main`; it can also be started manually from the Actions
tab. Project-site links automatically use the repository name as their URL
prefix.

The contact and comparison pages are informational in this static version:
WordPress forms are not included, and the site does not collect or transmit
personal information.

## Publish with Cloudflare Workers

The Wrangler configuration runs the same Python generator and publishes `dist/`
at the Worker root:

```sh
npx wrangler deploy
```
