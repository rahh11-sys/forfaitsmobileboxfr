# Mise en service sécurisée des registres et de l'administration

Ce guide concerne uniquement le Worker Cloudflare de production. Ne jamais placer une valeur secrète dans GitHub, un ticket, un chat ou une variable publique Wrangler.

## 1. Préparer les secrets côté PC

Générer deux clés indépendantes de 32 octets (base64) dans un terminal local fiable :

```cmd
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Exécuter cette commande deux fois pour obtenir deux valeurs différentes. Node.js est déjà utilisé dans l'environnement de développement du projet.

La première valeur devient le secret `LEAD_ENCRYPTION_KEY_V1`; la seconde devient `LEAD_INDEX_KEY`. Ne pas les réutiliser l'une pour l'autre. Conserver une copie de sauvegarde hors ligne dans un gestionnaire de secrets. La perte de la clé de chiffrement rend les données chiffrées irrécupérables.

Depuis le dossier du projet, ajouter les secrets au Worker avec Wrangler, en saisissant chaque valeur à l'invite :

```bash
npx wrangler secret put LEAD_ENCRYPTION_KEY_V1
npx wrangler secret put LEAD_INDEX_KEY
npx wrangler secret put ACCESS_TEAM_DOMAIN
npx wrangler secret put ACCESS_AUD
npx wrangler secret put ADMIN_EMAIL
```

Pour les trois dernières valeurs, utiliser le domaine d'équipe Cloudflare Access, l'audience exacte de l'application Access et l'adresse e-mail de l'administrateur autorisé. Ne jamais inscrire ces valeurs dans `wrangler.toml`.

## 2. Configurer Cloudflare Access

- Créer une application Access couvrant le chemin d'administration et les routes API privées du Worker.
- Politique par défaut : refuser tout le monde.
- Autoriser une seule identité administrateur.
- Exiger MFA et une session de durée limitée.
- Vérifier que les URL `/admin`, `/api/admin/submissions.csv` et `/api/admin/prospects.csv` sont toutes protégées.
- Récupérer l'audience exacte de cette application pour `ACCESS_AUD`.
- Tester avec l'identité autorisée, puis avec une session non autorisée : cette dernière doit recevoir un refus.

Le Worker vérifie également la signature RS256 du jeton `Cf-Access-Jwt-Assertion`, son émetteur, son audience, son expiration et l'adresse e-mail administrateur attendue. La protection Access au niveau du périmètre et la vérification Worker sont toutes deux nécessaires.

## 3. Préparer la base D1

Avant toute migration, effectuer une sauvegarde D1 et vérifier qu'elle peut être restaurée. Appliquer ensuite uniquement la migration additive `0002_encrypted_submission_registers.sql`. Elle crée `submissions`, `prospects` et `audit_events`; elle ne supprime pas les anciennes tables `leads` et `messages`.

Les anciens dossiers éventuellement présents dans `leads` restent à traiter séparément : ne pas les exporter en clair ni les supprimer. Une procédure de chiffrement/migration contrôlée doit être testée avant leur transfert.

## 4. Tests avant ouverture

1. Vérifier la connectivité D1 et la présence des trois nouvelles tables.
2. Vérifier qu'un formulaire valide sans case de contact facultative crée un dossier dans `submissions`, mais aucun dossier dans `prospects`.
3. Vérifier qu'une demande avec autorisation e-mail uniquement apparaît dans les deux registres avec `email_reply=1` et `phone_call=0`.
4. Vérifier qu'un refus d'appel ou l'absence de case cochée n'autorise jamais un appel.
5. Vérifier que les exports séparés sont accessibles uniquement après authentification Access et renvoient un CSV UTF-8 compatible Excel.
6. Vérifier qu'aucun champ personnel n'est visible en clair dans D1, les logs ou les réponses d'erreur.
7. Vérifier les limites de débit et l'échec fermé si une clé ou un paramètre Access manque.

## 5. Ouverture contrôlée

Les variables versionnées restent à `LEAD_COLLECTION_ENABLED=false` et `ADMIN_API_ENABLED=false` tant que les tests ci-dessus ne sont pas validés. Après validation seulement, modifier les deux variables dans l'environnement de production et déployer avec accord explicite du propriétaire du projet.

La durée de conservation et les mentions d'information doivent être validées avant l'ouverture de la collecte réelle. Aucune purge automatique n'est configurée. Ne pas faire de test avec de vraies coordonnées.
