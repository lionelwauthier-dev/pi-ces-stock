# Pièces Stock — architecture collaborative, étape 1

Branche de développement uniquement. La démonstration GitHub Pages v1.5 reste indépendante.
Ne jamais déposer de base de données, sauvegarde réelle, identifiant ou mot de passe dans le dépôt.

## Choix

- Node.js 24 LTS recommandé (module node:sqlite ; compatibilité à vérifier sur la machine cible), SQLite locale sur le disque du serveur.
- Aucun abonnement ni dépendance npm pour cette API.
- API HTTP sur 127.0.0.1 uniquement ; reverse proxy HTTPS de même origine obligatoire pour tout accès réseau. Ne pas exposer directement le port 8080.
- Sessions individuelles de 8 heures, hachage scrypt, cookie HttpOnly/SameSite Strict/Secure en HTTPS, contrôle d'origine sur les écritures, limitation des essais de connexion.
- Collaborateur : lecture, création, modification de fiche, mouvement, inventaire, import. Administrateur : mêmes droits, suppression d'une fiche à stock nul, export de sauvegarde et journal d'audit.
- Chaque mouvement conserve le tiers éventuel et l'auteur authentifié séparément.
- Transactions SQLite et révision globale obligatoire : une modification concurrente entraîne une réponse 409 et un rechargement, jamais un écrasement silencieux. Le modèle JSON dans une ligne SQLite privilégie la simplicité pour quatre utilisateurs ; à mesurer avec un inventaire volumineux.
- Quantités, doublons, erreurs d'import et sorties supérieures au stock sont contrôlés côté serveur.

## Tests

Depuis la racine du dépôt, avec Node 24 installé :

    node --test server/test.cjs

Les tests utilisent une base SQLite en mémoire et une API HTTP de test locale. Aucune donnée réelle.

## Démarrage local (développement seulement)

Définir PIECES_DB vers un fichier hors du dépôt (par défaut ~/.pieces-stock/stock.sqlite).
Créer le premier administrateur par commande locale :

    node server/app.cjs create-user admin admin-local "Administrateur"

Fournir le mot de passe via stdin (12 caractères minimum, jamais sur la ligne de commande ; utiliser une saisie masquée et un tube adapté au système). Aucun compte ou mot de passe par défaut.

Définir PIECES_ALLOW_HTTP_LOCAL=1 et PIECES_ORIGIN=http://127.0.0.1:8080 pour un test sur la machine locale, puis :

    node server/app.cjs serve

Pour le déploiement, PIECES_ALLOW_HTTP_LOCAL doit rester désactivé et PIECES_ORIGIN doit être l'origine HTTPS réelle, sans chemin. Configurer le reverse proxy, le pare-feu, les droits du compte de service et la sauvegarde hors machine.

## Routes

GET /api/health : disponibilité technique.
POST /api/login : {login,password}, cookie de session.
GET /api/me : utilisateur connecté.
POST /api/logout : fin de session.
GET /api/stock : {revision,state}, lecture authentifiée.
POST /api/commands : {expectedRevision,command}. Commandes create(part), edit(partId,part), move(partId,delta,note,who), count(partId,expectedStock,actual,note), delete(partId), import(parts).
GET /api/backup : export JSON administrateur.
GET /api/audit : 200 dernières opérations administrateur.

## Limites / prochaine étape

API de base seulement : pas encore raccordée à l'interface web, pas de synchronisation automatique côté navigateur, pas de gestion graphique des comptes, rotation des mots de passe, restauration serveur ni sauvegarde automatique. Pas de mode hors ligne collaboratif. Le raccordement devra préserver le scanner, les QR codes et les photos. Le transfert des données de démonstration ne sera pas automatique. Avant utilisation réelle : tests d'intégration, vérification des accès et de la configuration HTTPS, tests concurrents, sauvegarde/restauration éprouvées, validation sur PC et iPhone. Pour quatre personnes : un administrateur et trois collaborateurs à confirmer, aucun compte créé à ce stade.
