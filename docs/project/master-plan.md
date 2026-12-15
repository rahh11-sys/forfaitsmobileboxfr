# Plan directeur du projet Forfait Mobile Box

Dernière consolidation : 14 décembre 2026.

## 1. Objectif produit

Forfait Mobile Box est un comparateur et guide indépendant en français, consacré aux forfaits mobiles et aux offres Internet disponibles en France métropolitaine. Le projet doit aider le visiteur à comprendre les différences entre les offres et, lorsqu'il le souhaite, à demander une comparaison ou à être recontacté.

Le produit comporte trois fonctions complémentaires :
- un média éditorial fiable, structuré pour le référencement naturel ;
- un comparateur pédagogique qui explique les critères et les limites des données ;
- un diagnostic progressif mobile / fibre / box 4G-5G qui améliore les suggestions au fil des réponses.

Le diagnostic reste utilisable sans compte. Il ne doit pas promettre une certitude de réception intérieure ni une éligibilité commerciale garantie.

## 2. Référentiel et plateformes

Le dépôt `rahh11-sys/forfaitsmobileboxfr` est la source de vérité pour le code partagé, la configuration globale, les contenus versionnés, les migrations, les tests et les procédures.

| Plateforme | Rôle | Ordre | État de référence |
|---|---|---:|---|
| WordPress.com | Site éditorial de référence, conservé en place | 1 | Site existant ; intégration du diagnostic interactif bloquée par les restrictions du plan observé |
| Netlify | Copie indépendante du site statique | 2 | Configuration de build présente ; branchement et dernier déploiement à vérifier |
| Cloudflare Workers + D1 | API, diagnostic dynamique et administration privée | 3 | Code et migrations préparés ; capacité D1, secrets, Access et déploiement à valider |

Les plateformes sont des versions indépendantes, pas des redirections ni une migration de WordPress. Une même version Git validée sert de base aux publications, mais chaque plateforme conserve son hébergement, son URL et ses réglages propres.

## 3. Expérience visiteur

### 3.1 Parcours éditorial
- Accueil présentant clairement le comparateur et les guides.
- Rubriques forfaits mobiles, box fibre, box 4G/5G, comparatifs opérateurs et conseils.
- Pages d'offres datées et vérifiées, avec source officielle, conditions, frais et limites.
- Articles de méthode et de transparence : sources, date de mise à jour, critères, rémunération éventuelle et indépendance éditoriale.
- Liens d'action clairs vers les formulaires et le diagnostic.

### 3.2 Diagnostic progressif
1. Choix du service : mobile, fibre, box 4G ou box 5G.
2. Besoin principal et usages.
3. Budget, priorité et préférences d'opérateurs.
4. Localisation utile au diagnostic ; adresse complète seulement lorsque nécessaire et avec information/consentement adaptés.
5. Comparaison expliquée, limites et prochaine étape.

Les réponses de diagnostic restent en mémoire temporaire du navigateur tant que le visiteur ne soumet pas volontairement une demande. Le diagnostic ne doit pas créer silencieusement un prospect.

### 3.3 Restitution
Chaque résultat doit distinguer :
- couverture théorique ;
- mesures de qualité observées ;
- éligibilité commerciale confirmée par un opérateur ;
- retours communautaires et signalements.

Afficher la date, la zone géographique, la technologie, le nombre d'observations et le niveau de confiance quand ils sont disponibles. Si les données sont insuffisantes, afficher « Données insuffisantes ». Ne pas extrapoler une donnée communale en certitude à l'adresse.

## 4. Sources et moteur de données

Les sources externes sont appelées côté serveur. Le navigateur du visiteur ne doit appeler que les routes Forfait Mobile Box. Les fournisseurs techniques ne doivent pas apparaître comme des outils ou marques dans le parcours client ; leurs noms et méthodes peuvent figurer dans les articles et rubriques officielles « Sources » et « Méthodologie ».

Les imports ARCEP préparés concernent la couverture théorique 4G métropolitaine T2 2026 et les mesures QoS résidentielles. Les données ne sont pas encore importées dans D1. Le workflow d'import doit rester désactivé jusqu'à validation de capacité, sauvegarde, test D1 jetable et approbation explicite.

Les données 5G ne doivent pas être déduites des couches 4G. L'éligibilité fibre/box doit être vérifiée auprès des sources ou opérateurs adaptés, avec indication de la date et de la portée.

## 5. Données prospects et confidentialité

- Aucune inscription n'est nécessaire pour le diagnostic.
- Aucune adresse de diagnostic n'est conservée par défaut.
- L'adresse du diagnostic n'est pas réutilisée silencieusement dans une demande de prospect.
- Les demandes soumises sont séparées du simple diagnostic.
- Le téléphone reste facultatif.
- Les cases de consentement sont décochées par défaut.
- Le traitement nécessaire à la réponse, le marketing facultatif et la transmission future à un partenaire sont des choix distincts.
- Aucun transfert partenaire par défaut ; les partenaires ne pourront être utilisés qu'après consentement séparé et information appropriée.
- Les demandes sont gérées en interne pendant la première phase.
- Pas de suppression automatique tant qu'une politique de conservation n'a pas été approuvée.
- Pas de données personnelles, exports ou secrets dans GitHub, Netlify ou les journaux.

