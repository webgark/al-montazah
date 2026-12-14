# Application Android (APK autonome)

L'APK contient toute l'application (index.html, css, js + la bibliothèque Supabase intégrée) et parle directement à Supabase : aucun site n'est nécessaire.

- Construit par GitHub Actions (`.github/workflows/apk.yml`) à chaque modification de l'application, publié dans Releases :
  https://github.com/webgark/al-montazah/releases/latest/download/al-montazah.apk
- Mises à jour : l'application lit `version.json` sur GitHub ; si une version plus récente existe, le bouton « Télécharger » ouvre le nouvel APK.
- Publier une nouvelle version : `python3 outils/nouvelle_version.py`, puis commit + push.
- Signature : secrets `ANDROID_KEYSTORE_B64` et `ANDROID_KEYSTORE_PASSWORD` (même clé pour toutes les versions, pour installer par-dessus). Sans eux, une clé temporaire est utilisée.
