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
- Le snapshot GitHub des pages Contact et Demander une comparaison a été ajusté : retrait du choix de durée de conservation, distinction du traitement de la demande et des canaux de contact, adresse complète dans le parcours de comparaison, opérateurs présentés comme préférences et non comme autorisation de transmission.
- Ces changements restent dans la branche GitHub : les pages WordPress publiées n'ont pas encore été modifiées. Les formulaires Jetpack actuellement en ligne ne sont donc pas encore synchronisés avec ces nouvelles règles.
- Les soumissions natives Jetpack ne sont pas encore intégrées au registre D1 chiffré ; ne pas présenter les exports Cloudflare comme couvrant déjà les soumissions WordPress.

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


## Collecte et registres privés — mise à jour du 14 décembre 2026

Le propriétaire du projet autorise la collecte des informations effectivement envoyées par les visiteurs dans les formulaires, avec information et choix de traitement affichés au moment de l'envoi. Cela n'autorise pas l'enregistrement des frappes, brouillons non envoyés ni données sans rapport avec la demande.

La branche implémente maintenant :
- deux tables D1 distinctes : `submissions` pour toutes les demandes envoyées et `prospects` uniquement pour les dossiers avec au moins une autorisation explicite de contact ou de prospection ;
- chiffrement applicatif AES-256-GCM des champs personnels avant écriture en D1 ;
- consentements facultatifs séparés pour réponse e-mail, appel, autre canal, prospection et transfert partenaire ;
- vérification du jeton Cloudflare Access, de l'audience et de l'adresse administrateur pour les routes privées ;
- une page `/admin` et deux exports CSV séparés, compatibles avec Excel ;
- un journal d'export sans coordonnées personnelles et une limitation anti-abus utilisant HMAC.

**La collecte en production reste volontairement verrouillée** (`LEAD_COLLECTION_ENABLED=false`) tant que les secrets de chiffrement et d'indexation ne sont pas configurés dans Cloudflare, que l'application Access/MFA n'est pas créée et testée, et que la migration D1 0002 n'a pas été exécutée après sauvegarde. L'API d'administration reste également fermée (`ADMIN_API_ENABLED=false`). Ce verrou n'annule pas l'autorisation fonctionnelle du propriétaire : il empêche seulement d'accepter des données avant que les protections nécessaires soient actives.

La migration 0002 ajoute des tables ; elle ne supprime ni ne modifie les anciennes tables `leads` et `messages`. Les anciens enregistrements en clair ne sont pas automatiquement déplacés ou effacés ; leur traitement nécessite une procédure de migration chiffrée et vérifiée avant ouverture.


## Consolidation du projet GitHub — 14 décembre 2026

Les documents de référence suivants sont maintenant ajoutés au dépôt :
- `docs/project/master-plan.md` : périmètre produit, architecture, phases et état réel ;
- `docs/platforms/integration-contract.md` : appels externes en arrière-plan, routes API et contrat visiteur ;
- `docs/quality/release-checklist.md` : contrôles qualité, sécurité, SEO, données et publication.

Le README pointe vers ces documents. Ils sont ajoutés à la branche de préparation de la PR #8 et ne sont pas encore intégrés à `main`. La PR #8 reste en brouillon et n'a pas été fusionnée. Les changements de documentation ne valent ni validation de production ni autorisation de déploiement.
