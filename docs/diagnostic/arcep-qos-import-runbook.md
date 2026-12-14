# Préparer l'import QoS ARCEP 2026 — exécution contrôlée

## Périmètre

Le workflow `.github/workflows/prepare-arcep-qos-2026.yml` télécharge uniquement le fichier public ARCEP de mesures de débit en zones d'habitation pour la France métropolitaine, campagne 2026. Il produit un fichier SQL agrégé sur une grille indicative de 500 m.

Le workflow est manuel (`workflow_dispatch`) et exige une confirmation explicite. Il ne se connecte jamais à Cloudflare, D1 ou à un site de production. Il ne modifie aucune donnée de prospect.

## Déclenchement

1. Faire examiner puis fusionner la PR qui contient le workflow dans la branche par défaut. GitHub ne permet de déclencher `workflow_dispatch` que lorsque le fichier workflow existe sur la branche par défaut.
2. Dans GitHub, ouvrir **Actions**.
3. Sélectionner **Prepare ARCEP 2026 residential QoS import**.
4. Cliquer **Run workflow**, choisir la branche par défaut et cocher la confirmation du téléchargement.
5. Lancer le workflow et attendre la fin du job.
6. Dans le run terminé, télécharger l'artefact **arcep-qos-2026-review-only** (disponible pendant 7 jours).

## Contrôles à effectuer avant tout usage

- Vérifier que le téléchargement correspond toujours au fichier officiel 2026 de l'ARCEP.
- Vérifier les colonnes et la structure du CSV. Le workflow arrête le traitement si les champs attendus sont absents.
- Vérifier les lignes SQL, les opérateurs, les technologies, les comptes distincts download/upload et les valeurs médianes.
- Confirmer que seules les mesures `INDOOR`, protocoles `DOWNLOAD` et `UPLOAD`, non descopées et métropolitaines ont été retenues.
- Vérifier le volume du fichier SQL et le nombre de cellules produites.

## Limites importantes

- Les résultats sont des mesures ARCEP de campagne, pas une garantie de débit à une adresse donnée.
- Les cellules de 500 m sont une agrégation indicative et ne doivent pas être présentées comme une mesure exacte au domicile.
- Cette première préparation QoS ne charge pas encore la couverture théorique. Le GeoPackage T2 2026 doit être téléchargé, inspecté (couches, champs, CRS, territoires) puis validé séparément avant de lancer l'import couverture.
- Le SQL généré est un artefact de revue, pas une migration. Il ne doit pas être appliqué à D1 sans revue et autorisation explicite.
- Aucune fusion de PR, application de migration, écriture D1, configuration de secret, déploiement Cloudflare ou publication WordPress n'est déclenchée par ce workflow.

## Source de données

ARCEP, fichier public `2026_QoS_Metropole_data_habitations.csv`, campagne métropolitaine 2026. La documentation de structure et de fréquence de publication est disponible dans la documentation Open Data ARCEP.


## Préparer la couverture théorique 4G T2 2026

Un second workflow manuel est disponible : `.github/workflows/prepare-arcep-coverage-2026-t2.yml`.

Il repère dans le répertoire officiel ARCEP les quatre archives métropolitaines attendues (OF, SFR0, FREE, BOUY), les télécharge, extrait les GeoPackages, inspecte les couches et les CRS métriques, puis prépare un SQL distinct par opérateur. Il ne charge aucune donnée dans D1.

### Déclenchement

1. Après fusion autorisée de la PR dans la branche par défaut, ouvrir **Actions**.
2. Sélectionner **Prepare ARCEP 2026 T2 4G coverage import**.
3. Cliquer **Run workflow**, cocher la confirmation et lancer.
4. Télécharger l'artefact **arcep-coverage-2026-t2-review-only** (7 jours).
5. Examiner `geopackage-inspection.json` puis les quatre fichiers SQL.

Le workflow s'arrête si les quatre archives exactes ne sont pas trouvées, si les champs attendus manquent ou si une couche n'utilise pas une projection métrique. Il n'effectue aucun déploiement et n'utilise aucun secret Cloudflare.

La couverture est théorique, calculée par simulation. Elle ne garantit ni la réception intérieure ni l'éligibilité commerciale à une adresse précise.
