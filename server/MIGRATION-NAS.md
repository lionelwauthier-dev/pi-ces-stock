# Migration et copie NAS — 2.3-test

## Migration vers une installation neuve

Utiliser seulement une sauvegarde complète SQLite de confiance, créée par Pièces Stock. Télécharger la sauvegarde et conserver son empreinte SHA-256 provenant de la source (en-tête X-Backup-SHA256 ou fichier .sha256 côté serveur). Ne jamais publier les données ou les hashes des mots de passe dans GitHub. Garder la source disponible jusqu'à vérification de la cible. Sur le nouveau serveur Linux/Docker, préparer un dossier indépendant et vérifier que le projet Compose, le volume, le port et l'origine HTTPS sont distincts et corrects. Ne pas initialiser de compte sur la cible. Exemple technique à adapter :

    sudo docker compose -p pieces-stock-migration-test build api
    sudo docker compose -p pieces-stock-migration-test run --rm --no-deps -v /CHEMIN/PRIVE/sauvegarde.sqlite:/import.sqlite:ro api node server/app.cjs import-backup /import.sqlite EMPREINTE_SHA256

Le fichier doit être lisible par l'utilisateur non-root du conteneur. Il doit être autonome, sans WAL. L'import vérifie l'empreinte et la cohérence, puis transfère en une transaction stock, photos, mouvements, comptes, statuts et journaux. Refus de toute base déjà initialisée avec comptes ou données. Les sessions ne sont pas importées. Démarrer seulement après succès et validation réseau. Vérifier connexion, QR, historique, photos, quantités et comptes. Le magasin peut préférer une base vierge si les données sources sont fictives.

## NAS — non activé par défaut

Prérequis : accord du responsable informatique, serveur et NAS indépendants, montage CIFS/SMB ou NFS autorisé, dossier dédié et accès restreint, GnuPG, clé publique de chiffrement dédiée dont l'empreinte complète a été vérifiée. La clé privée de récupération et sa copie protégée restent hors serveur source et hors NAS. Ne pas ouvrir de port public ni partager le compte Tailscale personnel. Aucun identifiant NAS dans GitHub.

Le script server/copy-nas.sh se lance manuellement depuis le dossier Compose, avec droits Docker autorisés (sudo -n). Configurer PIECES_NAS_MOUNT, PIECES_NAS_SUBDIR et PIECES_GPG_RECIPIENT dans l'environnement de l'opérateur. Le montage doit être réel, le sous-dossier doit exister et contenir .pieces-stock-nas avec exactement PIECES-STOCK-NAS-V1. Utiliser un dossier et une clé dédiés, une seule tâche d'écriture. Le script vérifie les empreintes des sauvegardes locales, chiffre avec GPG vers la clé publique, vérifie les empreintes des copies et ne supprime aucune génération distante. En cas de copie partielle ou d'échec, faire vérifier le fichier par l'opérateur avant correction. Les empreintes des fichiers chiffrés ne remplacent pas un essai de déchiffrement sur la machine de récupération. Ne pas perdre la clé privée. Protéger le stockage de travail temporaire, les permissions et l'espace du NAS.

Le statut de la dernière exécution apparaît dans Sauvegardes. Une erreur avant le lancement effectif ou une impossibilité d'accéder au conteneur peut empêcher l'écriture du statut. Après validation du matériel, tester la copie, le déchiffrement et la migration isolée, puis planifier une tâche à 02:30 Europe/Brussels avec un compte technique dédié. La rétention locale n'efface pas les copies NAS : configurer une politique distincte après accord. Aucun montage ni planificateur installé par cette version.

L'import externe est volontairement une opération technique hors navigateur, réservée à une base vierge. Aucun téléversement SQLite arbitraire dans le serveur actif.
