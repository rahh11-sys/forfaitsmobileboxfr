# Prospects, consentement et administration privée

## Parcours public

Le diagnostic doit rester utilisable sans création de compte et sans dépôt de coordonnées. Une adresse saisie pour le diagnostic est traitée temporairement et n'est pas enregistrée dans D1.

Après le diagnostic, le visiteur peut volontairement demander à devenir prospect. L'adresse postale complète devient obligatoire uniquement dans ce parcours, après présentation de l'information et consentement explicite à la collecte et au traitement de la demande.

## Données prospect

Champs prévus :
- identifiant technique aléatoire ;
- nom et prénom ;
- e-mail ;
- téléphone facultatif ;
- numéro et voie ;
- complément d'adresse facultatif ;
- code postal et commune ;
- opérateur favori ;
- autres opérateurs acceptés ;
- type d'offre recherchée (mobile, fibre, box 4G/5G, combinaison) ;
- préférences et besoin exprimé ;
- résumé de diagnostic non ré-identifiant ;
- date de création et statut commercial ;
- version exacte du texte de consentement, finalité, horodatage et preuve de l'action.

Ne jamais stocker l'adresse exacte du diagnostic dans les journaux ou la joindre automatiquement à la fiche prospect. Si une adresse de traitement est demandée, elle doit être recueillie séparément avec une finalité et un consentement dédiés.

## Consentements distincts

Les cases sont décochées par défaut. Séparer au minimum :
1. consentement/accord nécessaire au traitement de la demande de contact ;
2. consentement facultatif à la prospection commerciale récurrente ;
3. autorisation distincte, facultative et spécifique, si un jour le prospect demande une transmission à un opérateur ou partenaire identifié.

Aucune transmission à un opérateur/partenaire n'est permise par défaut. L'acceptation du traitement d'une demande interne ne vaut pas consentement à la prospection récurrente ni à la transmission à un tiers.

## Administration

L'interface d'administration doit être sur un chemin et une application dédiés, protégés par Cloudflare Access. Politique d'accès : une seule identité administrateur autorisée, MFA obligatoire, refus par défaut, sessions limitées, révocation possible et contrôles d'autorisation répétés côté Worker pour chaque endpoint.

Masquer une URL ou protéger uniquement le HTML n'est pas une sécurité suffisante. Toutes les API de lecture, recherche, export, modification et suppression des prospects doivent être protégées. Aucun endpoint public ne doit permettre de lire des prospects.

## Chiffrement

- HTTPS/TLS pour tous les échanges.
- Chiffrement applicatif des champs personnels avant écriture en D1 avec un algorithme AEAD standard (AES-256-GCM ou équivalent maintenu).
- Nonce/IV unique par chiffrement, version de clé et authentification des données associées.
- Clé principale stockée uniquement dans un secret Cloudflare, jamais dans GitHub, le navigateur, les journaux ou la configuration publique.
- Déchiffrement uniquement dans le Worker après authentification Access et contrôle d'autorisation.
- Les index de recherche doivent utiliser des HMAC à clé dédiée pour les valeurs normalisées, jamais des hashes simples d'adresses ou d'e-mails.
- Prévoir rotation de clés et procédure de restauration testée.
- Ne jamais annoncer un chiffrement de bout en bout au sens strict si le Worker peut déchiffrer les données pour l'administration.

## Sécurité opérationnelle

- Validation stricte des schémas et taille de requête.
- Protection anti-CSRF et vérification d'origine pour les actions sensibles.
- Limitation de débit et protection anti-automatisation.
- En-têtes de sécurité et politique CSP adaptée.
- Pas de données personnelles dans les logs, traces, analytics ou messages d'erreur.
- Journal d'audit sans contenu personnel en clair : acteur, action, identifiant technique du dossier, date et résultat.
- Export administrateur contrôlé, journalisé et chiffré pendant le transport.
- Suppression des dossiers sur demande et purge automatique selon une durée publiée.
- Sauvegardes protégées, accès restreint et tests de restauration.

## Durées et conformité

La durée de conservation n'est pas encore fixée. Aucune purge automatique des prospects ne doit être planifiée ou exécutée tant que cette durée, les critères de départ du délai, les exceptions légales, la procédure d'effacement et le texte de confidentialité ne sont pas validés. La collecte réelle doit rester désactivée tant que ces éléments et les protections techniques (notamment le chiffrement applicatif et l'administration protégée) ne sont pas opérationnels.

Le projet doit faire l'objet d'une revue de conformité RGPD et des règles françaises de prospection avant collecte réelle. Le présent document est une spécification technique, pas un avis juridique.
