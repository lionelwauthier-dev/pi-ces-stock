# Déploiement Docker indépendant — environnement de test

Cette branche contient le socle API, pas encore l'interface collaborative.
La démonstration iPhone v1.5 et ADVIARE ne sont pas modifiées.
Ne pas effectuer d'installation sur un serveur existant avant accord et vérification de sa capacité.

## Isolation

- Projet Compose : pieces-stock-test. Volume SQLite propre au projet : stock_data.
- Image Node 24, processus non-root, système de fichiers du conteneur en lecture seule sauf volume de données et /tmp.
- Port d'exemple 18080 sur la boucle locale du serveur uniquement, distinct du port interne 8080. Vérifier qu'il est libre avant démarrage.
- Limites initiales : 512 Mio de mémoire, 0,75 CPU, 128 processus. À ajuster après mesure de la charge ; ces plafonds ne garantissent pas la capacité disponible de l'hôte.
- Aucun proxy, DNS, certificat ni pare-feu existant n'est modifié par ce fichier Compose.
- Les données réelles ne doivent pas être utilisées sur le serveur personnel ni poussées vers GitHub.

## Vérification préalable (lecture seule)

Sur le serveur Linux, avec les droits habituels :

    docker version
    docker compose version
    docker ps --format 'table {{.Names}}\t{{.Ports}}\t{{.Status}}'
    docker stats --no-stream
    free -h
    df -h
    ss -ltn

Vérifier que le port 18080 est libre et que la mémoire, le CPU et le disque ont une marge suffisante. Adapter PIECES_HOST_PORT et PIECES_ORIGIN si nécessaire.

## Construire et tester (dans un dossier distinct)

    docker compose config
    docker compose build api
    docker compose run --rm --no-deps api node --test server/test.cjs

Les tests utilisent une base SQLite en mémoire. Aucun compte réel n'est créé.

## Démarrer l'API locale, après validation

    docker compose up -d
    docker compose ps
    curl -fsS http://127.0.0.1:18080/api/health

Pour arrêter uniquement Pièces Stock : docker compose stop api.
Ne pas lancer docker compose down -v, qui supprimerait le volume de données.

## Accès réseau HTTPS

Pour une utilisation depuis un smartphone ou un autre PC, prévoir un accès HTTPS dédié et configurer PIECES_ALLOW_HTTP_LOCAL=0 et PIECES_ORIGIN avec son origine HTTPS exacte. Le proxy existant devra être configuré séparément, sans changer les routes d'ADVIARE. Ne jamais publier le port API directement sur Internet. Aucun domaine supplémentaire payant n'est nécessaire si un sous-domaine existant et un certificat approprié sont disponibles. Le choix final dépend de l'infrastructure et des autorisations.

## Transfert futur

Transférer le code et reconstruire l'image Docker sur le serveur du magasin, avec un projet et un volume dédiés. La procédure de sauvegarde cohérente SQLite, de restauration et de migration reste à développer et tester. Ne pas copier un fichier SQLite actif seul en mode WAL. En principe, commencer avec un stock vide au magasin : les données de test ne sont pas des données d'exploitation.

## À terminer avant tout usage réel

Raccordement de l'interface, création et administration sécurisées des comptes, tests d'intégration, HTTPS, sauvegardes/restaurations, test multi-utilisateurs, validation PC/iPhone. Vérifier la licence/compatibilité et la capacité du serveur du magasin avant le déploiement.
