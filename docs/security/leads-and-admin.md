# Prospects, consentement et administration privée

## Décision fonctionnelle validée

Les informations que le visiteur choisit de saisir et d'envoyer dans les formulaires du site peuvent être collectées pour les finalités clairement présentées au moment de l'envoi. Cela ne signifie pas enregistrer les frappes, les brouillons non envoyés, les données de navigation cachées ou des informations sans rapport avec le formulaire. Chaque formulaire doit annoncer les champs, la finalité, le responsable, les destinataires et les droits applicables.

La collecte des demandes et la constitution d'une liste de prospects contactables sont deux traitements distincts. Les demandes reçues ne sont jamais automatiquement considérées comme des prospects autorisant tous les canaux de contact.

## Deux espaces de données séparés

1. **Registre général des demandes et données soumises** : conserve les formulaires, messages et demandes effectivement envoyés, avec les informations nécessaires à leur traitement et les choix de contact/refus associés. L'accès est privé et limité à l'administration.
2. **Registre des prospects consentants / contactables** : registre séparé, alimenté uniquement lorsque la personne a explicitement autorisé le ou les canaux/finalités correspondants. Un prospect peut être contactable par e-mail mais pas par téléphone, ou inversement. Le registre doit conserver la preuve de chaque choix et sa date.

Le registre des prospects contactables n'est pas une copie complète de toutes les demandes : il contient uniquement les champs nécessaires au suivi autorisé et un lien technique vers le dossier source. Un refus d'appel ou d'e-mail n'efface pas la demande source, mais interdit le canal refusé. L'absence d'autorisation vaut refus pour le canal concerné. Une demande de traitement à laquelle la personne ne donne pas les informations/permissions nécessaires ne doit pas être transformée en prospect.

## Champs et choix de contact

Champs possibles selon le formulaire et sa finalité : nom, prénom, e-mail, téléphone facultatif, adresse, complément, code postal, commune, opérateur souhaité, autres opérateurs acceptés, type d'offre, préférences, message, résumé non identifiant du diagnostic, date, source et statut.

Les choix sont enregistrés séparément :
- traitement et réponse à la demande reçue ;
- réponse par e-mail ;
- appel téléphonique ;
- autre canal, avec canal et finalité explicitement précisés ;
- prospection commerciale ultérieure ;
- transmission à un opérateur ou partenaire précisément identifié, pour une finalité déterminée.

Les cases facultatives sont décochées par défaut. Aucun accord général ne doit être déduit du simple envoi d'un formulaire. L'autorisation de traiter une demande ne vaut ni autorisation de prospection récurrente ni autorisation de transmission à un tiers. Aucune transmission partenaire par défaut.

## Adresse du diagnostic

Le diagnostic doit rester utilisable sans création de compte et sans dépôt de coordonnées. Une adresse saisie uniquement pour le diagnostic est traitée temporairement et n'est pas enregistrée dans le registre des prospects. Si le visiteur souhaite une étude ou un suivi nécessitant une adresse postale, celle-ci est demandée séparément, avec une information et une finalité explicites.

## Export Excel / CSV

L'administration privée doit permettre d'exporter séparément :
- le registre général des demandes ;
- le registre des prospects contactables.

Format initial livré : CSV UTF-8 avec BOM et séparateur point-virgule, ouvrable directement dans Microsoft Excel et les tableurs courants. Un export .xlsx natif pourra être ajouté ensuite si nécessaire. L'export des prospects contactables doit pouvoir filtrer par canal et finalité autorisés. Les refus et absences d'autorisation ne doivent jamais apparaître comme des autorisations. Chaque export est réservé à l'administrateur, authentifié par Cloudflare Access avec MFA, journalisé sans contenu personnel en clair et transmis en HTTPS. Aucun fichier exporté contenant des données personnelles ne doit être commité dans GitHub, hébergé dans le dossier public du site ou rendu accessible sans authentification. Les exports doivent être générés à la demande et ne pas être publiés automatiquement.

## Administration

L'interface d'administration et toutes les API de lecture, recherche, export, modification et suppression doivent être protégées par Cloudflare Access. Politique : une seule identité administrateur autorisée, MFA obligatoire, refus par défaut, sessions limitées, révocation possible et contrôle d'autorisation côté Worker pour chaque endpoint. Masquer une URL ou protéger uniquement le HTML n'est pas une sécurité suffisante. Aucun endpoint public ne doit permettre de lire les demandes ou prospects.

## Chiffrement et sécurité

- HTTPS/TLS pour tous les échanges.
- Chiffrement applicatif des champs personnels avant écriture en D1 avec un algorithme AEAD standard (AES-256-GCM ou équivalent maintenu).
- Nonce/IV unique par chiffrement, version de clé et authentification des données associées.
- Clés stockées uniquement dans des secrets Cloudflare, jamais dans GitHub, le navigateur, les journaux ou la configuration publique.
- Déchiffrement uniquement dans le Worker après authentification Access et contrôle d'autorisation.
- Index de recherche via HMAC avec clé dédiée, jamais des hashes simples d'adresses ou d'e-mails.
- Rotation des clés et procédure de restauration testée.
- Ne jamais annoncer un chiffrement de bout en bout au sens strict si le Worker peut déchiffrer les données pour l'administration.
- Validation stricte des schémas, tailles de requête, protection CSRF/origine, limitation de débit, en-têtes de sécurité et CSP.
- Aucune donnée personnelle dans les logs, traces, analytics ou erreurs.
- Journal d'audit sans contenu personnel en clair : acteur, action, identifiant technique, date et résultat.
- Sauvegardes protégées, accès restreint et tests de restauration.

## Durées et conformité

Aucune suppression automatique ne doit être programmée ou exécutée. La durée de conservation, ses points de départ, les exceptions, la procédure d'effacement et les textes d'information restent à valider avant collecte réelle. Les demandes peuvent être conservées selon une politique documentée et les obligations applicables ; elles ne doivent pas être conservées indéfiniment par défaut. Une revue de conformité RGPD et des règles françaises de prospection est nécessaire avant l'ouverture effective de la collecte. Ce document est une spécification technique, pas un avis juridique.

## État de mise en œuvre

La décision de collecte des formulaires soumis et de séparation des registres est validée par le propriétaire du projet. Le code de cette branche met en œuvre le chiffrement, les tables séparées, les vérifications Access et les exports, mais la collecte en production reste fermée jusqu'à configuration et vérification des secrets Cloudflare, de l'application Access/MFA, de la migration D1 et des informations de confidentialité indispensables. Aucune donnée personnelle réelle ne doit être utilisée dans les tests GitHub.
