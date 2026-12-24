# Mizania — Suivi des dépenses du chantier

Mizania : site web (HTML, CSS, JavaScript, sans framework) pour enregistrer les dépenses, entrées et transferts de chaque portefeuille du chantier Al Montazah. Les données sont stockées dans **Supabase** (authentification + base PostgreSQL protégée par Row Level Security).

## Fonctionnalités

- **Connexion** par nom d'utilisateur et mot de passe (sans e-mail) ; chaque membre est rattaché à un portefeuille.
- **Tableau de bord** : solde de chaque portefeuille, dépenses totales et du mois, dépenses par catégorie et par mois, dernières opérations.
- **Opérations** : liste filtrable (portefeuille, type, catégorie, période, recherche), totaux, export CSV.
- **Saisie** : dépense, entrée, transfert entre portefeuilles, retrait ; choix de la catégorie par icônes.
- **Photos / justificatifs** : jusqu'à 10 photos par envoi (reçus, factures), réduites automatiquement et stockées dans un espace privé Supabase Storage (`justificatifs`).
- **À acheter** : liste partagée par projet, cachée derrière la languette à droite (glisser vers la gauche) ; un article validé descend en bas de la liste, un article supprimé disparaît (« Annuler » pendant quelques secondes). Fonctionne hors ligne.
- **À faire** : liste de tâches partagée par projet, derrière la languette à gauche (glisser vers la droite) ; table `taches`. Facultatif pour chaque tâche : date (En retard / Aujourd'hui / À venir), personne, « Urgent », répétition (✓ la remet à la date suivante), dépense à enregistrer quand c'est fait, rappel à l'heure choisie.
- **Rappels** : pour la personne chargée de la tâche, sinon son auteur. Android : programmés sur le téléphone par l'APK, à l'ouverture de l'application. iPhone : notifications envoyées par la fonction `rappels`, appelée chaque minute par `pg_cron`.
- **Interface mobile** : navigation en bas, bouton + central, opérations groupées par jour, statistiques mensuelles par catégorie.
- **Portefeuille partagé** : l'administrateur choisit les membres qui peuvent y saisir (table `wallet_membres`) ; chaque opération affiche « Par … » ; un membre ne modifie que ses propres opérations. Le portefeuille personnel de chacun reste séparé.
- **Droits** : tout membre voit l'ensemble ; un membre n'ajoute/modifie que les opérations de **son** portefeuille ; l'administrateur gère tout.
- **Administration** : création des comptes (sans e-mail de confirmation), attribution des portefeuilles, rôles, mots de passe, gestion des portefeuilles.

## Structure

```
index.html                  page unique
css/style.css               styles
js/config.js                URL et clé publique Supabase
js/app.js                   application
supabase/migrations/        schéma, import Excel, premier admin
supabase/functions/gerer-membres/   Edge Function de gestion des comptes (admin)
```

## Mise en ligne (GitHub Pages)

Settings → Pages → Source : *Deploy from a branch* → `main` / `(root)`.

## Première utilisation

1. Ouvrir le site : l'écran **Première configuration** apparaît tant qu'aucun administrateur n'existe.
2. Créer le compte administrateur, confirmer l'e-mail, puis se connecter.
3. Dans **Administration**, créer un compte pour chaque personne et lui attribuer son portefeuille.

> Dans Supabase → Authentication → URL Configuration, renseigner l'adresse du site comme *Site URL* pour que les liens de confirmation y renvoient.

## iPhone / iPad
- Dans Safari, le site affiche seulement les étapes d'installation (« Partager » → « Sur l'écran d'accueil »). L'application ne s'ouvre que depuis l'icône (`navigator.standalone`).
- Mêmes comptes, mêmes données et même bouton « Mettre à jour » que sur Android. Les exports CSV et Excel passent par la feuille de partage.
- Les autres navigateurs (ordinateur, Android) restent bloqués sur le téléchargement de l'APK.

## Hors ligne
- `sw.js` garde l'application sur le téléphone (site et APK) : elle s'ouvre sans internet.
- Les données sont gardées dans IndexedDB ; les opérations saisies sans connexion (avec photos) attendent dans une file locale et sont envoyées automatiquement au retour d'internet (colonne `cle_client` pour éviter les doublons).
