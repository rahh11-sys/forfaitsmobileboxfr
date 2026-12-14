# Publication contrôlée depuis GitHub

## Source commune

Le dépôt GitHub est la source versionnée du code, de la configuration globale, des migrations, des tests et du contenu préparé. Les fichiers spécifiques à chaque plateforme ne doivent contenir que les paramètres d'hébergement et de routage nécessaires.

## Ordre de publication

1. Vérifier les changements et tests dans une Pull Request.
2. Préparer et publier la version éditoriale sur WordPress.com en premier, via l'API de contenu compatible avec la plateforme Simple. Le contenu existant doit être conservé ; aucune suppression ni remplacement global.
3. Vérifier le site WordPress public, ses formulaires et les liens vers les services dynamiques.
4. Construire et publier la copie Netlify depuis le même commit GitHub validé.
5. Déployer le Worker Cloudflare et les migrations D1 seulement après contrôle des secrets, de Cloudflare Access, des sauvegardes et des tests.
6. Tester chaque plateforme séparément et vérifier qu'elles utilisent la même version de contenu et de code partagé, tout en gardant des URL canoniques distinctes.

## Garde-fous

- Les Pull Requests sont obligatoires pour le code partagé.
- Les secrets sont configurés dans les gestionnaires de secrets des plateformes, jamais dans le dépôt.
- Les déploiements de production ne sont pas déclenchés par une simple modification de contenu non revue.
- Ne jamais exécuter une migration D1 destructive ou remplacer une base existante.
- Ne jamais fusionner automatiquement une PR qui contient une modification de production non testée.
- Le site WordPress original reste actif et indépendant.
- Les sites Netlify et Cloudflare sont des copies indépendantes et non des redirections ou migrations de WordPress.
