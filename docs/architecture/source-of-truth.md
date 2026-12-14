# Source de vérité et architecture multi-plateforme

## Décision

Le dépôt GitHub `rahh11-sys/forfaitsmobileboxfr` devient le référentiel technique central de Forfait Mobile Box. Il contient et versionne :

- la configuration globale du projet ;
- le code partagé et le générateur du site ;
- les contenus éditoriaux exportés dans `content/site-content.json` ;
- les migrations de base de données ;
- les règles de sécurité et de confidentialité ;
- les configurations et procédures de publication pour chaque plateforme ;
- les tests et la documentation d'exploitation.

La configuration globale est définie dans `config/project.json`. Les paramètres propres à une plateforme restent dans des fichiers dédiés, sans dupliquer les règles métier.

## Rôle de WordPress.com

WordPress.com est la première plateforme publique et la fondation éditoriale à exploiter. Le contenu validé dans le dépôt doit y être publié en premier via l'API de contenu WordPress.com, après vérification de l'authentification et de la compatibilité de chaque type de contenu.

Le site existant `https://forfaitsmobileboxfr.wordpress.com` doit rester en place. Aucune suppression, migration, remplacement de thème ou changement de domaine n'est autorisé dans ce projet.

Le site est actuellement sur la plateforme WordPress.com « Simple ». Le code serveur personnalisé et l'installation de plugins ne doivent donc pas être considérés comme disponibles. Les fonctions dynamiques seront hébergées par Cloudflare et appelées depuis WordPress par un lien ou un mode d'intégration explicitement compatible avec WordPress.com Simple.

## Rôle de Netlify

Netlify est une version indépendante construite depuis le même dépôt GitHub. Elle utilise le générateur partagé et sa propre URL canonique. Les appels API sont relayés vers le Worker Cloudflare, sans stocker de données prospects dans Netlify.

## Rôle de Cloudflare

Cloudflare héberge le moteur dynamique, les API, la base D1 et l'espace d'administration privé. Les pages éditoriales statiques peuvent être générées depuis le même contenu versionné.

## Règles de cohérence

1. Aucun code métier ou réglage global ne doit être modifié séparément sur les trois plateformes.
2. Toute modification partagée commence dans une branche GitHub et passe par une Pull Request.
3. Les contenus destinés à WordPress sont préparés et validés dans GitHub, puis publiés sur WordPress en premier.
4. Netlify et Cloudflare sont construits depuis le même commit validé, avec leurs propres URL canoniques.
5. Les trois versions restent indépendantes au niveau de l'hébergement ; aucune migration de WordPress n'est effectuée.
6. Aucun secret, jeton, adresse de prospect ou donnée personnelle réelle ne doit être commité.
7. Une publication en production exige une validation explicite de la version, des tests et de l'ordre de déploiement.

## Limites WordPress.com Simple

La plateforme WordPress.com Simple ne permet pas de supposer qu'un plugin personnalisé, du PHP ou une API serveur propre au site peut être installé. La première intégration doit utiliser les fonctions de contenu prises en charge et le service Cloudflare externe pour le diagnostic et l'administration. Aucun achat ou changement de formule n'est requis par la conception retenue.


## Intégration du diagnostic dans WordPress : contrainte vérifiée

Le support WordPress.com a confirmé le 14 décembre 2026 que le site est actuellement sur le plan Gratuit et que le bloc HTML personnalisé supprime les éléments `iframe` à l'enregistrement. Le bloc « Contenu embarqué » ne prend en charge que les fournisseurs compatibles avec WordPress.com ; il ne permet pas de supposer qu'une application Cloudflare personnalisée sera intégrable.

En conséquence :

- ne pas remplacer le diagnostic intégré demandé par un lien qui redirige vers un autre site ;
- ne pas ajouter un iframe qui serait supprimé par WordPress.com ;
- garder l'application et les API dans GitHub/Cloudflare, mais ne déclarer l'intégration WordPress achevée qu'après validation d'un mécanisme d'intégration réellement pris en charge ;
- aucun achat, changement de formule ou migration sans accord explicite ;
- tant que cette contrainte subsiste, la page WordPress reste un brouillon informatif et ne doit pas prétendre proposer un test opérationnel.
