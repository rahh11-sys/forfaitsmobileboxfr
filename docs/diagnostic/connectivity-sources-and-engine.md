# Moteur d'éligibilité et connectivité — registre des sources

## Principe de confiance

Le moteur distingue quatre catégories qui ne doivent jamais être confondues :

1. **Géocodage** : associe une adresse à un localisant géographique. Ne prouve aucune disponibilité télécom.
2. **Couverture mobile théorique** : modélisation des opérateurs, utile pour comparer la couverture extérieure/intérieure théorique selon la donnée source.
3. **Qualité de service mesurée** : résultats de campagnes de mesures et données participatives, avec dates, contexte et limites.
4. **Éligibilité fixe commerciale** : état d'un local fibre/DSL/4G fixe chez un opérateur. Une carte publique de déploiement ne vaut pas commande commerciale validée.

## Sources officielles retenues

### Géocodage d'adresse
- Fournisseur : IGN / Géoplateforme, adossé à la Base Adresse Nationale.
- Endpoint unitaire : `https://data.geopf.fr/geocodage/search`
- Paramètres retenus : `q`, `index=address`, `limit=5`.
- Index BAN actualisé chaque semaine selon la documentation consultée.
- Limite publiée : 50 requêtes/seconde/IP.
- L'ancienne API `api-adresse.data.gouv.fr` est dépréciée et annoncée comme décommissionnée fin janvier 2026 ; ne pas l'utiliser.
- Adaptateur serveur : `src/connectivity.js`, route Worker `POST /api/diagnostic/geocode`.
- L'adaptateur exige `consent: true` et une origine strictement identique à celle du Worker ; l'interface n'appelle la route qu'après clic et case de consentement cochée. L'adresse est utilisée uniquement pendant la requête, sans écriture D1/KV ni journalisation par l'application.
- La réponse ne retourne que le libellé et le score de correspondance ; les coordonnées ne sont pas renvoyées au navigateur.

### Couverture et QoS mobile
- Producteur : ARCEP, jeu « Mon Réseau Mobile » sur data.gouv.fr.
- Données disponibles : cartes théoriques, sites, campagnes de qualité de service, couverture ciblée et mesures participatives.
- Dernier jeu repéré dans l'audit : T2 2026, publié le 24 septembre 2026.
- Sources : `https://www.data.gouv.fr/datasets/mon-reseau-mobile` et `https://data.arcep.fr/mobile/`.
- Les mesures de couverture sont des modélisations déclaratives vérifiées par campagnes ; les mesures QoS proviennent de tests terrain ; le crowdsourcing dépend des conditions et appareils des contributeurs.
- **État d'intégration : non connecté**. Les formats GPKG/CSV, nomenclatures, dates et licences doivent être analysés avant de créer un import fiable. Ne pas prétendre produire un score à l'adresse avant cette étape.

### Connectivité fixe / fibre
- Référence officielle : ARCEP « Ma connexion internet » et « Carte fibre ».
- « Ma connexion internet » expose des données à l'adresse sur les technologies et débits théoriques ; la vue consultée indique une date de données au 30 juin 2026.
- Ressources : `https://maconnexioninternet.arcep.fr/`, `https://cartefibre.arcep.fr/`.
- L'ARCEP explique que les données d'adresse proviennent des fichiers des opérateurs d'infrastructure et, à défaut, d'autres référentiels ; les mises à jour peuvent créer un décalage.
- **État d'intégration : non connecté**. L'ancien accès API ARCEP présenté en phase expérimentale en 2022 n'est pas considéré comme un endpoint de production sans documentation et conditions d'accès actuelles vérifiées.
- Une confirmation de commande chez Orange, SFR, Bouygues, Free ou un autre fournisseur reste nécessaire pour l'éligibilité commerciale finale.

## Contrat de résultat à appliquer au moteur

Chaque indicateur futur devra fournir :
- `status`: `available`, `not_available`, `unknown` ou `insufficient_data`;
- `source`, `source_url`, `dataset_version`, `published_at`, `retrieved_at`;
- `granularity`: adresse, point, carreau, commune ou département;
- `method`: modélisation, mesure terrain, crowdsourcing ou test commercial;
- `confidence`: high, medium, low, not_assessed;
- `limitations`: liste de limites lisibles.

Ne jamais transformer une donnée à l'échelle de la commune en résultat certain à l'adresse. Ne jamais convertir l'absence de données en absence de couverture. Ne jamais appeler un résultat de carte « éligibilité commerciale ».

## Recommandation

Tant que les jeux ARCEP ne sont pas importés et validés, le moteur ne calcule aucun classement de qualité réseau par adresse. Les recommandations actuelles du testeur restent des suggestions de préférences fondées sur les réponses du visiteur, clairement séparées des résultats d'éligibilité.

## Protection des données

- Géocodage externe uniquement après accord explicite présenté avant l'envoi.
- Appel serveur unique, déclenché par action du visiteur, jamais à chaque caractère.
- Aucun stockage de l'adresse, des coordonnées ou de la requête complète dans les logs, D1, KV ou analytics.
- Aucun appel vers une source commerciale ou un opérateur sans information et autorisation adaptées.
- Toute future collecte d'adresse dans un dossier prospect demeure un parcours séparé avec consentements et finalités distincts.


## Présentation au public et fonctionnement interne

