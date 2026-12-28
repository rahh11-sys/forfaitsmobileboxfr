# Staging — proxy du site public Netlify

Cette branche prépare un raccordement réversible. Elle ne doit pas être fusionnée ni déployée sur le Worker de production avant validation explicite.

## Comportement

- Les routes API existantes continuent d'être traitées avant le proxy : `/api/health`, `/api/leads`, diagnostics et exports admin.
- `/admin` et `/diagnostic` restent servis par le Worker actuel.
- Les requêtes publiques GET/HEAD sont relayées vers l'origine Netlify uniquement si les deux variables suivantes sont définies :
  - `PUBLIC_SITE_PROXY_ENABLED=true`
  - `PUBLIC_SITE_ORIGIN=https://forfait-mobile-box.netlify.app`
- Sans ces variables, le Worker conserve exactement le fallback `ASSETS` existant.
- L'origine est limitée à HTTPS et à un hôte `.netlify.app` sans port ni chemin afin d'éviter un proxy sortant arbitraire.\n- Seuls les en-têtes ordinaires de négociation de contenu sont transmis ; cookies, jetons Cloudflare Access, autorisations et adresses IP clientes ne sont pas relayés à Netlify.\n- Les redirections Netlify vers sa propre origine sont ramenées sur l'hôte demandé.
- Le header `X-Robots-Tag` amont est volontairement conservé. Le preview Netlify connu renvoie `noindex, nofollow` : il ne faut pas exposer cette configuration à la production avant d'avoir défini et vérifié la politique d'indexation/canonical.

## Procédure de validation isolée

1. Créer un Worker de préproduction séparé, sans route DNS de production et sans liaison à la base D1 de production.
2. Lui fournir seulement `PUBLIC_SITE_PROXY_ENABLED=true` et `PUBLIC_SITE_ORIGIN=https://forfait-mobile-box.netlify.app`.
3. Ne pas copier de secrets, de clés de chiffrement, de jetons Access, ni les bindings D1 de production.
4. Tester GET et HEAD sur `/`, une page intérieure, `/robots.txt`, `/sitemap.xml`, les CSS/JS/images, les URLs avec query string et les redirections.
5. Vérifier les canonicals, `og:url`, sitemap, robots et liens internes. Remplacer les références preview par `https://forfaitsmobilebox.com` dans la version de production.
6. Vérifier que `X-Robots-Tag: noindex, nofollow` n'est plus envoyé par la configuration de production Netlify avant d'autoriser l'indexation.
7. Tester les routes API séparément et confirmer que les flags restent `LEAD_COLLECTION_ENABLED=false`, `ADMIN_API_ENABLED=false` et `ADMIN_NOTIFICATIONS_ENABLED=false`.
8. Seulement après ces contrôles, préparer une bascule distincte avec sauvegarde et procédure de retour arrière. Aucun DNS ni Worker de production ne doit être modifié pendant ce test.

## Limites connues

- Aucun formulaire Netlify n'est déclaré sur ce projet (liste des formulaires vide) et le traitement Netlify Forms n'est pas activé.\n- La collecte côté Worker reste désactivée ; aucun formulaire ne doit être présenté comme opérationnel.
- Le proxy ne réécrit pas le HTML ni les canonicals. C'est intentionnel : une réécriture HTML générique serait fragile et pourrait altérer scripts, liens ou contenus.
- Les chemins `/admin` et `/diagnostic` sont conservés localement par le Worker. Vérifier leur cohérence avec le nouveau design avant toute mise en production.
