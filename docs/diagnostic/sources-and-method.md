# Diagnostic réseau mobile et Internet — sources et méthode

## État réel

Le moteur de diagnostic par adresse n'est pas encore implémenté. Aucun score, classement local ou résultat d'éligibilité ne doit être simulé ni présenté comme réel. Ce document définit les conditions à respecter avant son activation sur les plateformes.

## Sources mobiles

1. **Couverture théorique et sites mobiles — Arcep / Mon Réseau Mobile.** Réutiliser les jeux open data officiels, avec le trimestre de publication, le système de coordonnées, le niveau géographique et la licence associés. Les dernières données repérées pour ce projet sont celles du T2 2026, publiées le 24 septembre 2026.
2. **Qualité de service mesurée par l'Arcep.** Distinguer les mesures de terrain (habitations et transports), l'année de campagne, les indicateurs et la localisation réelle des points de mesure. Les données 2026 de métropole sont disponibles dans le répertoire officiel publié en novembre 2026.
3. **Mesures participatives / crowdsourcing.** Les données issues de tiers (par exemple Ookla et SpeedChecker) doivent être présentées séparément des mesures officielles, avec leur période, leur couverture d'échantillonnage et leurs conditions de réutilisation.
4. **Incidents locaux.** Ne présenter un incident que si une source identifiable et datée le documente. Une absence d'incident recensé ne prouve pas l'absence de panne.

## Sources fixes et géocodage

- Utiliser une source officielle d'éligibilité fibre et/ou les API publiques autorisées, en indiquant la date de mise à jour et le fournisseur de données.
- Le géocodage doit utiliser une source actuelle et maintenue (Base Adresse Nationale / Géoplateforme ou service officiellement documenté). Ne pas dépendre de l'ancien endpoint Adresse si celui-ci est retiré.
- L'éligibilité commerciale finale doit toujours être confirmée auprès de l'opérateur : les données ouvertes ne remplacent pas son test contractuel.

## Traitement de l'adresse

- Le diagnostic doit fonctionner sans compte et sans collecte de coordonnées.
- L'adresse saisie est utilisée en mémoire le temps de la recherche ; elle ne doit pas être enregistrée dans D1, les logs, analytics ou rapports d'erreur.
- Si l'internaute choisit ensuite de devenir prospect, recueillir séparément l'adresse complète après information et consentement spécifique. Ne pas recopier automatiquement l'adresse temporaire du diagnostic.
- Ne jamais envoyer l'adresse brute à un service tiers sans l'avoir annoncé et documenté dans la notice.

## Règles de restitution

Chaque donnée affichée doit porter : source, date de mise à jour ou période, granularité géographique, opérateur concerné, méthode (modélisation, mesure terrain, crowdsourcing ou déclaration commerciale) et limite connue.

Ne pas fusionner ces catégories dans un score opaque. Si les données ne descendent pas jusqu'à l'adresse ou au bâtiment, afficher explicitement « données insuffisantes à cette adresse » et expliquer l'échelle réellement disponible.

La couverture théorique ne garantit pas la réception intérieure. Les mesures ponctuelles ne garantissent pas les performances futures. Un témoignage local isolé ne prouve pas une panne. Un débit mesuré à proximité n'est pas une promesse de débit au domicile.

## Ordre de réalisation

1. Inventorier les ressources et licences officielles, télécharger les fichiers versionnés et documenter leur schéma.
2. Construire un pipeline d'import reproductible, avec date, empreinte du fichier et contrôles de qualité.
3. Définir la géolocalisation et les niveaux de précision autorisés ; tester les adresses ambiguës.
4. Implémenter des résultats séparés par type de preuve, sans pondération globale tant que les règles de classement ne sont pas validées.
5. Ajouter des tests d'absence de données, d'adresse imprécise, de source périmée et d'erreur fournisseur.
6. Activer seulement après revue sécurité, vie privée et validation éditoriale.

## Sources de référence consultées

- Arcep / data.gouv.fr, jeu « Mon Réseau Mobile » : https://www.data.gouv.fr/datasets/mon-reseau-mobile
- Arcep, explication de la couverture mobile : https://www.arcep.fr/nos-sujets/la-couverture-mobile.html
- Arcep Open Data, mesures de qualité de service : https://data.arcep.fr/mobile/mesures_qualite_arcep/
- Arcep, publication des données de couverture du T2 2026 : https://www.arcep.fr/actualites/actualites-et-communiques/detail/n/couverture-mobile-240926.html
