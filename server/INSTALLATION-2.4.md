# Pièces Stock 2.4-test — préparation et installation

## Préparer les bibliothèques
Depuis le dossier Git du projet, en tant qu'opérateur autorisé. La première préparation nécessite un accès HTTPS aux registres npm et SheetJS. Les versions sont figées : qrcode-generator 1.4.4, html5-qrcode 2.3.8, jsQR 1.4.0, SheetJS CE 0.20.3 (tarball officiel). Aucun script npm de cycle de vie n'est exécuté. Les fichiers d'origine et leurs notices sont conservés. Le manifeste SHA-256 est établi à partir de la première récupération, pas une signature indépendante de l'éditeur. Archiver le dossier server/vendor et son manifeste et package-lock pour un déploiement reproductible ; ne jamais y mettre de données de stock. Une préparation existante est vérifiée et réutilisée sans téléchargement. En cas d'échec de téléchargement ou de vérification, arrêter et diagnostiquer ; ne pas contourner les contrôles.

    sudo docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/src" -w /src node:24-bookworm-slim node server/vendor.cjs prepare
    sudo docker compose build api
    sudo docker compose run --rm --no-deps api node --test server/test.cjs

Les scripts sont embarqués dans l'image Docker. Le navigateur n'utilise plus de CDN ; la connexion au serveur reste nécessaire. La démonstration publique index.html sur main reste distincte.

## Migration de récupération indépendante
Utiliser uniquement une sauvegarde de confiance provenant de Pièces Stock, dont l'empreinte a été obtenue auprès du serveur source. La sauvegarde contenant les comptes reste privée. Avec l'image 2.4 construite, l'opérateur peut tester une récupération dans un conteneur sans réseau externe ni accès aux volumes réels, en passant la copie vérifiée sur stdin :

    sudo docker run --rm -i --network none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m,mode=1777 pieces-stock-test-api:latest node server/test-migration.cjs EMPREINTE_SHA256 < /CHEMIN/PRIVE/sauvegarde.sqlite

Ce test crée un fichier SQLite neuf, importe les données dans une transaction, ferme/réouvre la base, compare le stock, l'historique, les comptes et les journaux, vérifie l'absence de sessions et le refus d'un nouvel import, puis vérifie la santé HTTP locale. Les données temporaires sont supprimées. Les tests d'authentification avec un compte fictif et les tests physiques PC/iPhone restent nécessaires. Le test ne remplace pas un exercice de récupération depuis le NAS.

## Préparer le magasin
Ne pas utiliser les données ni comptes fictifs sur le magasin définitif. Avec le responsable informatique : valider l'hôte Linux/Docker, le port interne libre, le projet/volumes Compose distincts, HTTPS et les droits des postes et téléphones. Utiliser une origine exacte configurée dans .env, PIECES_ALLOW_HTTP_LOCAL=0 pour HTTPS ; ne pas ouvrir de port public pour la base ou l'API. Créer le premier compte admin via la commande create-user admin LOGIN NOM en transmettant le mot de passe sur stdin, sans l'inscrire dans l'historique des commandes. Créer les comptes individuels depuis l'interface et importer le stock Excel. Tester le scanner/QR sur les vrais appareils et l'impression papier, effectuer une sauvegarde, une restauration sur installation isolée et activer la copie NAS avec le responsable informatique (MIGRATION-NAS.md). Conserver la clé privée de récupération séparément. Prévoir la maintenance Ubuntu/Docker et le suivi des mises à jour des bibliothèques. La configuration NAS, le TLS définitif et la recette métier dépendent de l'infrastructure du magasin.

Les limites de connexion sont par identifiant et globales pour ne pas dépendre de l'adresse du reverse proxy ; un abus peut temporairement bloquer les connexions (15 minutes). Les sessions déjà ouvertes ne sont pas concernées. Ne pas désactiver les limites en cas de problème. La taille et la charge du serveur devront être recontrôlées avant exploitation réelle.

Correctif de préparation : qrcode-generator 1.4.4 ne fournit pas de fichier LICENSE séparé dans son paquet npm. Le texte MIT original de l'auteur (blob Git 150770c0fc2994865ccdbef6662735cc083e780d) est inclus dans les notices après vérification de la version, de la licence déclarée et de l'en-tête du fichier. Les autres contrôles restent inchangés.
