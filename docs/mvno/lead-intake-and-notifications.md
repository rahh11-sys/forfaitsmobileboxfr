# Guide national MVNO — demandes, prospects et notifications

## Objectif et périmètre

Cette spécification ajoute au Guide national MVNO un parcours avec :
- sélection manuelle de région, département et commune ;
- géolocalisation rapide facultative, uniquement après action explicite et autorisation du navigateur ;
- formulaire de besoins mobile/MVNO ;
- résultat éditorial régional et recommandations expliquées ;
- création d'un dossier unique pour chaque formulaire effectivement soumis ;
- notification opérationnelle immédiate à l'administrateur pour chaque demande ;
- séparation entre demandes à traiter, contacts autorisés, prospection et transmissions partenaires.

Le module reste autonome. Il ne modifie pas les autres rubriques du site. GitHub reste la source de vérité. Cette branche ne publie rien et n'active aucune collecte en production.

## Parcours du visiteur

1. Le visiteur choisit une région dans une liste. Le département et la commune sont facultatifs pour le résultat régional, mais peuvent améliorer sa précision.
2. Le bouton « Me localiser » déclenche la géolocalisation uniquement après clic. L'autorisation du navigateur est demandée à ce moment-là. En cas de refus, d'indisponibilité ou d'erreur, le choix manuel reste disponible.
3. Les coordonnées brutes ne sont pas enregistrées par défaut. Le Worker les convertit, si possible, en zone administrative et ne conserve que la granularité nécessaire au diagnostic. Toute conservation plus précise doit être annoncée séparément et justifiée.
4. Le visiteur précise ses besoins : enveloppe budgétaire, volume de données, 4G/5G, usages, préférence de réseau, besoin de conservation du numéro.
5. Le guide affiche les MVNO pertinents pour la région et le profil, avec réseau hôte, offre et tarif vérifiés, source, date de vérification, limites et niveau de confiance.
6. Une demande de contact est un parcours distinct et facultatif. Aucun champ non soumis, aucune frappe et aucun brouillon ne sont collectés.

## Dossier de demande et notion de prospect

Chaque envoi valide crée un dossier de demande avec un identifiant unique et un horodatage. Le dossier source est conservé dans le registre général chiffré, indépendamment des autorisations de prospection.

Un dossier n'est pas automatiquement un « prospect contactable ». Le registre prospects ne reçoit que les champs strictement nécessaires aux finalités et canaux effectivement autorisés, avec lien technique vers le dossier source. Une autorisation de rappel ne vaut pas autorisation d'e-mail commercial. Une autorisation de réponse à une demande ne vaut pas autorisation de prospection ultérieure. Une transmission partenaire exige un choix distinct et une information sur le ou les destinataires.

L'absence d'autorisation commerciale n'efface pas automatiquement une demande qui doit être traitée. Elle interdit son réemploi pour démarchage. La conservation du dossier source reste soumise à une finalité, une base légale, une durée documentée et aux droits de la personne. Ne pas créer de « fichier sans consentement » destiné au démarchage.

## Notifications administrateur — contact à chaud

### Règle

Chaque demande valablement enregistrée déclenche un événement de notification interne, y compris si aucune autorisation commerciale n'a été accordée. Cette notification est une alerte au propriétaire du site, pas un message envoyé au visiteur et pas une autorisation de le contacter.

### Contenu recommandé de l'e-mail

- objet : « Nouvelle demande Guide MVNO — [identifiant] » ;
- identifiant de dossier, date/heure, origine et page source ;
- région, département, commune si disponibles ;
- besoins et préférences de forfait ;
- indicateurs explicites des autorisations : réponse à la demande, rappel, e-mail commercial, transmission partenaire ;
- statut « rappel autorisé » ou « aucun rappel autorisé » ;
- lien HTTPS vers la fiche privée protégée par Cloudflare Access.

Par défaut, l'e-mail ne contient pas le nom, le téléphone, l'adresse postale, l'e-mail du visiteur, les coordonnées GPS, le message libre ni le diagnostic détaillé. Ces données restent dans le dossier chiffré et ne sont consultables qu'après authentification et contrôle d'accès. L'identifiant et le résumé opérationnel suffisent pour une notification rapide.

### Fiabilité

- créer une entrée d'outbox après l'enregistrement réussi du dossier ;
- envoyer l'alerte de manière asynchrone via un fournisseur e-mail configuré par secret ;
- utiliser une clé d'idempotence liée à l'identifiant de demande pour éviter les doubles envois ;
- conserver les statuts queued, sent, retry ou failed, les dates et un code d'erreur technique non personnel ;
- réessayer avec temporisation bornée, puis signaler l'échec dans l'administration ;
- ne jamais écrire le contenu personnel ou le corps complet du formulaire dans les journaux ;
- ne jamais considérer une demande enregistrée comme perdue si le fournisseur de notification est indisponible.

L'adresse de destination administrateur, le fournisseur et ses identifiants sont des secrets de déploiement. Aucun e-mail, token ou clé ne doit être ajouté au dépôt.

## Administration privée

Chaque fiche affiche les données utiles, les autorisations séparées, les preuves et la chronologie. Les actions de contact doivent être bloquées côté serveur si le canal et la finalité ne sont pas autorisés.

Statuts de traitement proposés :
- nouveau ;
- à traiter ;
- réponse à la demande autorisée ;
- rappel autorisé ;
- contact effectué ;
- en attente ;
- traité ;
- aucun rappel autorisé ;
- opposition / ne pas prospecter ;
- archivé.

Le statut opérationnel n'est pas une permission. Une action « appeler » ou « envoyer un e-mail commercial » doit contrôler à nouveau les permissions enregistrées au moment de l'action. Une opposition ultérieure doit neutraliser les autorisations concernées et être horodatée.

## Modèle de données et sécurité

- données personnelles uniquement dans les champs chiffrés du registre des demandes ;
- données personnelles minimales dans le registre prospects, chiffrées séparément ;
- permissions et version du texte de consentement traçables ;
- outbox sans PII : identifiant de dossier, type d'événement, statut, nombre de tentatives, dates et code d'erreur ;
- secrets d'encryption, HMAC, Access et e-mail exclusivement dans Cloudflare Secrets ;
- API d'administration protégées par Cloudflare Access, MFA et autorisation côté Worker ;
- journal d'audit sans contenu personnel ;
- aucune donnée réelle de prospect dans GitHub, les tests, les fixtures ou les logs.

Le registre ne doit pas être dupliqué en plusieurs fichiers personnels. Les exports sont manuels, authentifiés, journalisés et limités au strict nécessaire.

## État de mise en œuvre

Cette branche ajoute la spécification et la migration SQL d'outbox. Elle ne branche aucun fournisseur e-mail, n'envoie aucune notification réelle, n'applique aucune migration D1, ne modifie aucun secret, n'active pas la collecte, ne déploie rien et ne publie aucune page. La mise en production nécessite tests, configuration de l'identité administrateur et du fournisseur, validation de la politique de conservation et revue conformité/sécurité.
