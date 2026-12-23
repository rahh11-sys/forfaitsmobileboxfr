# Contrôle Cloudflare — procédure de vérification en lecture seule

Cette procédure complète l'audit du Worker Forfait Mobile Box. Elle ne déploie rien, ne modifie aucune configuration et ne lit jamais la valeur des secrets.

## Garde-fous non négociables

- Ne pas exécuter `wrangler deploy`, `wrangler d1 migrations apply`, `wrangler secret put/delete`, ni aucune commande de modification.
- Ne pas activer la collecte : `LEAD_COLLECTION_ENABLED=false`.
- Ne pas activer l'administration : `ADMIN_API_ENABLED=false`.
- Ne pas afficher, copier ou transmettre la valeur des secrets.
- Ne pas exporter les données personnelles de D1 pour cet audit.
- Ne pas activer de plan payant ni de fonctionnalité facturée.

## Contrôles locaux en lecture seule

Depuis la racine du dépôt, avec Wrangler déjà installé et connecté :

```powershell
npx wrangler whoami
npx wrangler deployments list
npx wrangler secret list
npx wrangler d1 migrations list forfaitsmobileboxfr-contact --remote
```

Ces commandes servent respectivement à confirmer le compte connecté, examiner les déploiements, lister uniquement les noms de secrets et consulter l'état des migrations. Ne pas partager de capture contenant des identifiants de compte ou des données personnelles. La commande `secret list` ne doit jamais être remplacée par une commande qui affiche les valeurs.

## Contrôles dans le tableau de bord Cloudflare

### Worker

- Vérifier que le service correspond à `forfaitsmobileboxfr`.
- Relever la version active, la date du dernier déploiement et les erreurs récentes.
- Vérifier que les variables de verrouillage restent à `false`.
- Vérifier que les journaux et traces n'enregistrent ni adresse, ni e-mail, ni téléphone, ni corps de formulaire.

### Secrets

Vérifier uniquement la présence des noms attendus, jamais leur contenu :

- `LEAD_ENCRYPTION_KEY` ou `LEAD_ENCRYPTION_KEY_V1`
- `LEAD_INDEX_KEY`
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`
- `ADMIN_EMAIL`

Une absence doit être notée comme un blocage de configuration. Ne pas créer ni remplacer de secret pendant l'audit.

### Cloudflare Access

- Une seule identité administratrice autorisée.
- MFA obligatoire par la politique d'identité.
- Politique refusant l'accès par défaut.
- Application Access couvrant les routes privées réellement utilisées.
- Audience et domaine cohérents avec les valeurs attendues par le Worker.
- Aucun accès public à l'administration ou aux exports.

### D1 et sauvegardes

- Confirmer que la base liée au Worker existe et correspond à `forfaitsmobilebox-contact`.
- Consulter l'état des migrations sans en appliquer.
- Vérifier la disponibilité d'une sauvegarde ou d'une procédure d'export protégée.
- Vérifier qu'une restauration peut être testée dans une base séparée.
- Ne pas ouvrir les tables ni exporter des données personnelles pour cet audit.

### Limitation de débit

Le Worker ne dispose pas actuellement d'un mécanisme global de limitation de débit pour les endpoints de diagnostic. La limite de taille des corps JSON ajoutée dans cette branche réduit les abus par requêtes volumineuses, mais ne bloque pas les rafales de petites requêtes.

Avant d'ouvrir publiquement les diagnostics ou la collecte, définir une protection anti-abus adaptée au plan réellement disponible (règle de limitation de débit Cloudflare si disponible, ou mécanisme applicatif partagé). Ne pas présenter une simple mémoire locale d'instance comme une protection globale : elle ne serait ni cohérente entre instances ni durable. Vérifier les éventuels coûts avant toute activation.

### Cron Triggers

Le Worker de production examiné ne contient actuellement ni gestionnaire `scheduled()` ni déclencheur Cron dans `wrangler.toml`. Ne pas en ajouter pour l'instant : aucun besoin de tâche planifiée n'est validé pour le Worker de production.

## Blocages avant ouverture de la collecte

La collecte ne doit pas être activée avant que tous les points suivants soient vérifiés : secrets présents et valides, Access/MFA testé, migrations confirmées, sauvegarde et restauration validées, information de confidentialité et durée de conservation approuvées, tests de sécurité et validation explicite du propriétaire.

## Limites de cette procédure

La lecture seule ne permet pas de prouver qu'une sauvegarde est restaurable, qu'un secret contient une clé valide ou qu'une politique MFA est correctement appliquée. Ces points nécessitent des vérifications dédiées, sans exposer les secrets ni les données personnelles.
