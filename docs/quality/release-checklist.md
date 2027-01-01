# Liste de contrôle qualité et de publication

Cette liste est le passage obligatoire entre une préparation GitHub et une publication sur une plateforme.

## A. Dépôt et code
- [ ] Pull Request ciblée, description et périmètre documentés.
- [ ] Aucun secret, jeton, donnée de prospect ou export contenant des PII dans les commits.
- [ ] Tests unitaires et contrôles statiques réussis.
- [ ] Build statique WordPress/Netlify/Cloudflare vérifié.
- [ ] Routes et réponses API testées, y compris erreurs et données insuffisantes.
- [ ] Vérification des dépendances et versions.
- [ ] Changelog et documentation d'exploitation mis à jour.

## B. Contenu et SEO
- [ ] Exactitude des prix, dates, frais, conditions et sources.
- [ ] Sources officielles et méthodologie accessibles depuis les pages éditoriales.
- [ ] Titres, méta descriptions, URL, canonical, H1/H2, liens internes.
- [ ] Images optimisées, texte alternatif et droits d'utilisation vérifiés.
- [ ] Données structurées cohérentes avec le contenu visible.
- [ ] Formulaires, consentements, mentions légales et confidentialité vérifiés.
- [ ] Aucun article ou composant ne promet une disponibilité ou une performance non vérifiée.

## C. Données et diagnostic
- [ ] Provenance, date, territoire, granularité et licence enregistrés.
- [ ] Couverture théorique, QoS, éligibilité commerciale et retours communautaires séparés.
- [ ] Échantillons download/upload distincts.
- [ ] Résultat « données insuffisantes » testé.
- [ ] Aucun appel tiers direct depuis le navigateur.
- [ ] Adresse et coordonnées non persistées par défaut.
- [ ] Import testé sur un environnement jetable et capacité D1 validée.

## D. Prospects et sécurité
- [ ] Consentements indépendants, facultatifs décochés par défaut.
- [ ] Téléphone facultatif.
- [ ] Demande de contact et marketing séparés.
- [ ] Transmission partenaire désactivée sans consentement spécifique.
- [ ] Chiffrement et gestion des clés vérifiés.
- [ ] Cloudflare Access refuse par défaut et MFA vérifiée.
- [ ] Journaux sans PII, limitation de débit, CSRF/origin et CSP vérifiés.
- [ ] Sauvegarde/restauration et procédure d'incident testées.
- [ ] Politique de conservation validée avant toute purge automatique.

## E. Publication par plateforme
1. WordPress : valider la compatibilité réelle du plan et des blocs ; préserver les pages existantes ; publier uniquement après accord.
2. Netlify : vérifier la branche Git, les variables et la preview ; comparer le commit et les routes ; publier après accord.
3. Cloudflare : vérifier le Worker, les secrets, Access, D1, les sauvegardes et les migrations ; publier après accord.
4. Vérifier chaque URL publique, formulaires, pages, liens, accessibilité et métriques après publication.

## F. Retour arrière
- Identifier le commit et l'artefact précédents.
- Sauvegarder avant toute modification de données.
- Définir qui peut déclencher le rollback et comment.
- Ne pas annuler une migration D1 en supprimant des tables ou des données ; prévoir une restauration testée.
- Consigner le résultat de chaque publication.

## Statuts à employer
- **Préparé** : code ou documentation dans GitHub, pas nécessairement intégré.
- **Validé en CI** : tests automatiques passés.
- **Testé en préproduction** : parcours testé sur une cible non-production.
- **Publié** : version confirmée accessible sur l'URL publique.
- **Bloqué** : dépendance, autorisation ou capacité manquante.

Ne jamais qualifier une fonction de « terminée » sur la seule base d'un build réussi.
