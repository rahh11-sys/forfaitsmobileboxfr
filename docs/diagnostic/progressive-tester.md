# Testeur télécom progressif — première implémentation

## État

Une première interface progressive est ajoutée dans `src/diagnostic.js` et servie par le Worker sur `/diagnostic/`. Le Worker importe ce module depuis `src/worker.js`.

Cette étape est une **prévisualisation fonctionnelle de recueil progressif et de recommandation d'orientation**, pas encore un moteur réel d'éligibilité.

## Parcours utilisateur

1. Choix des services : mobile, fibre, box 4G/5G (choix multiples).
2. Usages : essentiels, streaming, télétravail/jeux/visio, foyer multi-équipements.
3. Budget et priorité : prix, qualité, équilibre ou flexibilité.
4. Zone : code postal, commune et adresse complète facultative.
5. Suggestions explicables, construites uniquement à partir des réponses données.

Les questions suivantes s'affichent étape par étape. Les réponses restent dans le formulaire en mémoire du navigateur et ne sont pas envoyées à l'API ni stockées. Exception facultative et séparée : si le visiteur saisit une adresse complète, coche la case dédiée puis clique sur Continuer, le navigateur déclenche un seul appel serveur vers IGN Géoplateforme/BAN. Sans cette case cochée, aucune adresse complète n'est transmise. L'adresse n'est pas enregistrée dans D1/KV ni dans les journaux de l'application. Aucun suivi des frappes ou brouillon n'est effectué.

## Limites explicitement affichées

- Aucune recherche de couverture mobile à l'adresse n'est encore branchée.
- Le test fixe utilise le géocodage IGN/Géoplateforme/BAN uniquement après consentement explicite, puis interroge l'API publique par code INSEE de commune.
- Les résultats ARCEP « Ma connexion internet » sont agrégés par Comparateur Internet à l'échelle communale. Ils indiquent une couverture théorique et ne confirment pas l'éligibilité commerciale d'un logement ou d'un opérateur.
- La réponse publique est mise en cache côté Cloudflare pendant 24 heures pour limiter les appels à la source. Une preuve signée du résultat expire après 30 minutes et n'est conservée qu'avec une demande de contact enregistrée.
- Aucune offre commerciale, disponibilité, débit ou classement d'opérateur n'est simulé.
- Le testeur rappelle de confirmer l'éligibilité exacte auprès de l'opérateur.

## Prochaines étapes techniques obligatoires

1. Vérifier périodiquement le millésime, la licence et le schéma de l'API publique ; la résolution DNS n'a pas permis de valider les réponses en direct pendant l'intégration.
2. Surveiller les erreurs 429 et le cache Cloudflare ; la source annonce une limite de cinq requêtes par dix secondes et par IP.
3. Conserver la séparation entre couverture théorique, mesures terrain et éligibilité commerciale, avec source, date, granularité et limites explicites.
4. Tester les cas d'adresse ambiguë, de code INSEE absent, de source indisponible et de résultat expiré avant toute mise en production.
5. Le code reste dans la branche de travail : la publication du site et le déploiement du Worker nécessitent une validation explicite.

## WordPress.com

Le site d'origine est sur WordPress.com Free/Simple. Le bloc HTML personnalisé supprime les iframes ; l'intégration directe d'une application Cloudflare dans la page n'est donc pas techniquement validée. Ne pas publier de lien vers le testeur avant déploiement et validation. Ne pas acheter de formule, modifier le domaine ou remplacer le site pour contourner cette limite.

## Mise en production

Le code est uniquement dans la branche de travail GitHub. Il n'est ni fusionné ni déployé. Le déploiement du Worker et l'activation de la collecte prospects restent soumis aux étapes de sécurité déjà documentées et à une validation de publication explicite.


## Règle d'interface : services externes invisibles

Les fournisseurs techniques travaillent exclusivement en arrière-plan, via le Worker. Le testeur ne les affiche pas comme des outils ou des services à utiliser. Le client voit une analyse claire, des résultats compréhensibles et les limites nécessaires. Les références détaillées aux producteurs, jeux de données, méthodes et licences apparaissent uniquement dans les articles et les rubriques éditoriales officielles « Sources » et « Méthodologie ».