Les anciennes tables D1 susceptibles de contenir des données en clair doivent être préservées et auditées avant toute migration. Ne pas supprimer ni modifier ces tables dans le cadre de la préparation du comparateur.

## 6. Administration et sécurité

Cible de sécurité :
- tableau de bord privé derrière Cloudflare Access, refus par défaut, identité administratrice explicitement autorisée et MFA ;
- chiffrement applicatif AES-256-GCM avant stockage D1, versionnement des clés ;
- clé HMAC distincte pour l'index de recherche ;
- secrets exclusivement dans Cloudflare Secrets ;
- validation stricte des entrées, contrôle d'origine/CSRF, limitation de débit, taille de requête ;
- CSP et en-têtes de sécurité ;
- aucun PII dans les logs ni dans les événements d'audit ;
- exports CSV UTF-8 BOM, séparateur point-virgule, accès administrateur seulement ;
- sauvegardes et procédure de restauration testées.

L'application Worker pouvant déchiffrer les données, ne pas présenter ce dispositif comme un chiffrement de bout en bout strict.

## 7. Contenu et SEO

Priorités éditoriales initiales :
- Quel forfait mobile choisir en 2027 ?
- Les meilleurs forfaits mobiles sans engagement.
- Orange, SFR, Free ou Bouygues : quel opérateur choisir ?
- Fibre ou box 5G : quelle solution choisir ?
- Comment payer moins cher son abonnement Internet ?
- Les frais cachés des forfaits mobiles : ce qu'il faut vérifier.

Chaque page doit disposer d'une intention de recherche, d'un titre et d'une structure Hn cohérents, d'une réponse utile dès le début, de comparaisons vérifiables, de liens internes, d'une date de mise à jour et de sources. Les prix et promotions ne sont publiés qu'après vérification et doivent porter une date de contrôle. Les données structurées ne doivent refléter que le contenu réellement visible et vérifié.

## 8. Phases de réalisation

### Phase A — Fondation GitHub
- source de vérité, configuration globale, architecture, conventions ;
- génération statique reproductible ;
- tests unitaires et contrôles CI ;
- documentation des plateformes, sécurité et exploitation.

### Phase B — Données et moteur
- validation des imports et du modèle de données ;
- préflight complet, découpage, sommes de contrôle et rapport de capacité ;
- confirmation du plan D1 et de l'espace réellement disponible ;
- sauvegarde, base D1 jetable, import pilote et validation ;
- moteur de comparaison avec provenance, granularité et limites.

### Phase C — Parcours et formulaires
- diagnostic progressif et accessible ;
- séparation diagnostic / demande de contact ;
- consentements explicites et registre sécurisé ;
- espace administrateur privé, exports et journal d'audit.

### Phase D — Contenu et SEO
- inventaire des pages existantes ;
- harmonisation des modèles éditoriaux et liens internes ;
- publication WordPress en premier après validation ;
- alignement des versions Netlify et Cloudflare.

### Phase E — Exploitation
- surveillance des erreurs et quotas ;
- vérification périodique des prix, sources et données ;
- sauvegardes/restauration ;
- procédure d'incident, mise à jour et retour arrière.

## 9. Conditions de mise en production

Aucune publication ou opération de production n'est considérée autorisée par le présent document. Avant chaque mise en production, il faut :
1. une Pull Request relue et des tests verts ;
2. une validation de compatibilité propre à la plateforme ;
3. une vérification des secrets et permissions ;
4. une sauvegarde et un plan de retour arrière pour toute donnée ;
5. une approbation explicite de la version et de l'action de production.

## 10. État réel au moment de cette consolidation

- PR #7 a été fusionnée : architecture de base et source GitHub centralisée.
- PR #8 est une préparation en brouillon, non fusionnée ; elle ajoute le préflight SQLite local et le découpage des imports ARCEP.
- Le workflow de préparation de la branche PR #8 a réussi : 8 427 751 lignes, 87 morceaux, 0 identifiant en doublon, intégrité SQLite « ok », taille SQLite locale 1 975 431 168 octets.
- Le workflow lancé sur `main` (run 49409349648) était encore en cours lors de la dernière vérification.
- Aucun import D1, aucune migration distante, aucun déploiement, aucun transfert partenaire et aucune activation de collecte en production n'ont été effectués par cette préparation.
- L'intégration du diagnostic interactif à WordPress.com est bloquée sur le plan observé ; ne pas la remplacer par une redirection ou un iframe non pris en charge.
- Le branchement réel de Netlify et Workers Builds, les secrets, Cloudflare Access et les déploiements doivent encore être vérifiés.

Ce document est le plan de référence pour les prochains travaux. Il décrit l'état et les critères d'achèvement ; il ne déclare pas terminées les fonctions encore bloquées ou non testées.
