# Contrat d'intégration des trois plateformes

## Principe

Le visiteur doit vivre une expérience Forfait Mobile Box cohérente. Les services externes (géocodage, données de couverture, mesures QoS, éligibilité et autres sources) sont des dépendances internes du serveur, pas des outils présentés au visiteur.

## Routage côté navigateur

- Les pages et composants du navigateur utilisent uniquement les routes de leur origine Forfait Mobile Box, par exemple `/api/diagnostic/network`.
- Aucun appel direct du navigateur vers une API de géocodage, l'ARCEP, un opérateur ou un fournisseur de données.
- Aucun identifiant, clé API ou secret dans le HTML, JavaScript livré, paramètres d'URL ou stockage local.
- Les appels externes sont réalisés côté Worker/API, avec timeout, contrôle d'erreur, limitation de débit et validation des réponses.
- Ne pas exposer dans les réponses publiques les noms internes de fournisseurs, URL techniques, jetons ou détails d'infrastructure.

## Ce que le visiteur voit

- Nom et identité Forfait Mobile Box.
- Résultat, technologie, zone de validité, date des données, nombre d'observations et limites.
- Sources et méthode expliquées dans les articles et rubriques officielles, pas sous forme d'outils tiers dans le parcours du testeur.
- Message neutre si le fournisseur est indisponible ou si les données sont insuffisantes.

## Séparation des données

- Données publiques de couverture et de qualité : jeu de référence distinct des données personnelles.
- Réponses temporaires du diagnostic : mémoire de session/navigateur, sans enregistrement par défaut.
- Demandes volontairement soumises : registre dédié, après validation des consentements et contrôles.
- Administration et exports : endpoints séparés, authentifiés par Cloudflare Access et MFA.
- Aucun PII dans les événements, métriques, journaux ou artefacts GitHub.

## Contrat API indicatif

Les routes publiques doivent renvoyer un schéma stable et neutre. Exemple de résultat :
```json
{
  "status": "available",
  "checked_at": "2026-12-14T00:00:00Z",
  "granularity": "grid_500m",
  "results": [],
  "limitations": [
    "La couverture théorique ne garantit pas la réception à l'intérieur du logement."
  ]
}
```

Pour une absence de données, utiliser `status: "insufficient_data"` et une explication lisible. Ne jamais transformer une absence de données en résultat positif ou négatif inventé.

Les réponses ne doivent pas exposer de coordonnées précises ni répercuter l'adresse saisie. Les coordonnées restent côté serveur et ne sont pas persistées dans le parcours de diagnostic.

## Adaptation plateforme

### WordPress.com
- Publier le contenu éditorial et les blocs compatibles avec le plan réellement disponible.
- Ne pas supposer la disponibilité de PHP, plugins personnalisés, scripts ou iframes.
- Tant que l'intégration interactive n'est pas compatible avec le plan, garder la page de diagnostic en brouillon ou informative et signaler honnêtement la limite.
- Ne pas remplacer l'expérience demandée par une redirection sans accord.

### Netlify
- Générer les pages statiques depuis GitHub.
- Les routes `/api/*` peuvent être relayées au Worker Cloudflare par la configuration d'hébergement.
- Vérifier CORS/origin, en-têtes, chemins et fonctionnement sur le domaine de production avant publication.
- Ne pas stocker les prospects dans les fonctions ou fichiers statiques Netlify.

### Cloudflare
- Servir les pages statiques et les routes API depuis le Worker selon la configuration validée.
- D1 stocke les données de référence publiques séparément des registres prospects.
- Les migrations sont versionnées, examinées et exécutées séparément du build.
- Les endpoints administrateur sont protégés par Access ; aucun endpoint admin ne doit être public.
- Les imports de données sont des tâches opératoires séparées, jamais un effet secondaire d'un déploiement.

## Tests d'intégration requis

- Le navigateur n'appelle aucun domaine tiers dans le parcours diagnostic.
- Les API externes ne sont appelées qu'après les consentements requis.
- Les erreurs fournisseur donnent un état neutre et ne divulguent aucun détail technique au visiteur.
- Le schéma de réponse est cohérent entre WordPress-compatible embed, Netlify et Worker.
- Les appels refusés, erreurs, timeouts et données manquantes sont testés.
- Les pages ne révèlent ni adresse complète, ni coordonnées, ni PII.
- Les tests de sécurité et d'accessibilité passent avant chaque publication.
