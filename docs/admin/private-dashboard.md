# Interface privée de gestion des demandes

## Accès
- URL Worker : `/admin`
- L'accès est protégé côté Worker par la validation du jeton Cloudflare Access.
- L'API utilise les mêmes contrôles d'accès pour chaque lecture et chaque changement de statut.
- La page est marquée noindex et servie avec des en-têtes anti-cache et une politique CSP restrictive.

## Ergonomie
- Vue responsive ordinateur/mobile, liste paginée, recherche dans les dossiers chargés et filtre par statut.
- Panneau de détail, coordonnées et besoins, affichage distinct des autorisations.
- Mise à jour du statut sans rechargement complet, avec retour visuel.
- Exports CSV existants conservés.

## Statuts
`new`, `to_process`, `contacted`, `waiting`, `processed`, `do_not_solicit`, `archived`.

Le statut est un outil de suivi interne. Il ne crée, ne retire et ne modifie aucune autorisation de réponse, de rappel, de marketing ou de transfert partenaire.

## Historique et données
La migration `0005_create_admin_action_events.sql` ajoute un journal append-only des changements de statut. Il conserve l'identifiant du dossier, l'ancien et le nouveau statut, un identifiant d'acteur technique et l'horodatage ; aucune coordonnée du demandeur n'y est copiée.

## Pré-requis avant utilisation
1. Appliquer les migrations D1 dans l'ordre, jusqu'à `0005`, après revue et autorisation.
2. Configurer Cloudflare Access avec MFA et l'identité administrateur autorisée.
3. Configurer `ADMIN_API_ENABLED=true` seulement après validation de l'accès et des migrations.
4. Garder `LEAD_COLLECTION_ENABLED=false` tant que le formulaire, les notices et les tests de bout en bout ne sont pas validés.
5. Effectuer un test de lecture et de changement de statut avec un dossier de test, sans données personnelles réelles.

Aucun déploiement, migration distante ou activation de collecte n'est effectué par cette modification.
