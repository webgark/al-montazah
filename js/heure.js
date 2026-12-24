// Heure de l'application = heure affichée par le téléphone. Script classique, chargé avant app.js.
// Le Maroc est passé à GMT+0 le 20/09/2026. Sur un téléphone Android pas à jour, qui se croit encore à GMT+1,
// l'heure a été réglée à la main : son horloge interne retarde d'une heure. Le navigateur, lui, connaît la nouvelle règle
// et affiche donc une heure de moins que le téléphone. On compare à l'heure du serveur et on ajoute les heures manquantes.
(function () {
  var Vraie = Date, CLE = "mz_decalage", HEURE = 36e5;
  var decalage = Number(localStorage.getItem(CLE)) || 0;   // gardé pour l'ouverture sans internet
  // Seules les heures entières comptent : quelques minutes d'écart restent celles du téléphone.
  // Hors GMT+0, l'heure affichée est déjà celle du téléphone : rien à corriger.
  function valable(ms) { return new Vraie().getTimezoneOffset() === 0 ? Math.round(ms / HEURE) * HEURE || 0 : 0; }
  decalage = valable(decalage);

  window.Date = new Proxy(Vraie, {
    construct: function (cible, args, nouveau) {
      return Reflect.construct(cible, args.length ? args : [Vraie.now() + decalage], nouveau === window.Date ? cible : nouveau);
    },
    get: function (cible, cle) { return cle === "now" ? maintenant : Reflect.get(cible, cle); }
  });
  function maintenant() { return Vraie.now() + decalage; }

  window.mzHeure = {
    connue: localStorage.getItem(CLE) !== null,
    // Heure du serveur reçue : renvoie vrai si l'heure de l'application change
    regler: function (serveur) {
      if (!isFinite(serveur)) return false;
      var d = valable(serveur - Vraie.now());
      var change = d !== decalage;
      decalage = d;
      this.connue = true;
      localStorage.setItem(CLE, String(d));
      return change;
    },
    // Instant réel → instant de l'horloge du téléphone (les alarmes Android suivent cette horloge)
    pourTelephone: function (instant) { return new Vraie(Vraie.parse(instant) - decalage); }
  };
})();
