# Application Android (APK)

Application Capacitor qui ouvre le site https://webgark.github.io/al-montazah/ (même Supabase, mêmes comptes).

- Construite automatiquement par GitHub Actions (`.github/workflows/apk.yml`) à chaque modification de ce dossier, ou à la main (Actions → « APK Android » → Run workflow).
- Le fichier est publié dans Releases : https://github.com/webgark/al-montazah/releases/latest/download/al-montazah.apk
- Signature : le secret `ANDROID_CLE` (`motdepasse:keystore en base64`) garde la même clé d'une version à l'autre, l'APK s'installe donc par-dessus l'ancien. Sans ce secret, rien n'est publié ; une pull request construit seulement un APK d'essai.
- Rappels de « À faire » : plugin `@capacitor/local-notifications`, programmés sur le téléphone (ils arrivent même application fermée).
- Identifiant : `ma.mizania.app` depuis le renommage (avant : `ma.almontazah.app`). La clé de l'ancien APK n'a pas été conservée, il ne peut donc pas être remplacé : Mizania s'installe à côté, puis on supprime l'ancienne application.
