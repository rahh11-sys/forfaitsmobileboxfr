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
- Le géocodage IGN/BAN est maintenant relié à l'interface, uniquement après consentement explicite ; il ne vérifie pas l'éligibilité fibre.
- Aucune offre commerciale, disponibilité, débit ou classement d'opérateur n'est simulé.
- Le testeur affiche donc « vérification non effectuée » et rappelle de confirmer l'éligibilité auprès de l'opérateur.

## Prochaines étapes techniques obligatoires

1. Inventorier et versionner les jeux officiels ARCEP/data.gouv et les API d'éligibilité fibre réutilisables, avec licences et dates.
2. Définir un adaptateur serveur par source et une normalisation des réponses, avec délais, quotas, cache public non personnel et gestion des erreurs.
3. Le géocodage IGN/BAN est branché côté serveur après consentement explicite, avec appel unique et contrôle d'origine ; surveiller les quotas et vérifier les conditions du fournisseur avant toute évolution.
4. Ajouter les routes API de diagnostic, validation de schéma, limitation de débit et tests de non-rétention.
5. Séparer les faits (couverture théorique, mesures terrain, éligibilité commerciale) des suggestions de préférence. Afficher source, date, granularité, méthode et niveau de confiance.
6. Ne recueillir les coordonnées qu'à la fin, dans un formulaire de demande distinct, après information et consentements explicites. Les permissions par e-mail, téléphone, autre canal, prospection et éventuelle transmission partenaire restent indépendantes.
7. Tester sur des adresses fictives et des cas sans données avant tout déploiement.

## WordPress.com

Le site d'origine est sur WordPress.com Free/Simple. Le bloc HTML personnalisé supprime les iframes ; l'intégration directe d'une application Cloudflare dans la page n'est donc pas techniquement validée. Ne pas publier de lien vers le testeur avant déploiement et validation. Ne pas acheter de formule, modifier le domaine ou remplacer le site pour contourner cette limite.

## Mise en production

Le code est uniquement dans la branche de travail GitHub. Il n'est ni fusionné ni déployé. Le déploiement du Worker et l'activation de la collecte prospects restent soumis aux étapes de sécurité déjà documentées et à une validation de publication explicite.


## Règle d'interface : services externes invisibles

Les fournisseurs techniques travaillent exclusivement en arrière-plan, via le Worker. Le testeur ne les affiche pas comme des outils ou des services à utiliser. Le client voit une analyse claire, des résultats compréhensibles et les limites nécessaires. Les références détaillées aux producteurs, jeux de données, méthodes et licences apparaissent uniquement dans les articles et les rubriques éditoriales officielles « Sources » et « Méthodologie ».
