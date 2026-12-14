# État de livraison multi-plateforme — Forfait Mobile Box

Dernière vérification : 14 décembre 2026.

## Règles communes
- GitHub `rahh11-sys/forfaitsmobileboxfr` est le référentiel des sources, de la configuration, des contenus, des migrations et des tests.
- WordPress.com, Netlify et Cloudflare restent trois versions indépendantes ; aucune migration, suppression ou remplacement.
- Ordre éditorial cible : WordPress d'abord, puis Netlify et Cloudflare à partir d'une version validée.
- Aucun déploiement de production, publication publique, changement de domaine, achat ou migration D1 sans autorisation explicite.
- Le diagnostic doit rester dans la page visitée. Ne pas substituer un lien vers l'ARCEP ou un opérateur à l'expérience intégrée demandée.

## WordPress.com
- Site : https://forfaitsmobileboxfr.wordpress.com
- Plan observé : Gratuit.
- Page de diagnostic : ID 774, slug `diagnostic-reseau-mobile-internet`, statut brouillon.
- Le support WordPress.com confirme que les balises `iframe`, `script`, `form`, `input` et autres balises interactives restreintes nécessitent un plan payant avec fonctions d'hébergement activées. Le bloc Contenu embarqué ne fonctionne qu'avec les fournisseurs pris en charge.
- Conséquence : intégration d'une application Cloudflare personnalisée non réalisable sur le plan actuel. Aucun achat ou changement de formule n'est autorisé par défaut. Ne pas publier une redirection comme substitut au diagnostic dans la page.
- La page brouillon explique honnêtement cette limite et reste non publiée.

## Netlify
- Site : https://forfaitsmobileboxfr.netlify.app
- Configuration source : `netlify.toml`; génération statique via `build_site.py`; proxy `/api/*` vers le Worker.
- Statut : configuration présente dans GitHub ; état du branchement Git et dernier déploiement de production non vérifiés depuis les accès disponibles.
- Cible : route de diagnostic de même origine, rendue par le site, connectée à l'API Cloudflare ; tests et validation avant publication.

## Cloudflare
- Worker : https://forfaitsmobileboxfr.forfaitsmobileboxfr.workers.dev
- Configuration source : `wrangler.toml`; D1 existante `forfaitsmobileboxfr-contact` à préserver.
- Code vérifié : `GET /api/health` et `POST /api/leads) seulement. Aucun moteur de diagnostic d'adresse, tableau de bord privé Access/MFA ou chiffrement applicatif n'est actuellement démontré comme implémenté.
- Le branchement Workers Builds sur GitHub n'est pas vérifié. Les paramètres CI Git sont gérés dans Cloudflare, séparément du fichier Wrangler ; la connexion doit être contrôlée dans Cloudflare avant d'activer les builds.
- Cible : même origine pour l'application, API et accès administrateur protégé. Aucune collecte réelle avant implémentation et revue des protections.

## Validation automatisée
- Le commit de tête de la PR #7 a un workflow GitHub Actions « Validate static site and Worker » terminé avec succès (run 38).
- Cela valide les tests et le build présents, pas la disponibilité des intégrations de données, l'intégration WordPress, les déploiements de production ni les contrôles de sécurité encore non implémentés.

## Blocages avant lancement
1. Choisir une solution WordPress qui autorise une application interactive dans la page, sans achat automatique : rester sur le plan actuel implique de ne pas promettre le diagnostic intégré.
2. Implémenter et tester les connecteurs de données publiques et la restitution avec granularité/confiance.
3. Implémenter chiffrement des prospects, contrôle Access/MFA, endpoints admin, journaux sans PII et stratégie de conservation validée.
4. Vérifier les connexions Git et les previews Netlify/Cloudflare.
5. Publier WordPress puis déployer les deux copies uniquement après approbation explicite de la version finale.


## Correction de conservation — 14 décembre 2026

- Le cron de purge des prospects a été retiré de `wrangler.toml`.
- Le gestionnaire `scheduled()` qui supprimait les prospects après 365 jours a été retiré du Worker.
- La mention publique « 12 mois puis suppression automatique » a été remplacée par une information indiquant que la durée est encore à valider.
- Aucune durée de conservation n'est réputée approuvée. La purge des prospects reste désactivée jusqu'à validation explicite de la politique et de son texte public.
- Cette correction est proposée dans GitHub uniquement ; elle ne modifie pas le Worker déjà déployé ni les données D1 en production.


## Suspension préventive de la collecte — 14 décembre 2026

Le Worker de cette branche refuse désormais toute soumission `POST /api/leads` tant que `LEAD_COLLECTION_ENABLED` n'est pas explicitement égal à `true`. La configuration versionnée fixe cette variable à `false`. Cette protection est un verrou de sécurité pour les prochains déploiements ; elle n'est pas encore active sur le Worker déjà déployé tant que cette branche n'a pas été publiée.
