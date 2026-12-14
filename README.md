# Forfait Mobile Box

Projet français de comparaison et de conseil télécom. Le dépôt GitHub `rahh11-sys/forfaitsmobileboxfr` est le référentiel technique central : code commun, configuration globale, contenu versionné, migrations, tests et procédures de publication.

## Documentation de référence

- [Plan directeur du projet](docs/project/master-plan.md) — périmètre, architecture, phases et état réel.
- [Contrat d’intégration multi-plateforme](docs/platforms/integration-contract.md) — règles API, appels externes en arrière-plan et expérience visiteur.
- [Liste de contrôle qualité et publication](docs/quality/release-checklist.md) — critères de validation avant chaque mise en production.

## Architecture multi-plateforme

La configuration partagée est définie dans [`config/project.json`](config/project.json).

- **WordPress.com** — première plateforme publique et fondation éditoriale : https://forfaitsmobileboxfr.wordpress.com
- **Netlify** — copie indépendante construite depuis ce dépôt : https://forfaitsmobileboxfr.netlify.app
- **Cloudflare Workers** — copie indépendante et hébergement des fonctions dynamiques/API : https://forfaitsmobileboxfr.forfaitsmobileboxfr.workers.dev

Les trois versions restent indépendantes. WordPress.com n'est pas migré, remplacé ou supprimé. L'ordre de publication prévu est WordPress d'abord, puis Netlify et Cloudflare depuis le même commit validé.

## Source et publication du contenu

Le contenu exporté est versionné dans `content/site-content.json`. Les changements communs doivent être préparés dans GitHub, vérifiés dans une Pull Request, puis publiés sur WordPress.com en premier au moyen d'un mécanisme de contenu compatible avec WordPress.com Simple. Les copies Netlify et Cloudflare sont ensuite construites avec leurs propres URL canoniques.

WordPress.com est actuellement sur la plateforme **Simple**. Ne pas supposer la disponibilité de plugins personnalisés, de PHP ou de code serveur personnalisé. Le diagnostic dynamique et l'administration privée sont hébergés par Cloudflare et reliés depuis WordPress via une intégration compatible.

## Construire localement

```sh
python build_site.py --output dist --baseurl "" --site-url "https://votre-site-public.example"
```

Le paramètre `--site-url` (ou la variable d'environnement `SITE_URL`) sert à générer les URL canoniques et le sitemap. Chaque plateforme doit conserver son URL canonique propre.

## SEO généré

Chaque page reçoit une URL canonique, des métadonnées Open Graph et une directive robots. Le build génère également `sitemap.xml` et `robots.txt` à la racine.

## API et base de données

Le Worker Cloudflare existant expose actuellement `GET /api/health` et `POST /api/leads`, avec stockage D1 et proxy Netlify `/api/*`. Cette première version n'est pas encore le moteur de diagnostic final et ne constitue pas encore un espace administrateur sécurisé.

La base D1 existante `forfaitsmobileboxfr-contact` et la table historique `messages` doivent être préservées. Toute évolution de schéma doit être additive, testée et non destructive.

## Exigences de sécurité à implémenter avant collecte réelle

- Adresse du diagnostic traitée temporairement et non enregistrée par défaut.
- Adresse postale complète du prospect collectée uniquement après consentement explicite.
- Consentements distincts pour traiter la demande, envoyer de la prospection régulière et transmettre éventuellement à un partenaire.
- Données personnelles chiffrées au niveau applicatif avant stockage D1.
- Administration réservée à l'unique identité autorisée via Cloudflare Access et MFA.
- Toutes les API d'administration protégées côté serveur ; aucune lecture de prospects depuis une route publique.
- Secrets uniquement dans les gestionnaires de secrets des plateformes, jamais dans GitHub.
- Durée de conservation publiée et purge automatique uniquement après validation de cette durée.

Les exigences détaillées figurent dans [`docs/security/leads-and-admin.md`](docs/security/leads-and-admin.md).

## Workflow de livraison

Toute modification partagée passe par une branche et une Pull Request. Les tests doivent réussir avant fusion. La publication WordPress est vérifiée en premier, puis les copies Netlify et Cloudflare. Un déploiement de production ou une migration D1 ne doit pas être déclenché sans validation explicite de la version et des contrôles de sécurité.

Voir [l'architecture source de vérité](docs/architecture/source-of-truth.md) et [le processus de publication](docs/operations/release-flow.md).
