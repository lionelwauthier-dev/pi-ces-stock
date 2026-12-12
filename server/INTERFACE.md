# Interface collaborative 2.0-test

L'interface servie sur / par l'API est distincte de index.html, qui reste la démonstration GitHub Pages locale. Elle utilise des comptes individuels et le stock SQLite partagé. Aucun stock n'est écrit dans localStorage. La création, la modification, l'import, les mouvements, les comptages et la suppression sont des commandes serveur. Les photos et QR sont conservés dans le même modèle. Le nom authentifié apparaît dans l'historique et l'export.

Actualisation toutes les cinq secondes lorsque l'application est visible et qu'aucune fenêtre de saisie n'est ouverte. Les commandes exigent une révision du stock ; en cas de conflit, fermer les fenêtres, actualiser et vérifier avant de recommencer. Aucun changement hors connexion. Les dates/heures des mouvements sont déterminées par le serveur. L'export JSON administrateur est disponible ; restauration, sauvegardes complètes, gestion graphique des comptes et migration restent à développer.

Démarrage local Docker selon server/DOCKER.md, puis accéder à http://127.0.0.1:18080 depuis la machine hôte, ou au moyen d'un tunnel SSH local. Aucun port public. Les comptes de test sont créés par la commande locale de l'API. Pour le smartphone, HTTPS dédié requis. Ne pas utiliser de données réelles tant que les tests d'intégration, la sécurité, les sauvegardes et la restauration n'ont pas été validés.

Tests à effectuer : authentification et déconnexion, droits, création et photo, deux sessions concurrentes, mouvements et comptage, import, scanner et QR sur PC/iPhone, coupure réseau, expiration de session, export et sauvegarde. Les bibliothèques de scan et Excel restent chargées depuis les CDN configurés, sous réserve de connexion. À auto-héberger avant exploitation définitive.

## Version 2.1-test — comptes

Onglet Utilisateurs réservé aux administrateurs : création, modification du nom et du rôle, activation/désactivation, réinitialisation du mot de passe d'un autre compte. Aucun compte n'est supprimé. Les identifiants sont immuables pour conserver la traçabilité. Les changements de rôle, nom, statut ou mot de passe révoquent les sessions concernées. L'administrateur ne peut pas se désactiver ou se rétrograder lui-même. Chaque utilisateur peut changer son propre mot de passe dans Sauvegardes > Mon compte, avec son mot de passe actuel ; il doit ensuite se reconnecter. Les actions de gestion sont journalisées sans secrets. Tests HTTP ajoutés, à exécuter sur Node/Docker avant mise à jour. Pas de changement de schéma SQLite ; sauvegarder la base avant toute installation.


## Version 2.2-test — sauvegardes