Les fournisseurs techniques ne sont pas présentés comme des outils du testeur et leurs noms ne figurent pas dans les libellés de l'interface. Les appels sont effectués côté Worker, sans appel direct depuis le navigateur aux sites tiers. Les résultats sont formulés comme une analyse de zone et non comme une liste d'API ou de services.

Les références aux producteurs et jeux de données (ARCEP, IGN/BAN, données ouvertes) sont réservées aux pages éditoriales « Sources officielles », « Méthodologie » et aux articles qui expliquent les méthodes. Les pages éditoriales peuvent citer les sources et leurs limites ; le parcours client présente uniquement les constats, dates de données utiles, niveau de précision et avertissements nécessaires.

Le géocodage ponctuel ne doit jamais être déclenché à chaque frappe. Il est appelé côté serveur uniquement après consentement explicite et action de validation. L'adresse et les coordonnées ne sont pas conservées dans le registre des prospects ni dans les journaux applicatifs.

## Moteur de comparaison et préparation des données

Le Worker expose désormais une route interne de comparaison `POST /api/diagnostic/network`. Elle traite l'adresse après consentement, recherche les cellules publiques normalisées dans un rayon indicatif de 1 km et renvoie une synthèse par opérateur sans afficher le nom des fournisseurs de données techniques.

Le schéma de stockage public est défini dans `migrations/0003_create_network_grid.sql`. Cette migration n'a pas été appliquée à la base distante et la table n'est donc pas encore alimentée.

### Préparation des mesures QoS

Le script `tools/import_arcep_qos.py` prépare les CSV de mesures terrain en SQL agrégé par cellules d'environ 500 m. Pour la première comparaison résidentielle, il ne conserve que les tests `DOWNLOAD` et `UPLOAD` réalisés en situation `INDOOR`, et sépare les effectifs descendants et montants afin de pondérer chaque médiane avec son propre nombre de mesures. Il ne conserve que l'opérateur, la technologie, la position agrégée, les statistiques de débit et l'année de campagne. Il ignore les identifiants d'appareils, IMEI, IMSI et numéros de téléphone présents éventuellement dans les sources.

Exemple local après téléchargement du CSV de mesures « data_habitations » :
`python tools/import_arcep_qos.py chemin/mesures.csv --version 2025 --output arcep-qos-grid.sql`

Le résultat doit être contrôlé avant import D1. Les cellules de QoS représentent des points mesurés agrégés, pas une garantie de service à l'adresse. L'intégration des polygones de couverture théorique nécessite un traitement géospatial dédié des GeoPackages (projection et géométrie par territoire) ; elle n'est pas encore réalisée.

### Limites de la première version du moteur

- Tant que la migration et l'import ne sont pas effectués, l'API renvoie « données insuffisantes » et ne fabrique aucun classement.
- Les cartes de couverture théorique ARCEP décrites dans le jeu mobile couvrent notamment 2G/3G/4G ; elles ne constituent pas une carte 5G exhaustive.
- La qualité mesurée dépend de la campagne, du lieu et du protocole ; une mesure voisine n'est pas une mesure à l'intérieur du logement.
- L'éligibilité fibre commerciale reste à confirmer auprès du fournisseur.


### Conversion des couvertures théoriques GeoPackage

Le convertisseur local `tools/import_arcep_coverage.py` prépare les polygones de couverture en cellules de 500 m pour le schéma D1. Il lit les couches GeoPackage, refuse les projections absentes ou non métriques, transforme les centres de cellules en coordonnées WGS84 et ne retient que les entités `4G` / `data` avec un niveau explicite `CL`, `BC` ou `TBC`. Les chevauchements sont dédoublonnés en conservant le niveau le plus élevé dans la cellule.

Dépendances optionnelles : `python -m pip install -r tools/requirements-geo.txt`.

Exemple local :
`python tools/import_arcep_coverage.py chemin/couverture.gpkg --version 2026_T2 --output arcep-coverage-grid.sql`

Le script produit un fichier SQL local ; il ne contacte pas Cloudflare et n'applique aucune migration. Vérifier la publication, le territoire, la date, le système de coordonnées, la taille du SQL et un échantillon de cellules avant tout import. Les cellules sont une approximation cartographique de 500 m, pas une mesure de réception à l'adresse. Les niveaux théoriques ne doivent jamais être fusionnés avec les mesures QoS. Les fichiers anciens ou ultramarins sans niveau de qualité explicite sont ignorés par ce premier convertisseur plutôt que de leur attribuer artificiellement un niveau.


### Jeu QoS sélectionné pour le premier import

La documentation de la publication 2026 confirme un fichier de mesures « data_habitations » en CSV séparé par point-virgule, encodé en UTF-8, avec les champs `operator`, `latitude_start`, `longitude_start`, `techno_start`, `protocole`, `situation`, `bitrate_dl`, `bitrate_ul` et `descoping`. Pour la métropole, le fichier 2026 est publié sous le nom `2026_QoS_Metropole_data_habitations.csv`. Le pipeline initial ne mélange pas les tests Web/vidéo ou les tests courts aux tests de débit descendant/ montant sur gros fichiers ; il conserve uniquement `DOWNLOAD` et `UPLOAD` indoor. Les mesures de transport et de voix ne sont pas utilisées pour le premier comparateur résidentiel.
