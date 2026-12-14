# Forfait Mobile Box

Version statique distincte du site WordPress.com d'origine. Le générateur Python utilise uniquement la bibliothèque standard et publie les pages et articles exportés, les ressources graphiques et les fichiers SEO.

## Construire localement

```sh
python build_site.py --output dist --baseurl "" --site-url "https://votre-site-public.example"
```

Le paramètre `--site-url` (ou la variable d'environnement `SITE_URL`) est obligatoire : il sert à générer les URL canoniques et le sitemap. Ne réutilisez pas la même URL canonique pour les deux hébergements.

## SEO généré

Chaque page reçoit une URL canonique, des métadonnées Open Graph et une directive robots. Le build génère également `sitemap.xml` et `robots.txt` à la racine. Les URL de sitemap utilisent le domaine public propre à chaque déploiement.

- Netlify : `https://forfaitsmobileboxfr.netlify.app`
- Cloudflare Workers : `https://forfaitsmobileboxfr.forfaitsmobileboxfr.workers.dev`

## Formulaires et traitement interne

Les formulaires statiques envoient les demandes à `POST /api/leads`. Le Worker valide l'origine, les champs, la taille de la requête, l'adresse e-mail et le consentement avant d'enregistrer la demande dans D1. Le téléphone est facultatif. Une même adresse e-mail est limitée à cinq demandes par heure. Les demandes restent traitées en interne : aucun opérateur ni partenaire commercial n'est destinataire du formulaire. Le honeypot filtre une partie des soumissions automatisées.

Les données sont conservées au maximum 12 mois à compter de leur envoi, puis supprimées par la tâche planifiée du Worker. Le formulaire ne promet pas de notification par e-mail : les demandes sont enregistrées dans D1. Une notification e-mail nécessiterait un fournisseur et des identifiants configurés séparément ; aucun achat ou service payant n'est requis pour le fonctionnement actuel.

### Préparer la base D1 existante

Le projet possède déjà la base `forfaitsmobileboxfr-contact` (identifiant configuré dans `wrangler.toml`) et sa table historique `messages`. La migration ajoute les tables `leads` et `submission_limits` sans supprimer ni modifier `messages`.

1. Vérifier dans Cloudflare que la base `forfaitsmobileboxfr-contact` existe toujours.
2. Appliquer la migration : `npx wrangler d1 migrations apply forfaitsmobileboxfr-contact --remote`.
3. Déployer le Worker : `npx wrangler deploy`.
4. Vérifier `https://forfaitsmobileboxfr.forfaitsmobileboxfr.workers.dev/api/health` : le résultat attendu est `{"ok":true,"database":"connected"}`.
5. Netlify relaie `/api/*` vers ce Worker au moyen de la règle proxy de `netlify.toml`.

Ne pas déployer si la base n'est pas accessible ou si la migration échoue. La migration ne supprime pas la table historique `messages`.

## Sécurité et confidentialité

Le Worker accepte uniquement les origines publiques déclarées dans `ALLOWED_ORIGINS`, limite la taille des demandes, vérifie le consentement et n'enregistre pas l'adresse IP. Des en-têtes de sécurité sont ajoutés aux réponses statiques. Les demandes ne sont pas transmises à des partenaires.

## WordPress.com

Le site WordPress.com reste indépendant, en ligne et non modifié par ce dépôt. Ce dépôt n'est ni une migration ni un remplacement de WordPress.
