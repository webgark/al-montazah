# Application Android (APK)

Application Capacitor qui ouvre le site https://webgark.github.io/al-montazah/ (même Supabase, mêmes comptes).

- Construite automatiquement par GitHub Actions (`.github/workflows/apk.yml`) à chaque modification de ce dossier, ou à la main (Actions → « APK Android » → Run workflow).
- Le fichier est publié dans Releases : https://github.com/webgark/al-montazah/releases/latest/download/al-montazah.apk
- Signature : si les secrets `ANDROID_KEYSTORE_B64` et `ANDROID_KEYSTORE_PASSWORD` existent, toutes les versions sont signées avec la même clé (mises à jour par-dessus l'ancienne version). Sinon une clé temporaire est utilisée.
- Identifiant : `ma.mizania.app` depuis le renommage (avant : `ma.almontazah.app`). La clé de l'ancien APK n'a pas été conservée, il ne peut donc pas être remplacé : Mizania s'installe à côté, puis on supprime l'ancienne application.