Sauvegardes SQLite complètes vérifiées, empreinte SHA-256, volume Docker distinct /backups. Quotidienne à 02:00 Europe/Brussels (vérification chaque minute, rattrapage si l'API est redémarrée après 02:00 le même jour) ; conservation 30 jours, une mensuelle au premier jour disponible de chaque mois, conservation 12 mois. Les manuelles et copies avant restauration sont gardées 30 jours. Pas de sauvegarde automatique si aucun administrateur n'existe. Une panne du serveur peut détruire les deux volumes : télécharger une copie vers un support protégé, hors serveur ; destination automatique à définir. Aucun mot de passe en clair, mais les hashes restent sensibles. Ne pas déposer les sauvegardes dans GitHub ou dans un dossier public. La restauration graphique sélectionne uniquement une sauvegarde locale vérifiée, exige le mot de passe actuel également valable dans la sauvegarde et RESTAURER, crée une sauvegarde de sécurité, restaure dans une transaction et invalide toutes les sessions. Le téléchargement est utilisable pour préparer une migration ; l'import d'un fichier externe et la procédure de récupération sur un hôte neuf restent à développer/tester. Aucun changement de schéma SQLite. Le test ajouté doit passer sur Docker avant installation. 


## Version 2.3-test

Migration de confiance vers une base neuve via la commande import-backup et vérification SHA-256 (voir MIGRATION-NAS.md). Suivi de la dernière vérification des sauvegardes locales et de la dernière copie NAS dans l'interface. Script NAS à configurer et tester avec le matériel réel ; aucun montage ni planification activés par défaut. Les mouvements en conflit proposent une actualisation directe du stock dans leur formulaire sans rejouer automatiquement l'opération. Les autres formulaires conservent la procédure de fermeture et actualisation. Tests Node/Docker à exécuter avant déploiement.


## Version 2.4-test

Bibliothèques du navigateur préparées localement (versions figées), sans CDN à l'exécution ; le code applicatif est servi séparément et la CSP interdit les scripts inline. Confirmation d'actualisation en vert si le stock suffit. Connexions limitées à six tentatives par identifiant sur 15 minutes et soixante tentatives globales (y compris les réussites) ; une réussite remet à zéro le compteur de l'identifiant. Aucun en-tête X-Forwarded-For n'est utilisé pour les décisions. Voir INSTALLATION-2.4.md pour préparation, validation et migration isolée. Aucun changement de schéma SQLite. Le NAS reste à configurer et tester.


## Version 2.5-test — préparation des commandes

Stock cible facultatif, strictement supérieur au seuil (plafond 1 milliard). Pour une ancienne fiche ou une cible vide, utiliser seuil + 1, plafonné à la quantité maximale. Pas de migration destructive : les anciennes fiches et sauvegardes sans cible restent lisibles. Le stock cible peut être importé et exporté. Dans Stock > À commander > Préparer les commandes, les fournisseurs sont regroupés et sélectionnables ; suggestions et quantités modifiables (0 exclut la référence), montants HTVA et prix manquants. Export XLSX avec colonnes ajustées, filtres, références en texte, formules et totaux par fournisseur. Brouillon temporaire dans la fenêtre, non enregistré, non partagé et non envoyé ; aucun mouvement de stock, aucune gestion des commandes déjà envoyées. Vérifier la révision du stock avant export, refuser un brouillon obsolète. Le stock est augmenté seulement via une entrée à réception. Vérification QR plus visible et message d'import sans erreur en vert. Dix tests Docker à exécuter avant déploiement, puis recette PC/iPhone. Les bibliothèques de la version 2.4 sont réutilisées. Une ancienne version ne doit pas servir à modifier les cibles après leur introduction ; conserver une sauvegarde et l'image précédentes pour un éventuel retour contrôlé. Le NAS et l'installation définitive restent à valider.


## Correctif 2.5.1-test — impression QR

Le PNG d'impression est préparé et décodé avant d'activer le bouton Imprimer. L'image reste disponible jusqu'à la fermeture de l'étiquette, sans effacement au retour de l'aperçu. Le support hors écran est repositionné en impression à 60 × 40 mm. Test de contrôle d'état ajouté : onze tests Docker à exécuter. Vérifier également l'aperçu Chrome et le scan d'une étiquette papier à l'échelle 100 % ; désactiver les en-têtes et pieds de page dans les options du navigateur. Aucun changement de données, droits ni stock.


## Version 2.6-test — catalogue A4 pour farde

Stock > Catalogue A4 : sélection des références dans la liste filtrée (recherche et filtre du stock), tri par marque, catégorie, emplacement ou désignation, photos facultatives, 4 ou 6 fiches par feuille. Les QR encodent exactement le même identifiant stable que les étiquettes 60 × 40, sans prix ni quantités. Impression A4 portrait, marge gauche de 22 mm via page CSS nommée, échelle 100 %, en-têtes/pieds du navigateur désactivés. Maximum 120 références par impression pour limiter la mémoire et le nombre de pages ; filtrer par marque ou emplacement pour les gros catalogues. Les textes exceptionnellement longs sont abrégés. Préparer les images et les décoder avant d'activer Imprimer, conserver jusqu'à fermeture du dialogue ; modifier la sélection invalide l'aperçu. Aucun changement de données, droits, API, étiquette individuelle ou dépendance. Treize tests Docker à exécuter. Tester dans Chrome les deux formats, la pagination, la marge réelle (dépend des paramètres d'imprimante) et scanner une fiche imprimée. Ne pas imprimer de données de test pour le magasin.
