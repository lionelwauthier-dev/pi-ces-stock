# Interface collaborative 2.0-test

L'interface servie sur / par l'API est distincte de index.html, qui reste la démonstration GitHub Pages locale. Elle utilise des comptes individuels et le stock SQLite partagé. Aucun stock n'est écrit dans localStorage. La création, la modification, l'import, les mouvements, les comptages et la suppression sont des commandes serveur. Les photos et QR sont conservés dans le même modèle. Le nom authentifié apparaît dans l'historique et l'export.

Actualisation toutes les cinq secondes lorsque l'application est visible et qu'aucune fenêtre de saisie n'est ouverte. Les commandes exigent une révision du stock ; en cas de conflit, fermer les fenêtres, actualiser et vérifier avant de recommencer. Aucun changement hors connexion. Les dates/heures des mouvements sont déterminées par le serveur. L'export JSON administrateur est disponible ; restauration, sauvegardes complètes, gestion graphique des comptes et migration restent à développer.

Démarrage local Docker selon server/DOCKER.md, puis accéder à http://127.0.0.1:18080 depuis la machine hôte, ou au moyen d'un tunnel SSH local. Aucun port public. Les comptes de test sont créés par la commande locale de l'API. Pour le smartphone, HTTPS dédié requis. Ne pas utiliser de données réelles tant que les tests d'intégration, la sécurité, les sauvegardes et la restauration n'ont pas été validés.

Tests à effectuer : authentification et déconnexion, droits, création et photo, deux sessions concurrentes, mouvements et comptage, import, scanner et QR sur PC/iPhone, coupure réseau, expiration de session, export et sauvegarde. Les bibliothèques de scan et Excel restent chargées depuis les CDN configurés, sous réserve de connexion. À auto-héberger avant exploitation définitive.

## Version 2.1-test — comptes

Onglet Utilisateurs réservé aux administrateurs : création, modification du nom et du rôle, activation/désactivation, réinitialisation du mot de passe d'un autre compte. Aucun compte n'est supprimé. Les identifiants sont immuables pour conserver la traçabilité. Les changements de rôle, nom, statut ou mot de passe révoquent les sessions concernées. L'administrateur ne peut pas se désactiver ou se rétrograder lui-même. Chaque utilisateur peut changer son propre mot de passe dans Sauvegardes > Mon compte, avec son mot de passe actuel ; il doit ensuite se reconnecter. Les actions de gestion sont journalisées sans secrets. Tests HTTP ajoutés, à exécuter sur Node/Docker avant mise à jour. Pas de changement de schéma SQLite ; sauvegarder la base avant toute installation.
