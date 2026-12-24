// Mizania — suivi des dépenses du chantier (HTML/CSS/JS + Supabase)
import { createClient } from "./vendor/supabase-2.120.0.mjs";
import { SUPABASE_URL, SUPABASE_KEY, DEVISE } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const BUCKET = "justificatifs";
const DOMAINE = "al-montazah.local"; // e-mail technique : <identifiant>@al-montazah.local
// "Hicham El" -> "hicham.el" (même règle que la fonction serveur)
const normaliser = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()
  .replace(/\s+/g, ".").replace(/[^a-z0-9._-]/g, "").replace(/^[._-]+|[._-]+$/g, "");
const identifiant = (m) => m?.username || m?.email || "";

// ============ État ============
const filtresVides = () => ({ wallet: "", kind: "", main: "", sous: "", du: "", au: "", q: "", photos: false });
const etat = {
  session: null, moi: null,
  portefeuilles: [], soldes: [], categories: [], operations: [], membres: [],
  photos: new Map(),            // transaction_id -> [{id, path}]
  accueilPf: "", accueilLimite: 40,
  statsPf: "", statsMois: debutMois(new Date()),
  periode: { du: "", au: "" },   // période choisie (Du … Au), partagée par Accueil et Statistiques
  filtres: filtresVides(), rechercheLimite: 60,
};
const TYPES = { depense: "Dépense", entree: "Entrée", transfert: "Transfert", retrait: "Retrait" };

// Icône + couleur de chaque catégorie principale
const STYLE_CAT = {
  "Gros œuvre": ["c-construction", "#b45309"],
  "Menuiserie & ferronnerie": ["c-aluminium", "#475569"],
  "Plomberie & assainissement": ["c-eau", "#0284c7"],
  "Électricité": ["c-electricite", "#ca8a04"],
  "Finitions": ["c-zellige", "#0f766e"],
  "Factures & administratif": ["c-factures", "#be185d"],
  "Gardien de nuit": ["c-gardien", "#3730a3"],
  "Divers": ["c-divers", "#6b7280"],
  "Terrain": ["c-terrain", "#4d7c0f"],
  "Crédit immobilier": ["c-banque", "#7c3aed"],
  // Vie quotidienne
  "Alimentation": ["c-panier", "#15803d"],
  "Transport": ["c-voiture", "#c2410c"],
  "Logement": ["c-maison", "#b45309"],
  "Téléphone & internet": ["c-telephone", "#1c5fb4"],
  "Vêtements": ["c-vetement", "#a21caf"],
  "Santé": ["c-sante", "#dc2626"],
  "Famille & enfants": ["c-famille", "#db2777"],
  "Loisirs": ["c-loisirs", "#d97706"],
  "Religion & dons": ["c-dons", "#0e7490"],
};
const PALETTE_SUPP = ["#9333ea", "#15803d", "#c2410c", "#0e7490", "#a21caf", "#4d7c0f"];
const GRADIENTS = [
  "linear-gradient(135deg,#2563eb,#1e3a8a)", "linear-gradient(135deg,#7c3aed,#4c1d95)",
  "linear-gradient(135deg,#0d9488,#115e59)", "linear-gradient(135deg,#ea580c,#9a3412)",
  "linear-gradient(135deg,#db2777,#831843)", "linear-gradient(135deg,#0b7a55,#064e3b)",
  "linear-gradient(135deg,#4f46e5,#312e81)", "linear-gradient(135deg,#475569,#1e293b)",
];

function styleCat(op) {
  if (op.pret_id) return op.kind === "entree" ? ["c-pret-retour", "#0f7d45"] : ["c-pret", "#c2410c"];
  if (op.kind === "entree") return ["c-entree", "#0f7d45"];
  if (op.kind === "transfert") return ["c-transfert", "#1c5fb4"];
  if (op.kind === "retrait") return ["c-retrait", "#9a5b00"];
  return styleMain(op.main_category);
}
// Catalogue des icônes de catégorie : [icône, couleur, nom affiché, mots-clés (fr, darija, arabe)].
// Sert à deviner l'icône d'une nouvelle catégorie et à la chercher dans le sélecteur d'icônes.
const DEVINE_CAT = [
  ["c-carburant", "#c2410c", "Carburant", "essence carburant gasoil gazoil diesel benzine mazout station بنزين ليصانص"],
  ["c-cafe", "#92400e", "Café", "cafe café qahwa 9hawi 9ahwa atay قهوة اتاي"],
  ["c-couverts", "#ea580c", "Restaurant", "restaurant resto snack repas dejeuner diner pizza tacos ماكلة_برا"],
  ["c-panier", "#15803d", "Alimentation", "alimentation aliment course epicerie souk marche supermarche nourriture makla mekla 5odra khodra legume fruit viande poisson pain حانوت ماكلة خضرة سوق لحم"],
  ["c-avion", "#0284c7", "Voyage", "voyage vacance avion hotel safar billet سفر"],
  ["c-camion", "#b45309", "Camion & livraison", "camion livraison transport_marchandise demenagement kamyou camio triporteur كاميو"],
  ["c-velo", "#0f766e", "Vélo & moto", "velo bicyclette trottinette moto scooter biclette بشكليط"],
  ["c-voiture", "#c2410c", "Voiture & transport", "transport voiture moto taxi bus tram train parking peage auto tomobil tonobil طوموبيل موطور"],
  ["c-electricite", "#ca8a04", "Électricité", "electricite lumiere daw ضو كهرباء"],
  ["c-eau", "#0284c7", "Eau", "eau lma= plomberie الما"],
  ["c-gaz", "#ea580c", "Gaz", "gaz butane bouteille bota بوطة"],
  ["c-telephone", "#1c5fb4", "Téléphone & internet", "telephone recharge internet mobile wifi abonnement fibre forfait netflix spotify youtube tilifon تليفون"],
  ["c-ordinateur", "#334155", "Informatique", "ordinateur informatique pc= laptop logiciel"],
  ["c-vetement", "#a21caf", "Vêtements", "vetement habit chaussure lbass lbas mode لباس حوايج"],
  ["c-bijou", "#9333ea", "Bijoux", "bijou bijoux or= dhab bague collier montre ذهب"],
  ["c-beaute", "#be185d", "Beauté", "coiffeur hammam beaute cosmetique parfum coiffure حجامة حمام"],
  ["c-sante", "#dc2626", "Santé", "sante medecin pharmacie docteur hopital clinique dentiste analyse radio dwa tbib medicament دوا طبيب صحة"],
  ["c-livre", "#4338ca", "Livres", "livre bibliotheque lecture roman ktab كتاب"],
  ["c-ecole", "#4f46e5", "École & études", "ecole etude formation cours universite scolaire education 9raya qraya قراية مدرسة"],
  ["c-cadeau", "#db2777", "Cadeaux & fêtes", "cadeau hdiya mariage anniversaire fete عرس هدية"],
  ["c-bebe", "#ec4899", "Bébé", "bebe biberon couche lait_bebe tfal طفل"],
  ["c-famille", "#db2777", "Famille & enfants", "famille enfant parent wlad drari عائلة ولاد"],
  ["c-sport", "#0f766e", "Sport", "sport gym foot fitness club رياضة"],
  ["c-jeux", "#7c3aed", "Jeux", "jeu jeux jouet game gaming console playstation ps4 ps5 xbox nintendo manette la3b l3ab pubg fifa لعب العاب"],
  ["c-musique", "#c026d3", "Musique", "musique concert chanson instrument mousi9a موسيقى"],
  ["c-film", "#be123c", "Cinéma & films", "cinema film serie television tele"],
  ["c-photo", "#0369a1", "Photo", "photo appareil camera photographe tswira تصويرة"],
  ["c-loisirs", "#d97706", "Loisirs", "loisir sortie divertissement plage nzaha نزاهة"],
  ["c-mosquee", "#0e7490", "Mosquée", "mosquee jame3 msjid masjid مسجد جامع"],
  ["c-dons", "#0e7490", "Religion & dons", "dons donation sadaqa sada9a zakat religion aid= omra hajj صدقة زكاة عيد"],
  ["c-animal", "#65a30d", "Animaux", "animal chat= chats chien veterinaire oiseau mouton"],
  ["c-jardin", "#4d7c0f", "Jardin & plantes", "jardin plante fleur arbre jnan arrosage جنان"],
  ["c-menage", "#0891b2", "Ménage", "menage nettoyage produit_menager lessive savon tnqiya تنقية"],
  ["c-cigarette", "#57534e", "Tabac", "tabac cigarette garo garro كارو"],
  ["c-outils", "#475569", "Outils & réparations", "reparation entretien outil bricolage garage mecanique"],
  ["c-banque", "#7c3aed", "Banque & crédit", "banque credit pret dette remboursement kridi كريدي"],
  ["c-argent", "#15803d", "Argent & épargne", "epargne salaire argent cash especes flouss فلوس"],
  ["c-factures", "#be185d", "Factures", "facture impot taxe administratif papier dossier vignette"],
  ["c-cle", "#a16207", "Location", "location louer cle"],
  ["c-meuble", "#92400e", "Meubles", "meuble canape salon lit= electromenager"],
  ["c-maison", "#b45309", "Logement", "logement loyer maison appartement kra= kira dar= كرا دار"],
  ["c-construction", "#b45309", "Construction", "construction chantier travaux ciment maconnerie batiment"],
  ["c-fer", "#57534e", "Fer & ferraille", "fer ferraille acier hdid حديد"],
  ["c-terrain", "#4d7c0f", "Terrain", "terrain ard= ارض"],
  ["c-gardien", "#3730a3", "Sécurité", "securite gardien assurance"],
  ["c-zellige", "#0f766e", "Finitions", "finition peinture zellige deco"],
  ["c-aluminium", "#475569", "Menuiserie", "menuiserie aluminium fenetre porte"],
  ["c-divers", "#6b7280", "Divers", "divers autre"],
].map(([ic, coul, nom, mots]) => [ic, coul, mots.split(" ").map((m) => m.replace(/_/g, " ").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()), nom]);
const COULEUR_ICONE = Object.fromEntries(DEVINE_CAT.map(([ic, coul]) => [ic, coul]));
function devinerStyle(texte) {
  const t = " " + String(texte || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, " ") + " ";
  const a = (m) => m.endsWith("=") ? [" " + m.slice(0, -1) + " ", " ال" + m.slice(0, -1) + " "] : [" " + m, " ال" + m];
  for (const [ic, coul, mots] of DEVINE_CAT) if (ic !== "c-divers" && mots.some((m) => a(m).some((x) => t.includes(x)))) return [ic, coul];
  return null;
}
// Icône choisie par l'administrateur pour une catégorie principale du projet courant
const iconeChoisie = (main) => {
  try { return (etat.catIcones || []).find((r) => r.main === main && (r.projet_id ?? 1) === projetCourant())?.icone || null; } catch { return null; }
};
function styleMain(main) {
  const choisie = iconeChoisie(main);
  if (choisie && COULEUR_ICONE[choisie]) return [choisie, COULEUR_ICONE[choisie]];
  if (STYLE_CAT[main]) return STYLE_CAT[main];
  let st = devinerStyle(main);
  if (!st) {
    let sous = [];
    try { sous = (etat.categories ?? []).filter((c) => c.main === main).map((c) => c.name); } catch { /* pas encore chargé */ }
    for (const n of sous) if ((st = devinerStyle(n))) break;
  }
  if (st) return st;
  let h = 0; for (const c of String(main || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ["c-divers", PALETTE_SUPP[h % PALETTE_SUPP.length]];
}
const pastille = ([ic, coul], petite = false) =>
  `<span class="pastille${petite ? " petite" : ""}" style="background:${coul}" aria-hidden="true"><svg class="ic"><use href="#${ic}"/></svg></span>`;
const icone = (id) => `<svg class="ic" aria-hidden="true"><use href="#${id}"/></svg>`;

// ============ Utilitaires ============
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const mad = (n) => `${nf.format(Number(n) || 0)} ${DEVISE}`;
const court = (n) => nf0.format(Math.round(Number(n) || 0));
const fDateHeure = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fHeure = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const fJourSem = new Intl.DateTimeFormat("fr-FR", { weekday: "long" });
const fMoisAn = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const fMoisCourt = new Intl.DateTimeFormat("fr-FR", { month: "short" });
const pfParId = (id) => etat.portefeuilles.find((w) => w.id === id);
// Nom affiché : un compte montre son portefeuille (« Hicham · CIH »)
const nomPf = (id) => {
  const w = pfParId(id);
  if (!w) return "—";
  const p = w.parent_id ? pfParId(w.parent_id) : null;
  return p ? `${p.name} · ${w.name}` : w.name;
};
// ============ Comptes d'un portefeuille (Barid, CIH, Espèce…) ============
const comptesDe = (id) => etat.portefeuilles.filter((w) => w.parent_id === id).sort((a, b) => a.name.localeCompare(b.name, "fr"));
// Le portefeuille et tous ses comptes
const famille = (id) => new Set([id, ...comptesDe(id).map((w) => w.id)]);
// L'opération/le portefeuille « id » fait-il partie de la sélection « wid » (0 = tous) ?
const dansPf = (id, wid) => !wid || id === wid || (!!id && pfParId(id)?.parent_id === wid);
const soldeDe = (id) => Number(etat.soldes.find((s) => s.id === id)?.balance || 0);
const soldeFamille = (id) => [...famille(id)].reduce((t, x) => t + soldeDe(x), 0);
// Portefeuilles principaux (sans les comptes)
const pfPrincipaux = () => etat.portefeuilles.filter((w) => !w.parent_id);
// Portefeuilles où je peux saisir : le mien et ses comptes
const mesPfs = () => (monPf() ? famille(monPf()) : new Set());
// ============ Portefeuilles partagés (plusieurs membres choisis par l'administrateur) ============
const racinePf = (id) => pfParId(id)?.parent_id || id;
const partageDe = (id) => (etat.walletMembres || []).filter((x) => x.wallet_id === racinePf(id)).map((x) => x.user_id);
const estPartage = (id) => partageDe(id).length > 0;
const mesPartages = () => new Set(etat.portefeuilles.filter((w) => partageDe(w.id).includes(etat.moi?.user_id)).map((w) => w.id));
// Où je peux saisir : mon portefeuille et ceux partagés avec moi
const pfsSaisie = () => new Set([...mesPfs(), ...mesPartages()]);
const peutSaisir = () => estAdmin() || [...pfsSaisie()].some((id) => pfParId(id)?.is_active);
const nomMembre = (uid) => { const m = (etat.membres || []).find((x) => x.user_id === uid); return m ? m.display_name || identifiant(m) : ""; };
// « Par Hicham » : seulement pour les opérations d'un portefeuille partagé
const parQui = (o) => {
  if (!estPartage(o.wallet_id) && !(o.to_wallet_id && estPartage(o.to_wallet_id))) return "";
  return o.created_by ? `Par ${nomMembre(o.created_by) || "un ancien membre"}` : "";
};
// Trie : chaque portefeuille principal suivi de ses comptes
function ordrePf(liste) {
  const ids = new Set(liste.map((w) => w.id));
  const res = [];
  for (const w of liste.filter((x) => !x.parent_id || !ids.has(x.parent_id))) {
    res.push(w);
    if (!w.parent_id) res.push(...liste.filter((c) => c.parent_id === w.id).sort((a, b) => a.name.localeCompare(b.name, "fr")));
  }
  return res;
}
const estAdmin = () => etat.moi?.role === "admin";
// Version lue dans l'adresse de ce fichier (js/app.js?v=… dans index.html) : impossible d'oublier de la changer.
const VERSION = new URL(import.meta.url).searchParams.get("v") || "dev";
const APK_URL = "https://github.com/webgark/al-montazah/releases/latest/download/al-montazah.apk";
const peutModifier = (op) => !op.enAttente && !op.pret_id && !(op.credit_id && !estAdmin()) && peutModifierBase(op);
// Dupliquer = créer une nouvelle opération : il faut pouvoir saisir quelque part
const peutDupliquer = (op) => peutSaisir() && !op.pret_id && !(op.credit_id && !estAdmin());
// Dans un portefeuille partagé, un membre ne modifie que ses propres opérations (même règle dans la base)
const peutModifierBase = (op) => estAdmin() || mesPfs().has(op.wallet_id) || (op.created_by === etat.moi?.user_id && mesPartages().has(op.wallet_id));
// ============ Projets ============
const projetCourant = () => {
  const id = Number(localStorage.getItem("mz_projet")) || 1;
  const liste = etat.projets || [];
  return liste.some((p) => p.id === id) ? id : liste[0]?.id ?? 1;
};
const THEMES_PROJET = [
  ["#0b7a55", "#0e9a6b", "#e3f4ec"], ["#1c5fb4", "#2b72cc", "#e4edf9"], ["#6d28d9", "#7c3aed", "#efe8fc"],
  ["#b45309", "#c96410", "#fbeedd"], ["#be123c", "#d61f4b", "#fce6eb"], ["#0e7490", "#1288a8", "#e0f2f6"],
];
const themeProjet = (id = projetCourant()) => {
  if (id === 1) return THEMES_PROJET[0];
  const autres = (etat.projets || []).filter((p) => p.id !== 1).map((p) => p.id).sort((a, b) => a - b);
  const i = Math.max(0, autres.indexOf(id));
  return THEMES_PROJET[1 + (i % (THEMES_PROJET.length - 1))];
};
// Apparence : auto (selon le téléphone), clair ou sombre
const themeChoisi = () => localStorage.getItem("mz_theme") || "auto";
const estSombre = () => themeChoisi() === "sombre" || (themeChoisi() === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
function appliquerTheme() {
  const c = themeChoisi();
  if (c === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = c;
  if (etat.brut) appliquerProjet();
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => appliquerTheme());
appliquerTheme();
const nomProjet = (id = projetCourant()) => (etat.projets || []).find((p) => p.id === id)?.nom ?? "Al Montazah";
// Portefeuille de l'utilisateur dans le projet affiché
function monPf() {
  const lien = (etat.projetMembres || []).find((x) => x.projet_id === projetCourant() && x.user_id === etat.moi?.user_id);
  if (lien?.wallet_id && (etat.portefeuilles || []).some((w) => w.id === lien.wallet_id)) return lien.wallet_id;
  const pf = (etat.portefeuilles || []).find((w) => w.proprietaire && w.proprietaire === etat.moi?.user_id);
  if (pf) return pf.id;
  const w = etat.moi?.wallet_id;
  return w && (etat.portefeuilles || []).some((x) => x.id === w) ? w : null;
}
const idsPf = () => etat.portefeuilles.map((w) => w.id);
// Garde toutes les données, puis n'affiche que celles du projet choisi
function filtrerProjet() {
  etat.brut = { pf: etat.portefeuilles, soldes: etat.soldes, cats: etat.categories, ops: etat.operations, credits: etat.credits, terrains: etat.terrains, echeances: etat.echeances, fin: etat.financements, prets: etat.prets || [] };
  appliquerProjet();
}
function appliquerProjet() {
  const b = etat.brut, pid = projetCourant();
  const ids = new Set(b.pf.filter((w) => (w.projet_id ?? 1) === pid).map((w) => w.id));
  etat.portefeuilles = b.pf.filter((w) => ids.has(w.id));
  etat.soldes = b.soldes.filter((s) => ids.has(s.id));
  etat.categories = b.cats.filter((c) => (c.projet_id ?? 1) === pid);
  etat.operations = b.ops.filter((o) => ids.has(o.wallet_id));
  etat.credits = b.credits.filter((c) => ids.has(c.wallet_id));
  etat.prets = b.prets.filter((p) => ids.has(p.wallet_id));
  const cids = new Set(etat.credits.map((c) => c.id));
  etat.echeances = b.echeances.filter((e) => cids.has(e.credit_id));
  etat.terrains = b.terrains.filter((x) => (x.projet_id ?? 1) === pid);
  const tids = new Set(etat.terrains.map((x) => x.id));
  etat.financements = b.fin.filter((f) => tids.has(f.terrain_id));
  const bp = document.getElementById("btn-projet");
  const [c1, c2, c3] = themeProjet();
  const r = document.documentElement.style;
  const sombre = estSombre();
  r.setProperty("--primaire", sombre ? `color-mix(in srgb, ${c1} 75%, #fff)` : c1);
  r.setProperty("--primaire-2", sombre ? `color-mix(in srgb, ${c2} 70%, #fff)` : c2);
  r.setProperty("--primaire-f", sombre ? `color-mix(in srgb, ${c1} 26%, #151b18)` : c3);
  r.setProperty("--primaire-plein", c1);
  r.setProperty("--entete", sombre ? `color-mix(in srgb, ${c1} 62%, #0b0f0d)` : c1);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", sombre ? "#0f1412" : c1);
  if (bp) {
    bp.innerHTML = `<span class="bp-av">${esc(nomProjet().slice(0, 1).toUpperCase())}</span><span class="bp-txt"><small>Projet</small><strong>${esc(nomProjet())}</strong></span><svg class="ic" aria-hidden="true"><use href="#i-chev"/></svg>`;
    bp.setAttribute("aria-label", `Projet : ${nomProjet()}. Changer de projet`);
    bp.hidden = !(estAdmin() || etat.projets.length > 1);
  }
  rendreListes();
}
function changerProjet(id) {
  localStorage.setItem("mz_projet", String(id));
  appliquerProjet();
  etat.accueilPf = monPf() ? String(monPf()) : "";
  construireNav();
  location.hash = "#/accueil";
  routeur();
}
const estSortie = (o) => o.kind === "depense" || o.kind === "retrait";
function debutMois(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function debutJour(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function cleJour(d) { return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }
function localISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function initiales(t) { return String(t || "?").trim().split(/\s+/).map((m) => m[0]).slice(0, 2).join("").toUpperCase(); }
function toast(msg, action = null, duree = 3000) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("avec-action", !!action);
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = action.libelle;
    b.addEventListener("click", () => { t.classList.remove("visible"); clearTimeout(toast._t); action.faire(); });
    t.append(b);
  }
  t.classList.add("visible");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("visible"), duree);
}
// Petite vibration de confirmation (si le téléphone le permet)
const vibrer = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* ignoré */ } };
function erreur(e) {
  console.error(e);
  const m = e?.message || String(e);
  if (/row-level security|permission denied|Unauthorized/i.test(m)) return "Action non autorisée pour votre compte.";
  if (/Invalid login credentials/i.test(m)) return "Nom d'utilisateur ou mot de passe incorrect.";
  if (/Email not confirmed/i.test(m)) return "Adresse e-mail non confirmée : ouvrez le lien reçu par e-mail.";
  if (/already been registered|already exists/i.test(m)) return "Cet identifiant est déjà utilisé.";
  return m;
}
// Montant signé vu depuis un portefeuille (ou global si walletId vide)
function signe(op, walletId) {
  const a = Number(op.amount);
  if (op.kind === "entree") return a;
  if (op.kind === "transfert") {
    if (!walletId) return 0;
    const de = dansPf(op.wallet_id, walletId), vers = dansPf(op.to_wallet_id, walletId);
    return de && vers ? 0 : vers ? a : -a;
  }
  return -a;
}
const estExclu = (id) => etat.pfExclus?.has(Number(id)) || (!!pfParId(Number(id))?.parent_id && etat.pfExclus?.has(pfParId(Number(id)).parent_id));
const totalVisible = () => etat.soldes.filter((w) => !estExclu(w.id)).reduce((s, w) => s + Number(w.balance), 0);
async function basculerExclu(id) {
  id = Number(id);
  etat.pfExclus ??= new Set();
  etat.pfExclus.has(id) ? etat.pfExclus.delete(id) : etat.pfExclus.add(id);
  const { error } = await sb.from("preferences").upsert({ user_id: etat.moi.user_id, pf_exclus: [...etat.pfExclus], updated_at: new Date().toISOString() });
  if (error) toast(erreur(error));
}
const concerne = (op, wid) => !wid || dansPf(op.wallet_id, wid) || dansPf(op.to_wallet_id, wid);

// ============ Hors ligne : stockage local (IndexedDB) ============
const estErreurReseau = (e) => !navigator.onLine || /fetch|network|load failed|timeout|ERR_INTERNET/i.test(`${e?.message || ""} ${e?.details || ""} ${e?.name || ""} ${e || ""}`);
let dbLocale;
function ouvrirDb() {
  dbLocale ??= new Promise((res, rej) => {
    const r = indexedDB.open("al-montazah", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("cache"); r.result.createObjectStore("file", { keyPath: "cle" }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbLocale;
}
async function stock(nom, mode, action) {
  const db = await ouvrirDb();
  return new Promise((res, rej) => {
    const t = db.transaction(nom, mode); const req = action(t.objectStore(nom));
    t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
const cacheLire = (k) => stock("cache", "readonly", (o) => o.get(k)).catch(() => undefined);
const cacheEcrire = (k, v) => stock("cache", "readwrite", (o) => o.put(v, k)).catch((e) => console.warn(e));
const fileLister = () => stock("file", "readonly", (o) => o.getAll()).then((l) => (l || []).sort((a, b) => a.cree - b.cree)).catch(() => []);
const fileAjouter = (item) => stock("file", "readwrite", (o) => o.put(item));
const fileRetirer = (cle) => stock("file", "readwrite", (o) => o.delete(cle));

// Session gardée par Supabase dans le téléphone (utile quand le jeton ne peut pas être rafraîchi hors ligne)
function sessionLocale() {
  try {
    const cle = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
    const s = JSON.parse(localStorage.getItem(cle) || "null");
    return s?.user ? s : null;
  } catch { return null; }
}

// Ajoute les opérations en attente à l'affichage (et corrige les soldes)
async function appliquerFile() {
  const file = await fileLister();
  etat.file = file;
  const attente = file.map((it) => ({ ...it.ligne, id: `f-${it.cle}`, enAttente: true, created_by: etat.moi?.user_id, erreurSync: it.erreur || null }));
  if (!attente.length) return;
  etat.operations = [...attente, ...etat.operations].sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  etat.soldes = etat.soldes.map((w) => ({ ...w, balance: Number(w.balance) + attente.filter((o) => concerne(o, w.id)).reduce((t, o) => t + signe(o, w.id), 0) }));
  attente.forEach((o) => {
    if (o.kind === "depense" && o.main_category && !etat.categories.some((c) => c.main === o.main_category && c.name === o.category))
      etat.categories.push({ main: o.main_category, name: o.category });
  });
}

function majEtatSync() {
  let b = $("#etat-sync");
  if (!b) { b = document.createElement("div"); b.id = "etat-sync"; b.setAttribute("role", "status"); $(".barre-app")?.after(b); }
  const n = etat.file?.length || 0;
  const horsLigne = !navigator.onLine || etat.horsLigne;
  const pl = (k) => `${k} opération${k > 1 ? "s" : ""}`;
  let txt = "";
  if (horsLigne) txt = `Hors ligne${n ? ` · ${pl(n)} en attente d'envoi` : " · données enregistrées sur le téléphone"}`;
  else if (etat.syncEnCours) txt = `Envoi de ${pl(n)}…`;
  else if (n && etat.reconnexion) txt = `${pl(n)} en attente · reconnectez-vous pour envoyer`;
  else if (n) txt = `${pl(n)} en attente d'envoi`;
  b.hidden = !txt;
  b.className = horsLigne ? "hors-ligne" : "attente";
  b.innerHTML = txt ? `<span class="point" aria-hidden="true"></span>${esc(txt)}${!horsLigne && n && !etat.syncEnCours ? `<button type="button" class="btn btn-petit" id="btn-sync">${etat.reconnexion ? "Se connecter" : "Envoyer"}</button>` : ""}` : "";
  $("#btn-sync", b)?.addEventListener("click", () => synchroniser(true));
}

// Envoie les opérations saisies hors ligne
async function synchroniser(manuel = false) {
  if (etat.syncEnCours || !etat.moi || !navigator.onLine) return;
  const file = await fileLister();
  if (!file.length) return;
  const { data: sess } = await sb.auth.getSession();
  if (!sess?.session) { etat.reconnexion = true; majEtatSync(); if (manuel) afficherAuth(); return; }
  etat.reconnexion = false;
  etat.syncEnCours = true; majEtatSync();
  let ok = 0, echec = 0;
  try {
    for (const it of file) {
      let id;
      const ins = await sb.from("transactions").insert({ ...it.ligne, cle_client: it.cle }).select("id").single();
      if (ins.error) {
        if (ins.error.code === "23505") {
          const deja = await sb.from("transactions").select("id").eq("cle_client", it.cle).maybeSingle();
          id = deja.data?.id;
        }
        if (!id) {
          if (estErreurReseau(ins.error)) break;
          echec++; it.erreur = erreur(ins.error); await fileAjouter(it); continue;
        }
      } else id = ins.data.id;
      if (it.nouvelleCat) await sb.from("categories").insert({ projet_id: 1, ...it.nouvelleCat });
      for (const ph of it.photos || []) {
        const path = `${id}/${crypto.randomUUID()}.${ph.ext}`;
        const up = await sb.storage.from(BUCKET).upload(path, ph.blob, { contentType: ph.type, upsert: false });
        if (!up.error) await sb.from("transaction_photos").insert({ transaction_id: id, path });
      }
      await fileRetirer(it.cle);
      ok++;
    }
  } catch (e) { console.warn(e); }
  etat.syncEnCours = false;
  if (ok) toast(`${ok} opération${ok > 1 ? "s" : ""} envoyée${ok > 1 ? "s" : ""}`);
  if (echec) toast(`${echec} opération(s) refusée(s) : touchez-les pour voir l'erreur`);
  await rafraichir();
}
window.addEventListener("online", () => { etat.horsLigne = false; majEtatSync(); synchroniser(); actualiserListes(); });
window.addEventListener("offline", () => { etat.horsLigne = true; majEtatSync(); });
setInterval(() => { if (etat.file?.length) synchroniser(); }, 60 * 1000);

// Empreinte (PBKDF2) du dernier compte connecté, pour pouvoir entrer sans internet
async function empreinte(email, mdp, sel) {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(mdp), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(`${sel}:${email}`), iterations: 150000 }, cle, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function retenirConnexion(email, mdp, user) {
  try {
    const sel = crypto.randomUUID();
    localStorage.setItem("mz_hl", JSON.stringify({ email, uid: user.id, sel, h: await empreinte(email, mdp, sel) }));
  } catch (e) { console.warn(e); }
}
async function connexionHorsLigne(email, mdp) {
  try {
    const m = JSON.parse(localStorage.getItem("mz_hl") || "null");
    if (!m || m.email !== email || (await empreinte(email, mdp, m.sel)) !== m.h) return null;
    if (!(await cacheLire(`moi-${m.uid}`))) return null;
    return { user: { id: m.uid, email }, horsLigne: true };
  } catch { return null; }
}

// ============ Authentification ============
// Le site n'est pas utilisable dans un navigateur : seulement dans l'application Android,
// ou sur iPhone / iPad depuis l'icône de l'écran d'accueil.
// (iPadOS se présente comme un Mac : on le reconnaît à son écran tactile)
const estIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const estAppIOS = estIOS && navigator.standalone === true;
if (estIOS) {
  document.documentElement.classList.add("ios");
  // Empêche Safari de zoomer tout seul quand on touche un petit champ (le zoom avec deux doigts reste possible)
  $('meta[name="viewport"]').content += ", maximum-scale=1";
}
function estApplication() {
  if (estIOS) return estAppIOS;
  const natif = !!window.Capacitor?.isNativePlatform?.() || /; wv\)/.test(navigator.userAgent);
  if (natif) localStorage.setItem("mz_apk", "1");
  return natif || localStorage.getItem("mz_apk") === "1";
}
function afficherInstallationIOS() {
  // L'icône garde l'adresse affichée : on retire le ?v= laissé par une mise à jour
  if (new URLSearchParams(location.search).get("v") === VERSION) history.replaceState(null, "", location.pathname);
  const ua = navigator.userAgent;
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|FBAN|FBAV|Instagram/.test(ua);
  const partager = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 6.5 12 3l4 3.5M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"/></svg>`;
  document.body.innerHTML = `
    <section class="auth"><div class="auth-carte">
      <div class="marque"><span class="logo" aria-hidden="true"></span><div><strong>Mizania</strong><small>Suivi des dépenses du chantier</small></div></div>
      <div><h1 style="font-size:1.25rem">Installer l'application sur ${/iPhone|iPod/.test(ua) ? "l'iPhone" : "l'iPad"}</h1>
      <p class="aide">L'application s'ouvre ensuite depuis son icône, comme les autres.</p></div>
      ${safari ? "" : `<div class="ios-safari"><p><strong>Ouvrez d'abord cette page dans Safari.</strong> Copiez le lien, puis collez-le dans la barre d'adresse de Safari.</p>
        <button class="btn" type="button" id="ios-copier">Copier le lien</button></div>`}
      <ol class="ios-etapes">
        <li><span>Touchez <strong>Partager</strong> ${partager}<small>Si vous ne le voyez pas, touchez d'abord le bouton <strong>•••</strong> de Safari.</small></span></li>
        <li><span>Choisissez <strong>Sur l'écran d'accueil</strong><small>Faites défiler la liste vers le bas pour le trouver.</small></span></li>
        <li><span>Laissez <strong>Ouvrir comme app web</strong> activé (si affiché), puis touchez <strong>Ajouter</strong></span></li>
        <li><span>Ouvrez <strong>Mizania</strong> depuis l'écran d'accueil et connectez-vous</span></li>
      </ol>
    </div></section>`;
  $("#ios-copier")?.addEventListener("click", async (e) => {
    const b = e.currentTarget, lien = location.origin + location.pathname;
    try { await navigator.clipboard.writeText(lien); b.textContent = "Lien copié"; } catch { b.outerHTML = `<p class="ios-lien">${esc(lien)}</p>`; }
  });
}
function afficherSeulementApk() {
  document.body.innerHTML = `
    <section class="auth"><div class="auth-carte" style="text-align:center;align-items:center">
      <div class="marque"><span class="logo" aria-hidden="true"></span><div style="text-align:left"><strong>Mizania</strong><small>Suivi des dépenses du chantier</small></div></div>
      <h1 style="font-size:1.25rem">Disponible uniquement dans l'application Android</h1>
      <p class="aide">Téléchargez l'application, installez-la puis connectez-vous avec votre nom d'utilisateur et votre mot de passe.</p>
      <a class="btn btn-principal btn-large" href="${APK_URL}" style="width:100%;text-decoration:none">Télécharger l'application</a>
      <p class="aide">Si le téléphone le demande, autorisez l'installation depuis des « sources inconnues ».</p>
    </div></section>`;
}

// L'écran « Ouverture de l'application… » reste jusqu'à ce qu'il y ait quelque chose à montrer
const finChargement = () => $("#chargement")?.remove();
// Réseau très lent : on n'attend pas sans fin (« timeout » est traité comme une panne de connexion)
const avecDelai = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
async function demarrer() {
  if (!estApplication()) { estIOS ? afficherInstallationIOS() : afficherSeulementApk(); return; }
  $("#lien-apk")?.remove();
  let data = { session: null }, errSession = null;
  try { const r = await avecDelai(sb.auth.getSession(), 8000); data = r.data; errSession = r.error; } catch (e) { errSession = e; }
  etat.session = data?.session || ((!navigator.onLine || (errSession && estErreurReseau(errSession))) ? sessionLocale() : null);
  sb.auth.onAuthStateChange((_e, s) => {
    const avant = etat.session?.user?.id;
    if (!s && etat.session && (!navigator.onLine || etat.horsLigne) && etat.moi) return; // hors ligne : on garde la session locale
    etat.session = s;
    // Différer : ne pas appeler Supabase à l'intérieur du callback
    if (s?.user?.id !== avant || (s && $("#app").hidden)) setTimeout(() => (s ? entrer() : afficherAuth()), 0);
  });
  etat.session ? entrer() : afficherAuth();
}

async function afficherAuth() {
  $("#app").hidden = true;
  $("#ecran-auth").hidden = false;
  finChargement();
  const { data: existe } = await sb.rpc("mz_admin_exists");
  $("#form-premier").hidden = existe !== false;
  $("#form-connexion").hidden = existe === false;
}

$("#form-connexion").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, msg = $(".msg", f), btn = $("button", f);
  msg.textContent = ""; btn.disabled = true;
  const saisie = f.email.value.trim();
  const email = saisie.includes("@") ? saisie : `${normaliser(saisie)}@${DOMAINE}`;
  const mdp = f.password.value;
  let res;
  try { res = await sb.auth.signInWithPassword({ email, password: mdp }); } catch (err) { res = { error: err }; }
  btn.disabled = false;
  if (!res.error) { if (res.data?.user) retenirConnexion(email, mdp, res.data.user); return; }
  if (estErreurReseau(res.error)) {
    const s = await connexionHorsLigne(email, mdp);
    if (s) { etat.session = s; etat.horsLigne = true; entrer(); return; }
    msg.textContent = localStorage.getItem("mz_hl")
      ? "Pas de connexion internet. Identifiant ou mot de passe différent du dernier compte utilisé sur ce téléphone."
      : "Pas de connexion internet. La première connexion sur ce téléphone doit se faire avec internet.";
    return;
  }
  msg.textContent = erreur(res.error);
});

$("#form-premier").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, msg = $(".msg", f), btn = $("button", f);
  msg.className = "msg"; msg.textContent = ""; btn.disabled = true;
  try {
    const { data, error } = await sb.auth.signUp({
      email: f.email.value.trim(), password: f.password.value,
      options: { emailRedirectTo: location.origin + location.pathname, data: { nom: f.nom.value.trim() } },
    });
    if (error) throw error;
    localStorage.setItem("mz_nom_admin", f.nom.value.trim());
    if (!data.session) {
      msg.className = "msg ok";
      msg.textContent = "Compte créé. Ouvrez le lien de confirmation reçu par e-mail, puis connectez-vous ci-dessous.";
      $("#form-connexion").hidden = false;
    }
  } catch (err) { msg.textContent = erreur(err); }
  btn.disabled = false;
});

// À l'ouverture, demarrer() et Supabase (onAuthStateChange) demandent tous les deux d'entrer : une seule entrée à la fois
let entree = null;
function entrer() {
  const uid = etat.session.user.id;
  if (entree?.uid === uid) return entree.p;
  const p = ouvrirSession(uid).finally(() => { if (entree?.p === p) entree = null; });
  entree = { uid, p };
  return p;
}
// Affiche tout de suite les données gardées sur le téléphone, en attendant celles du serveur
async function apercuLocal(uid) {
  const [moi, snap] = await Promise.all([cacheLire(`moi-${uid}`), cacheLire(`donnees-${uid}`)]);
  if (!moi || !snap || etat.session?.user?.id !== uid) return false;
  etat.moi = moi;
  etat.accueilPf = moi.wallet_id ? String(moi.wallet_id) : "";
  restaurer(snap);
  await appliquerFile();
  filtrerProjet();
  construireNav();
  $("#sous-titre").textContent = sousTitre();
  $("#ecran-auth").hidden = true;
  $("#app").hidden = false;
  routeur();
  finChargement();
  return true;
}
async function ouvrirSession(uid) {
  const apercu = await apercuLocal(uid).catch((e) => { console.warn(e); return false; });
  const rep = await avecDelai(sb.from("members").select("*").eq("user_id", uid).maybeSingle(), 8000).catch((error) => ({ data: null, error }));
  let moi = rep.data;
  if (rep.error && estErreurReseau(rep.error)) { moi = await cacheLire(`moi-${uid}`); etat.horsLigne = true; }
  else if (moi) cacheEcrire(`moi-${uid}`, moi);
  if (!moi && !rep.error) {
    const { data: existe } = await sb.rpc("mz_admin_exists");
    if (existe === false) {
      const nom = localStorage.getItem("mz_nom_admin") || etat.session.user.user_metadata?.nom || null;
      await sb.rpc("mz_claim_admin", { p_name: nom });
      ({ data: moi } = await sb.from("members").select("*").eq("user_id", etat.session.user.id).maybeSingle());
    }
  }
  if (!moi && rep.error) { afficherAuth(); return; }
  if (!moi) {
    $("#app").hidden = true;
    $("#ecran-auth").hidden = false;
    finChargement();
    $("#form-premier").hidden = true;
    $("#form-connexion").hidden = false;
    $(".msg", $("#form-connexion")).textContent = "Votre compte n'est pas encore activé. Demandez à l'administrateur de vous ajouter.";
    await sb.auth.signOut();
    return;
  }
  etat.moi = moi;
  if (!apercu) {
    etat.brut = null;   // rien d'un autre compte ne doit rester affiché
    etat.accueilPf = moi.wallet_id ? String(moi.wallet_id) : "";
    construireNav();
    $("#ecran-auth").hidden = true;
    $("#app").hidden = false;
    $("#vue").innerHTML = squelette();
    finChargement();
  }
  await charger();
  // Ne pas effacer ce que la personne est déjà en train d'écrire dans la page
  if (!(apercu && document.activeElement?.matches?.("#vue input, #vue textarea, #vue select"))) routeur();
  synchroniser();
}
function squelette() {
  const b = (h, w = "100%") => `<span class="sq" style="height:${h};width:${w}"></span>`;
  return `<div class="squelette" aria-busy="true" aria-label="Chargement">
    <div class="sq-ligne">${b("40px", "22%")}${b("40px", "26%")}${b("40px", "24%")}</div>
    <div class="sq-carte">${b("14px", "40%")}${b("44px", "70%")}${b("14px", "50%")}</div>
    ${[1, 2, 3, 4, 5].map(() => `<div class="sq-op">${b("44px", "44px")}<div style="flex:1;display:grid;gap:.4rem">${b("14px", "60%")}${b("12px", "40%")}</div>${b("16px", "22%")}</div>`).join("")}
  </div>`;
}

// En-tête : le bouton « Projet » glisse sous le haut de l'écran pendant le défilement (plus de place pour les opérations)
(() => {
  let defile = false, prevu = false;
  const maj = () => {
    prevu = false;
    const d = scrollY > (defile ? 24 : 48);
    if (d !== defile) { defile = d; document.querySelector(".barre-app")?.classList.toggle("defile", d); }
  };
  addEventListener("scroll", () => { if (!prevu) { prevu = true; requestAnimationFrame(maj); } }, { passive: true });
})();

// Tirer vers le bas pour actualiser
(() => {
  let y0 = null, dy = 0, actif = false;
  const ind = document.createElement("div");
  ind.id = "tirer"; ind.setAttribute("aria-hidden", "true");
  ind.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg>';
  document.body.append(ind);
  const ouvert = () => document.querySelector("dialog[open]");
  addEventListener("touchstart", (e) => {
    if ($("#app").hidden || ouvert() || scrollY > 0 || actif) return;
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (scrollY > 0) { y0 = null; ind.style.cssText = ""; return; }
    const d = Math.min(dy * 0.5, 80);
    ind.style.transform = `translate(-50%, ${d - 50}px) rotate(${d * 4}deg)`;
    ind.style.opacity = String(Math.min(1, d / 60));
    ind.classList.toggle("pret", d >= 60);
  }, { passive: true });
  addEventListener("touchend", async () => {
    if (y0 === null) return;
    const pret = Math.min(dy * 0.5, 80) >= 60;
    y0 = null;
    if (!pret) { ind.style.cssText = ""; ind.classList.remove("pret"); return; }
    actif = true; vibrer(15);
    ind.classList.add("tourne"); ind.style.transform = "translate(-50%, 18px)"; ind.style.opacity = "1";
    try { await rafraichir(); } finally {
      actif = false; ind.classList.remove("tourne", "pret"); ind.style.cssText = "";
    }
  });
})();

// ============ Données ============
async function chargerTout(table, select, ordre) {
  const lignes = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from(table).select(select).range(de, de + 999);
    q = ordre ? q.order(ordre, { ascending: false }).order("id", { ascending: false }) : q.order("id");
    const { data, error } = await q;
    if (error) throw error;
    lignes.push(...data);
    if (data.length < 1000) break;
  }
  return lignes;
}

// Remet les données gardées sur le téléphone
function restaurer(snap) {
  etat.portefeuilles = snap.pf; etat.soldes = snap.soldes; etat.categories = snap.cats; etat.operations = snap.ops; etat.membres = snap.membres;
  etat.terrains = snap.terrains || []; etat.credits = snap.credits || []; etat.echeances = snap.echeances || []; etat.financements = snap.financements || [];
  etat.pfExclus = new Set(snap.exclus || []);
  etat.projets = snap.projets || [{ id: 1, nom: "Al Montazah" }];
  etat.projetMembres = snap.projetMembres || [];
  etat.walletMembres = snap.walletMembres || [];
  etat.prets = snap.prets || [];
  etat.catIcones = snap.catIcones || [];
  etat.photos = new Map();
  (snap.photos || []).forEach((p) => { if (!etat.photos.has(p.transaction_id)) etat.photos.set(p.transaction_id, []); etat.photos.get(p.transaction_id).push(p); });
}
let nChargement = 0, dernierChargement = null;
const charger = () => (dernierChargement = chargerDonnees(++nChargement));
// n : si un chargement plus récent est parti entre-temps, on attend son résultat au lieu d'afficher celui-ci
async function chargerDonnees(n) {
  try {
    const [pf, soldes, cats, ops, membres, photos, terr, cre, ech, fin, proj, pm, prt, ico, wm, pref] = await Promise.all([
      sb.from("wallets").select("*").order("name"),
      sb.from("wallet_balances").select("*"),
      sb.from("categories").select("*").order("main").order("name"),
      chargerTout("transactions", "*", "occurred_at"),
      sb.from("members").select("*").order("created_at"),
      chargerTout("transaction_photos", "id,transaction_id,path", null),
      sb.from("terrains").select("*").order("id"),
      sb.from("credits").select("*").order("id"),
      sb.from("credit_echeances").select("credit_id,n,date_echeance,mensualite,capital,interets,tva,assurance,capital_restant,statut").order("credit_id").order("n"),
      sb.from("terrain_financements").select("*").order("id"),
      sb.from("projets").select("*").order("id"),
      sb.from("projet_membres").select("*"),
      sb.from("prets").select("*").order("id"),
      sb.from("categorie_icones").select("projet_id,main,icone"),
      sb.from("wallet_membres").select("wallet_id,user_id"),
      sb.from("preferences").select("pf_exclus").eq("user_id", etat.moi.user_id).maybeSingle(),
    ]);
    if (n !== nChargement) return dernierChargement;
    for (const r of [pf, soldes, cats, membres]) if (r.error) throw r.error;
    // Coupure pendant le chargement : garder les données du téléphone plutôt qu'afficher des listes vides
    for (const r of [terr, cre, ech, fin, proj, pm, prt, ico, wm, pref]) if (r.error && estErreurReseau(r.error)) throw r.error;
    etat.catIcones = ico.data || [];
    etat.projetMembres = pm.data || [];
    etat.walletMembres = wm.data || [];
    etat.prets = prt.data || [];
    etat.projets = proj.data?.length ? proj.data : [{ id: 1, nom: "Al Montazah" }];
    etat.terrains = terr.data || []; etat.credits = cre.data || []; etat.echeances = ech.data || []; etat.financements = fin.data || [];
    etat.pfExclus = new Set((pref.data?.pf_exclus || []).map(Number));
    etat.portefeuilles = pf.data;
    etat.soldes = soldes.data;
    etat.categories = cats.data;
    etat.operations = ops;
    etat.membres = membres.data;
    etat.photos = new Map();
    photos.forEach((p) => { if (!etat.photos.has(p.transaction_id)) etat.photos.set(p.transaction_id, []); etat.photos.get(p.transaction_id).push(p); });
    etat.horsLigne = false;
    cacheEcrire(`donnees-${etat.moi.user_id}`, { pf: etat.portefeuilles, soldes: etat.soldes, cats: etat.categories, ops: etat.operations, membres: etat.membres, photos: photos, exclus: [...etat.pfExclus], terrains: etat.terrains, credits: etat.credits, echeances: etat.echeances, financements: etat.financements, prets: etat.prets, catIcones: etat.catIcones, projets: etat.projets, projetMembres: etat.projetMembres, walletMembres: etat.walletMembres, le: Date.now() });
    $("#sous-titre").textContent = sousTitre();
  } catch (e) {
    if (n !== nChargement) return dernierChargement;
    const snap = estErreurReseau(e) ? await cacheLire(`donnees-${etat.moi.user_id}`) : null;
    if (!snap) {
      toast(estErreurReseau(e) ? "Pas de connexion internet" : erreur(e));
      if (etat.brut) { majEtatSync(); return; }   // l'affichage actuel reste tel quel
    }
    else {
      etat.horsLigne = true;
      restaurer(snap);
      $("#sous-titre").textContent = `${etat.moi.display_name || identifiant(etat.moi)} · hors ligne`;
    }
  }
  await appliquerFile();
  filtrerProjet();
  construireNav();   // le bouton + dépend des portefeuilles, connus seulement maintenant
  majEtatSync();
  await ouvrirListesLocales();
  actualiserListes();
}

// « Sanae · Admin » : le portefeuille n'est répété que s'il porte un autre nom que la personne
function sousTitre() {
  const nom = etat.moi.display_name || identifiant(etat.moi), pf = monPf() ? nomPf(monPf()) : "";
  return [nom, pf && normaliser(pf) !== normaliser(nom) ? `Portefeuille ${pf}` : "", estAdmin() ? "Admin" : ""].filter(Boolean).join(" · ");
}

// ============ Navigation ============
const ROUTES = {
  accueil: { titre: "Accueil", ic: "i-home", vue: () => vueAccueil() },
  bord: { titre: "Tableau de bord", ic: "i-bord", vue: () => vueBord() },
  stats: { titre: "Statistiques", ic: "i-chart", vue: () => vueStats() },
  portefeuilles: { titre: "Portefeuilles", ic: "i-wallet", vue: () => vuePortefeuilles() },
  operations: { titre: "Recherche", ic: "i-search", vue: () => vueOperations() },
  categories: { titre: "Catégories", ic: "i-tags", vue: () => vueCategories() },
  credits: { titre: "Crédits", ic: "c-banque", vue: () => vueCredits() },
  prets: { titre: "Prêts accordés", ic: "c-pret", vue: () => vuePrets() },
  contributions: { titre: "Contributions", ic: "i-users", vue: () => vueContributions() },
  projets: { titre: "Projets", ic: "c-construction", vue: () => vueProjets(), admin: true },
  sauvegardes: { titre: "Sauvegardes", ic: "i-download", vue: () => vueSauvegardes(), admin: true },
  admin: { titre: "Administration", ic: "i-users", vue: () => vueAdmin(), admin: true },
  compte: { titre: "Mon compte", ic: "i-user", vue: () => vueCompte() },
  plus: { titre: "Plus", ic: "i-more", vue: () => vuePlus() },
};

function construireNav() {
  const lien = (r) => `<a href="#/${r}" data-route="${r}">${icone(ROUTES[r].ic)}<span>${ROUTES[r].titre}</span></a>`;
  $("#nav").innerHTML = ["accueil", "bord", "stats", "portefeuilles", "operations", "categories", "credits", "prets", "contributions", ...(estAdmin() ? ["projets", "admin"] : []), "compte"].map(lien).join("");
  $("#nav-bas").innerHTML = `${lien("accueil")}${lien("stats")}
    ${peutSaisir() ? `<button class="fab" type="button" data-nouvelle aria-label="Nouvelle opération">${icone("i-plus")}</button>` : "<span></span>"}
    ${lien("portefeuilles")}${lien("plus")}`;
  $$("[data-nouvelle]").forEach((b) => { b.hidden = !peutSaisir(); b.onclick = () => ouvrirEdition(); });
}

window.addEventListener("hashchange", routeur);
function routeur() {
  if (!etat.moi) return;
  let route = location.hash.replace(/^#\/?/, "").split("/")[0] || "accueil";
  if (!ROUTES[route] || (ROUTES[route].admin && !estAdmin())) route = "accueil";
  const actif = ["bord", "operations", "categories", "credits", "prets", "contributions", "projets", "sauvegardes", "admin", "compte"].includes(route) ? "plus" : route;
  $$("[data-route]").forEach((a) => {
    const courant = a.closest("#nav-bas") ? a.dataset.route === actif : a.dataset.route === route;
    courant ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  });
  $("#titre-page").textContent = ROUTES[route].titre;
  $("#barre-actions").innerHTML = "";
  ROUTES[route].vue();
  // Bouton Recherche rapide dans l'en-tête des pages principales
  if (["accueil", "bord", "stats", "portefeuilles"].includes(route)) {
    $("#barre-actions").insertAdjacentHTML("afterbegin", `<button class="btn-icone" type="button" id="btn-recherche" aria-label="Rechercher une opération" title="Rechercher (montant, note…)">${icone("i-search")}</button>`);
    $("#btn-recherche").addEventListener("click", () => { etat.focusRecherche = true; location.hash = "#/operations"; });
  }
  const v = $("#vue");
  if (etat.derniereRoute !== route) { v.classList.remove("entre"); void v.offsetWidth; v.classList.add("entre"); scrollTo({ top: 0 }); }
  etat.derniereRoute = route;
  v.focus({ preventScroll: true });
}
const rafraichir = async () => { await charger(); routeur(); };

// ============ Composants ============
function pillulesPf(courant, attr) {
  return `<div class="filtre-bar" role="group" aria-label="Filtrer par portefeuille">
    <button class="pilule" type="button" ${attr}="" aria-pressed="${!courant}">Tous</button>
    ${pfPrincipaux().filter((w) => w.is_active).map((w) => `<button class="pilule" type="button" ${attr}="${w.id}" aria-pressed="${String(w.id) === courant}">${esc(w.name)}</button>`).join("")}
  </div>`;
}

function ligneOp(o, wid) {
  const s = signe(o, wid);
  const nbPhotos = etat.photos.get(o.id)?.length || 0;
  const titre = o.pret_id ? (o.kind === "entree" ? `Remboursement de ${esc(o.category)}` : `Prêt à ${esc(o.category)}`)
    : o.kind === "transfert" ? `${esc(nomPf(o.wallet_id))} → ${esc(nomPf(o.to_wallet_id))}`
    : o.kind === "depense" ? esc(o.category && o.category !== o.main_category ? o.category : o.main_category || "Dépense")
    : o.kind === "entree" && o.category && o.main_category !== "Ajout de solde" ? esc(o.category)
    : TYPES[o.kind];
  const sous = [
    o.kind === "depense" && o.category && o.category !== o.main_category ? esc(o.main_category) : "",
    o.kind !== "transfert" ? esc(nomPf(o.wallet_id)) : "Transfert",
    parQui(o) ? `<b class="op-par">${esc(parQui(o))}</b>` : "",
    o.notes ? `<bdi>${esc(o.notes.split("\n")[0])}</bdi>` : "",
  ].filter(Boolean).join(" · ");
  const attente = o.enAttente ? `<span class="badge-attente${o.erreurSync ? " erreur" : ""}">${o.erreurSync ? "Refusée" : "En attente"}</span> ` : "";
  const classe = o.kind === "transfert" && !wid ? "neutre" : s < 0 ? "neg" : "pos";
  const txt = o.kind === "transfert" && !wid ? nf.format(o.amount) : `${s < 0 ? "−" : "+"}${nf.format(Math.abs(s))}`;
  return `<button class="op" type="button" data-op="${o.id}">
    ${pastille(styleCat(o))}
    <span class="op-txt"><strong>${titre}</strong><span>${attente}${nbPhotos ? icone("i-clip") + " " : ""}${sous}</span></span>
    <span class="op-mt num ${classe}">${txt}<small>${fHeure.format(new Date(o.occurred_at))}</small></span>
  </button>`;
}

function groupesParJour(ops, wid) {
  if (!ops.length) return `<div class="carte vide">${icone("i-list")}Aucune opération pour l'instant.</div>`;
  const w = wid ? Number(wid) : 0;
  const groupes = [];
  for (const o of ops) {
    const d = new Date(o.occurred_at), k = cleJour(d);
    let g = groupes[groupes.length - 1];
    if (!g || g.k !== k) groupes.push((g = { k, d, ops: [] }));
    g.ops.push(o);
  }
  return groupes.map((g) => {
    const sorties = g.ops.filter((o) => estSortie(o) && dansPf(o.wallet_id, w)).reduce((s, o) => s + Number(o.amount), 0);
    const entrees = g.ops.reduce((s, o) => s + (w ? Math.max(0, signe(o, w)) : o.kind === "entree" ? Number(o.amount) : 0), 0);
    return `<section class="jour">
      <div class="jour-tete">
        <span class="jour-num">${g.d.getDate()}</span>
        <span class="jour-lib"><strong>${fJourSem.format(g.d)}</strong><span>${fMoisAn.format(g.d)}</span></span>
        <span class="jour-tot num">${entrees ? `<span class="pos">+${court(entrees)}</span><br>` : ""}${sorties ? `<span class="neg">−${court(sorties)}</span>` : ""}</span>
      </div>
      ${g.ops.map((o) => ligneOp(o, w)).join("")}
    </section>`;
  }).join("");
}

// ============ Période choisie (Du … Au) ============
const fDateCourteP = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const periodeActive = () => !!(etat.periode.du || etat.periode.au);
// [début inclus, fin exclue] ; null = pas de borne
function bornesPeriodeChoisie() {
  const { du, au } = etat.periode;
  const debut = du ? new Date(`${du}T00:00`) : null;
  let fin = null;
  if (au) { fin = new Date(`${au}T00:00`); fin.setDate(fin.getDate() + 1); }
  return [debut, fin];
}
function dansPeriode(o) {
  const [debut, fin] = bornesPeriodeChoisie(), d = new Date(o.occurred_at);
  return (!debut || d >= debut) && (!fin || d < fin);
}
function libellePeriode() {
  const { du, au } = etat.periode, f = (x) => fDateCourteP.format(new Date(`${x}T12:00`));
  if (du && au) return du === au ? `Le ${f(du)}` : `Du ${f(du)} au ${f(au)}`;
  if (du) return `Depuis le ${f(du)}`;
  if (au) return `Jusqu'au ${f(au)}`;
  return "";
}
const RACCOURCIS_PERIODE = {
  mois: ["Ce mois", () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0)]; }],
  moisPrec: ["Mois dernier", () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)]; }],
  j30: ["30 derniers jours", () => { const n = new Date(), d = new Date(n); d.setDate(d.getDate() - 29); return [d, n]; }],
  annee: ["Cette année", () => { const n = new Date(); return [new Date(n.getFullYear(), 0, 1), new Date(n.getFullYear(), 11, 31)]; }],
};
// Barre fine sur une seule ligne : Du [date] au [date] [raccourcis ▾] [×]
function barrePeriode() {
  const { du, au } = etat.periode;
  const choisi = Object.entries(RACCOURCIS_PERIODE).find(([, [, f]]) => { const [a, b] = f().map(isoJour); return a === du && b === au; })?.[0] || "";
  return `<div class="periode${periodeActive() ? " active" : ""}" role="group" aria-label="Choisir une période">
    <label><span>Du</span><span class="periode-champ"><input type="date" data-periode="du" value="${esc(du)}" ${au ? `max="${esc(au)}"` : ""} aria-label="Du"${du ? "" : ' class="vide"'}>${du ? "" : '<em aria-hidden="true">début</em>'}</span></label>
    <label><span>au</span><span class="periode-champ"><input type="date" data-periode="au" value="${esc(au)}" ${du ? `min="${esc(du)}"` : ""} aria-label="Au"${au ? "" : ' class="vide"'}>${au ? "" : '<em aria-hidden="true">aujourd\'hui</em>'}</span></label>
    <label class="periode-rac" title="Périodes rapides">${icone("i-chev")}<select data-periode-rac aria-label="Périodes rapides">
      <option value="">Périodes…</option>${Object.entries(RACCOURCIS_PERIODE).map(([k, [lib]]) => `<option value="${k}" ${k === choisi ? "selected" : ""}>${lib}</option>`).join("")}
    </select></label>
    ${periodeActive() ? `<button class="periode-x" type="button" data-periode-effacer aria-label="Effacer la période" title="Effacer la période">${icone("i-x")}</button>` : ""}
  </div>`;
}
function brancherPeriode(rendre) {
  $$("[data-periode]").forEach((i) => i.addEventListener("change", () => {
    etat.periode[i.dataset.periode] = i.value;
    const p = etat.periode;
    if (p.du && p.au && p.du > p.au) [p.du, p.au] = [p.au, p.du];
    etat.accueilLimite = 40; rendre();
  }));
  $("[data-periode-effacer]")?.addEventListener("click", () => { etat.periode = { du: "", au: "" }; etat.accueilLimite = 40; rendre(); });
  $("[data-periode-rac]")?.addEventListener("change", (e) => {
    const r = RACCOURCIS_PERIODE[e.target.value];
    if (!r) return;
    const [a, z] = r[1]().map(isoJour);
    etat.periode = { du: a, au: z };
    etat.accueilLimite = 40; vibrer(8); rendre();
  });
}

function brancherOps(racine = $("#vue")) {
  $$("[data-op]", racine).forEach((b) => b.addEventListener("click", () => ouvrirDetail(/^\d+$/.test(b.dataset.op) ? Number(b.dataset.op) : b.dataset.op)));
}

// ============ Vue : Accueil ============
function vueAccueil() {
  const wid = etat.accueilPf ? Number(etat.accueilPf) : 0;
  const tousOps = etat.operations.filter((o) => concerne(o, wid));
  const periode = periodeActive();
  const ops = periode ? tousOps.filter(dansPeriode) : tousOps;
  const maintenant = new Date(), auj = debutJour(maintenant);
  const hier = new Date(auj); hier.setDate(hier.getDate() - 1);
  const semaine = new Date(auj); semaine.setDate(semaine.getDate() - ((semaine.getDay() + 6) % 7));
  const mois = debutMois(maintenant);
  const sortiesDepuis = (de, a = null) => tousOps.filter((o) => estSortie(o) && dansPf(o.wallet_id, wid))
    .filter((o) => { const d = new Date(o.occurred_at); return d >= de && (!a || d < a); })
    .reduce((s, o) => s + Number(o.amount), 0);
  const solde = wid ? soldeFamille(wid) : totalVisible();
  // Totaux affichés : la période choisie, sinon le mois en cours
  const opsResume = periode ? ops : tousOps.filter((o) => new Date(o.occurred_at) >= mois);
  const entreesResume = opsResume.reduce((s, o) => s + (wid ? Math.max(0, signe(o, wid)) : o.kind === "entree" ? Number(o.amount) : 0), 0);
  const sortiesResume = opsResume.filter((o) => estSortie(o) && dansPf(o.wallet_id, wid)).reduce((s, o) => s + Number(o.amount), 0);

  const parCat = {};
  opsResume.filter((o) => o.kind === "depense" && dansPf(o.wallet_id, wid))
    .forEach((o) => (parCat[o.main_category] = (parCat[o.main_category] || 0) + Number(o.amount)));
  const top = Object.entries(parCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxTop = top[0]?.[1] || 1;

  $("#vue").innerHTML = `
    ${pillulesPf(etat.accueilPf, "data-accpf")}
    ${barrePeriode()}
    <div class="accueil-grille">
      <div class="pile">
        <div class="tuiles" aria-label="Dépenses récentes">
          <div class="tuile"><span>Aujourd'hui</span><strong class="num">${court(sortiesDepuis(auj))}</strong></div>
          <div class="tuile"><span>Hier</span><strong class="num">${court(sortiesDepuis(hier, auj))}</strong></div>
          <div class="tuile"><span>Cette semaine</span><strong class="num">${court(sortiesDepuis(semaine))}</strong></div>
        </div>
        <div class="carte solde-principal">
          <div class="lib">${wid ? `Solde · ${esc(nomPf(wid))}` : "Solde total"}</div>
          <div class="val num">${nf.format(solde)}<small>${DEVISE}</small></div>
          <div class="det"><span>${periode ? esc(libellePeriode()) : "Ce mois"} : <strong class="pos num">+${court(entreesResume)}</strong></span><span><strong class="neg num">−${court(sortiesResume)}</strong></span></div>
          ${periode ? `<div class="det"><span>${ops.length} opération${ops.length > 1 ? "s" : ""}</span><span>Net : <strong class="num">${entreesResume - sortiesResume < 0 ? "−" : "+"}${court(Math.abs(entreesResume - sortiesResume))}</strong></span></div>` : ""}
        </div>
        <div class="pile">${periode && !ops.length ? `<div class="carte vide">${icone("i-list")}Aucune opération sur cette période.</div>` : groupesParJour(ops.slice(0, etat.accueilLimite), wid)}</div>
        ${ops.length > etat.accueilLimite ? `<button class="btn" type="button" id="plus-ops">Afficher plus (${ops.length - etat.accueilLimite} restantes)</button>` : ""}
      </div>
      <aside>
        <section class="carte">
          <div class="carte-tete"><h2>${periode ? "Sur la période" : "Ce mois-ci"}</h2><a href="#/stats">Détails</a></div>
          ${top.length ? top.map(([k, v]) => `
            <div class="cat-ligne" role="button" tabindex="0" style="cursor:pointer" data-voir-main="${esc(k)}" ${periode ? `data-du="${esc(etat.periode.du)}" data-au="${esc(etat.periode.au)}"` : ""} title="Voir les opérations">${pastille(styleMain(k), true)}<div class="corps"><div class="haut"><span>${esc(k)}</span><span class="num">${court(v)}</span></div>
            <div class="piste"><div class="rempli" style="width:${(v / maxTop) * 100}%;background:${styleMain(k)[1]}"></div></div></div></div>`).join("")
            : `<p class="aide">${periode ? "Aucune dépense sur cette période." : "Aucune dépense ce mois-ci."}</p>`}
        </section>
      </aside>
    </div>`;
  $$("[data-accpf]").forEach((b) => b.addEventListener("click", () => { etat.accueilPf = b.dataset.accpf; etat.accueilLimite = 40; vueAccueil(); }));
  $("#plus-ops")?.addEventListener("click", () => { etat.accueilLimite += 60; vueAccueil(); });
  brancherPeriode(vueAccueil);
  brancherOps();
}

// ============ Vue : Statistiques ============
function vueStats() {
  const wid = etat.statsPf ? Number(etat.statsPf) : 0;
  const m0 = etat.statsMois, m1 = new Date(m0.getFullYear(), m0.getMonth() + 1, 1), mPrec = new Date(m0.getFullYear(), m0.getMonth() - 1, 1);
  const deps = etat.operations.filter((o) => o.kind === "depense" && dansPf(o.wallet_id, wid));
  const dans = (o, a, b) => { const d = new Date(o.occurred_at); return (!a || d >= a) && (!b || d < b); };
  const somme = (liste) => liste.reduce((s, o) => s + Number(o.amount), 0);
  // Période analysée : la période choisie (Du … Au) sinon le mois affiché ; comparée à la période précédente de même durée
  const periode = periodeActive();
  const [pDebut, pFin] = periode ? bornesPeriodeChoisie() : [m0, m1];
  const precDebut = periode ? (pDebut && pFin ? new Date(pDebut - (pFin - pDebut)) : null) : mPrec;
  const nomP = periode ? "la période" : "du mois", vsP = periode ? "vs période préc." : "vs mois préc.";
  const duMois = deps.filter((o) => dans(o, pDebut, pFin)), prec = precDebut ? deps.filter((o) => dans(o, precDebut, pDebut)) : [];
  const total = somme(duMois), totalPrec = somme(prec);
  const parCat = (liste) => liste.reduce((acc, o) => ((acc[o.main_category || "Divers"] = (acc[o.main_category || "Divers"] || 0) + Number(o.amount)), acc), {});
  const cats = Object.entries(parCat(duMois)).sort((a, b) => b[1] - a[1]);
  const catsPrec = parCat(prec);
  const tousCats = Object.entries(parCat(deps)).sort((a, b) => b[1] - a[1]);
  const totalGlobal = somme(deps);

  let acc = 0;
  const segments = cats.map(([k, v]) => { const de = acc; acc += (v / (total || 1)) * 360; return `${styleMain(k)[1]} ${de}deg ${acc}deg`; });
  const fond = segments.length ? `conic-gradient(${segments.join(",")})` : "conic-gradient(#e5ebe8 0 360deg)";

  const auj = new Date();
  const moisListe = [];
  for (let i = 11; i >= 0; i--) moisListe.push(new Date(auj.getFullYear(), auj.getMonth() - i, 1));
  const valMois = moisListe.map((d) => somme(deps.filter((o) => dans(o, d, new Date(d.getFullYear(), d.getMonth() + 1, 1)))));
  const maxMois = Math.max(...valMois, 1);
  const evol = (v, p) => {
    if (periode && !precDebut) return "";
    if (!p) return v ? (periode ? "Nouveau sur la période" : "Nouveau ce mois") : "";
    const pct = Math.round(((v - p) / p) * 100);
    if (!pct) return `<span class="evol-stable">=</span> ${vsP}`;
    return `<span class="${pct > 0 ? "evol-hausse" : "evol-baisse"}">${pct > 0 ? "+" : "−"}${Math.abs(pct)} %</span> ${vsP}`;
  };

  $("#vue").innerHTML = `
    ${pillulesPf(etat.statsPf, "data-stpf")}
    ${barrePeriode()}
    ${periode ? `<div class="mois-nav"><strong class="periode-titre">${esc(libellePeriode())}</strong></div>` : `<div class="mois-nav">
      <button class="btn-icone" type="button" id="m-prec" aria-label="Mois précédent">${icone("i-chev-l")}</button>
      <strong>${fMoisAn.format(m0)}</strong>
      <button class="btn-icone" type="button" id="m-suiv" aria-label="Mois suivant" ${m1 > auj ? "disabled" : ""}>${icone("i-chev")}</button>
    </div>`}
    <div class="stats-grille">
      <section class="carte">
        <div class="donut-zone">
          <div class="donut" style="background:${fond}" role="img" aria-label="Répartition des dépenses ${nomP} par catégorie">
            <div class="donut-centre"><div><small>Dépensé</small><strong class="num">${court(total)}</strong></div></div>
          </div>
          <div>
            <p class="aide">Total ${periode ? "de la période" : "du mois"}</p>
            <p class="num total-mois">${mad(total)}</p>
            <p class="aide">${evol(total, totalPrec)}</p>
            <p class="aide" style="margin-top:.4rem">${duMois.length} dépense${duMois.length > 1 ? "s" : ""}</p>
          </div>
        </div>
        <div style="margin-top:1rem">
          ${cats.map(([k, v]) => `
            <div class="cat-ligne" role="button" tabindex="0" style="cursor:pointer" data-stat-cat="${esc(k)}" title="Voir les opérations">${pastille(styleMain(k))}
              <div class="corps">
                <div class="haut"><span>${esc(k)}</span><span class="num">${mad(v)}</span></div>
                <div class="piste"><div class="rempli" style="width:${(v / (total || 1)) * 100}%;background:${styleMain(k)[1]}"></div></div>
                <div class="bas"><span>${nf1.format((v / (total || 1)) * 100)} % ${nomP}</span><span>${evol(v, catsPrec[k] || 0)}</span></div>
              </div>
            </div>`).join("") || `<p class="vide">${icone("i-chart")}${periode ? "Aucune dépense sur cette période." : "Aucune dépense ce mois-ci."}</p>`}
        </div>
      </section>
      <div class="pile">
        <section class="carte">
          <div class="carte-tete"><h2>12 derniers mois</h2></div>
          <div class="barres-mois">
            ${moisListe.map((d, i) => `<button type="button" data-mois="${d.getFullYear()}-${d.getMonth()}" aria-pressed="${!periode && d.getTime() === m0.getTime()}" title="${fMoisAn.format(d)} : ${mad(valMois[i])}" aria-label="${fMoisAn.format(d)} : ${mad(valMois[i])}">
              <span class="b" style="height:${(valMois[i] / maxMois) * 100}%"></span><span>${fMoisCourt.format(d).replace(".", "")}</span></button>`).join("")}
          </div>
        </section>
        <section class="carte">
          <div class="carte-tete"><h2>Depuis le début</h2><span class="num" style="font-weight:800">${mad(totalGlobal)}</span></div>
          ${tousCats.map(([k, v]) => `
            <div class="cat-ligne" role="button" tabindex="0" style="cursor:pointer" data-voir-main="${esc(k)}" title="Voir les opérations">${pastille(styleMain(k), true)}<div class="corps"><div class="haut"><span>${esc(k)}</span><span class="num">${court(v)}</span></div>
            <div class="piste"><div class="rempli" style="width:${(v / (tousCats[0][1] || 1)) * 100}%;background:${styleMain(k)[1]}"></div></div></div></div>`).join("")}
        </section>
      </div>
    </div>`;
  $$("[data-stpf]").forEach((b) => b.addEventListener("click", () => { etat.statsPf = b.dataset.stpf; vueStats(); }));
  $$("[data-stat-cat]").forEach((el) => {
    const go = () => periode ? voirCategorie(el.dataset.statCat, "", etat.periode.du, etat.periode.au, etat.statsPf)
      : voirCategorie(el.dataset.statCat, "", isoJour(m0), isoJour(new Date(m1 - 864e5)), etat.statsPf);
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  $("#m-prec")?.addEventListener("click", () => { etat.statsMois = mPrec; vueStats(); });
  $("#m-suiv")?.addEventListener("click", () => { etat.statsMois = m1; vueStats(); });
  // Un clic sur une barre revient à l'affichage par mois
  $$("[data-mois]").forEach((b) => b.addEventListener("click", () => { const [a, m] = b.dataset.mois.split("-").map(Number); etat.statsMois = new Date(a, m, 1); etat.periode = { du: "", au: "" }; vueStats(); }));
  brancherPeriode(vueStats);
}

// ============ Vue : Tableau de bord du projet ============
const budgetProjet = () => { const b = Number((etat.projets || []).find((p) => p.id === projetCourant())?.budget); return b > 0 ? b : 0; };
function vueBord() {
  const periode = periodeActive();
  const deps = etat.operations.filter((o) => o.kind === "depense");
  const depsP = periode ? deps.filter(dansPeriode) : deps;
  const totalTout = somme(deps), total = somme(depsP);
  const entrees = somme(etat.operations.filter((o) => o.kind === "entree" && (!periode || dansPeriode(o))));
  // Moyenne par mois : nombre de mois couverts (période choisie, sinon depuis la 1re dépense)
  const dates = depsP.map((o) => new Date(o.occurred_at).getTime());
  let [d0, d1] = periode ? bornesPeriodeChoisie() : [null, null];
  d0 ||= dates.length ? new Date(Math.min(...dates)) : new Date();
  d1 = d1 ? new Date(d1 - 864e5) : new Date();
  const nbMois = Math.max(1, (d1.getFullYear() - d0.getFullYear()) * 12 + d1.getMonth() - d0.getMonth() + 1);

  // Budget : comparé à toutes les dépenses du projet (pas seulement la période)
  const budget = budgetProjet();
  const util = budget ? (totalTout / budget) * 100 : 0;
  const reste = budget - totalTout;
  const coulBudget = util >= 100 ? "#c62828" : util >= 80 ? "#d97706" : "var(--primaire)";
  const carteBudget = budget ? `
    <section class="carte bord-budget">
      <div class="carte-tete"><h2>Budget du projet</h2>${estAdmin() ? `<button class="btn btn-petit" type="button" id="bd-budget">${icone("i-edit")}Modifier</button>` : ""}</div>
      <div class="bord-reste"><span>${reste >= 0 ? "Reste" : "Dépassement"}</span><strong class="num ${reste >= 0 ? "" : "neg"}">${nf.format(Math.abs(reste))} <small>${DEVISE}</small></strong></div>
      <div class="piste bord-piste" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(util))}" aria-label="Budget utilisé"><div class="rempli" style="width:${Math.min(100, util)}%;background:${coulBudget}"></div></div>
      <div class="bord-ligne"><span>Dépensé <strong class="num">${court(totalTout)}</strong></span><span>Utilisé <strong style="color:${coulBudget}">${util < 10 ? nf1.format(util) : Math.round(util)} %</strong></span><span>Budget <strong class="num">${court(budget)}</strong></span></div>
    </section>`
    : estAdmin() ? `<section class="carte bord-budget bord-sans"><p class="aide">Aucun budget défini pour ${esc(nomProjet())}. Fixez-en un pour voir ce qui reste.</p><button class="btn btn-petit btn-principal" type="button" id="bd-budget">${icone("i-plus")}Définir un budget</button></section>` : "";

  // Top catégories (6 + Autres)
  const parCat = {};
  depsP.forEach((o) => (parCat[o.main_category || "Divers"] = (parCat[o.main_category || "Divers"] || 0) + Number(o.amount)));
  const cats = Object.entries(parCat).sort((a, b) => b[1] - a[1]);
  const top = cats.slice(0, 6);
  const autres = cats.slice(6).reduce((s, [, v]) => s + v, 0);
  const maxCat = top[0]?.[1] || 1;
  // Par portefeuille
  const parPf = {};
  depsP.forEach((o) => (parPf[o.wallet_id] = (parPf[o.wallet_id] || 0) + Number(o.amount)));
  const pfs = Object.entries(parPf).sort((a, b) => b[1] - a[1]);
  // Plus grosses dépenses
  const grosses = [...depsP].sort((a, b) => b.amount - a.amount).slice(0, 5);

  $("#vue").innerHTML = `
    ${barrePeriode()}
    ${carteBudget}
    <div class="tuiles" aria-label="Chiffres clés">
      <div class="tuile"><span>${periode ? "Dépensé" : "Dépensé (total)"}</span><strong class="num">${court(total)}</strong></div>
      <div class="tuile"><span>Entrées</span><strong class="num pos">${court(entrees)}</strong></div>
      <div class="tuile"><span>Moyenne / mois</span><strong class="num">${court(total / nbMois)}</strong></div>
    </div>
    <div class="stats-grille">
      <section class="carte">
        <div class="carte-tete"><h2>Top catégories</h2><span class="aide">${periode ? esc(libellePeriode()) : "Depuis le début"}</span></div>
        ${top.length ? `<div class="bord-barres">${top.map(([k, v]) => `
          <div class="bord-barre" role="button" tabindex="0" data-bd-cat="${esc(k)}" title="Voir les opérations">
            <div class="haut">${pastille(styleMain(k), true)}<span class="nom">${esc(k)}</span><span class="num">${court(v)}</span><span class="pc">${pct(v, total)} %</span></div>
            <div class="piste"><div class="rempli" style="width:${(v / maxCat) * 100}%;background:${styleMain(k)[1]}"></div></div>
          </div>`).join("")}
          ${autres ? `<div class="bord-barre"><div class="haut"><span class="nom">Autres (${cats.length - 6})</span><span class="num">${court(autres)}</span><span class="pc">${pct(autres, total)} %</span></div></div>` : ""}
        </div>` : `<p class="vide">${icone("i-chart")}${periode ? "Aucune dépense sur cette période." : "Aucune dépense pour l'instant."}</p>`}
      </section>
      <div class="pile">
        ${pfs.length > 1 ? `<section class="carte">
          <div class="carte-tete"><h2>Par portefeuille</h2></div>
          ${pfs.map(([id, v]) => `<div class="cat-ligne"><div class="corps"><div class="haut"><span>${esc(nomPf(Number(id)))}</span><span class="num">${court(v)} · ${pct(v, total)} %</span></div>
            <div class="piste"><div class="rempli" style="width:${(v / pfs[0][1]) * 100}%;background:var(--primaire)"></div></div></div></div>`).join("")}
        </section>` : ""}
        ${grosses.length ? `<section class="carte">
          <div class="carte-tete"><h2>Plus grosses dépenses</h2></div>
          ${grosses.map((o) => `<button class="op" type="button" data-op="${o.id}">${pastille(styleCat(o))}
            <span class="op-txt"><strong>${esc(o.category || o.main_category || "Dépense")}</strong><span>${fDateCourteP.format(new Date(o.occurred_at))} · ${esc(nomPf(o.wallet_id))}${o.notes ? ` · <bdi>${esc(o.notes.split("\n")[0])}</bdi>` : ""}</span></span>
            <span class="op-mt num neg">−${court(o.amount)}</span></button>`).join("")}
        </section>` : ""}
      </div>
    </div>`;
  $$("[data-bd-cat]").forEach((el) => {
    const go = () => voirCategorie(el.dataset.bdCat, "", etat.periode.du, etat.periode.au);
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
  $("#bd-budget")?.addEventListener("click", ouvrirBudget);
  brancherPeriode(vueBord);
  brancherOps();
}
function ouvrirBudget() {
  const carte = $(".bord-budget"), actuel = budgetProjet();
  carte.innerHTML = `<form id="form-budget" class="pile">
    <label class="champ">Budget de ${esc(nomProjet())} (${DEVISE})<input name="budget" inputmode="decimal" autocomplete="off" placeholder="Ex. : 1500000" value="${actuel ? ecrireMontant(actuel) : ""}"></label>
    <p class="aide">Calcul possible (ex. : 800000+250000). Laisser vide pour retirer le budget.</p>
    <div style="display:flex;gap:.5rem;justify-content:flex-end"><button class="btn btn-petit" type="button" id="bd-annuler">Annuler</button><button class="btn btn-petit btn-principal" type="submit">Enregistrer</button></div>
  </form>`;
  const f = $("#form-budget");
  f.budget.focus();
  $("#bd-annuler").addEventListener("click", vueBord);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = f.budget.value.trim(), v = t ? calculer(t) : null;
    if (t && !(v > 0)) return toast("Montant invalide");
    if (!navigator.onLine) return toast("Connexion internet nécessaire");
    const { error } = await sb.from("projets").update({ budget: v }).eq("id", projetCourant());
    if (error) return toast(erreur(error));
    toast(v ? `Budget enregistré : ${mad(v)}` : "Budget retiré");
    await rafraichir();
  });
}

// ============ Suppression d'un portefeuille vide (admin) ============
// Le portefeuille et ses comptes : aucune opération, aucun crédit, aucun prêt
const idsAvecComptes = (id) => new Set([id, ...comptesDe(id).map((c) => c.id)]);
const nbOpsPf = (id) => { const ids = idsAvecComptes(id); return etat.operations.filter((o) => ids.has(o.wallet_id) || ids.has(o.to_wallet_id)).length; };
const pfSupprimable = (id) => {
  const ids = idsAvecComptes(id);
  return !nbOpsPf(id) && !(etat.credits || []).some((c) => ids.has(c.wallet_id)) && !(etat.prets || []).some((x) => ids.has(x.wallet_id));
};
async function supprimerPf(id) {
  if (!estAdmin()) return;
  const w = pfParId(id); if (!w) return;
  const n = nbOpsPf(id);
  if (n) return toast(`Impossible : ${n} opération${n > 1 ? "s" : ""} dans « ${w.name} »`);
  if (!pfSupprimable(id)) return toast(`Impossible : un crédit ou un prêt est rattaché à « ${w.name} »`);
  if (!navigator.onLine) return toast("Connexion internet nécessaire");
  const comptes = comptesDe(id);
  const quoi = w.parent_id ? `le compte « ${nomPf(id)} »` : `le portefeuille « ${w.name} »${comptes.length ? ` et ses ${comptes.length} compte${comptes.length > 1 ? "s" : ""}` : ""}`;
  if (!confirm(`Supprimer ${quoi} ? Il ne contient aucune opération.`)) return;
  const { error } = await sb.rpc("mz_supprimer_portefeuille", { p_id: id });
  if (error) return toast(erreur(error));
  etat.pfExclus?.delete(id); comptes.forEach((c) => etat.pfExclus?.delete(c.id));
  toast(w.parent_id ? "Compte supprimé" : "Portefeuille supprimé");
  await rafraichir();
}

// ============ Partager un portefeuille (admin) ============
// Personnes dont c'est le portefeuille personnel : celui-là ne se partage pas
const proprietairesPf = (id) => etat.membres.filter((m) => (etat.projetMembres || []).some((x) => x.projet_id === projetCourant() && x.user_id === m.user_id && x.wallet_id === id) || pfParId(id)?.proprietaire === m.user_id);
function ouvrirPartage(id) {
  const w = pfParId(id);
  if (!w || !estAdmin()) return;
  const actuels = new Set(partageDe(id));
  const dansProjet = new Set(etat.projetMembres.filter((x) => x.projet_id === projetCourant()).map((x) => x.user_id));
  // L'administrateur a déjà accès à tout : inutile de le cocher
  const personnes = etat.membres.filter((m) => dansProjet.has(m.user_id) && (m.role !== "admin" || actuels.has(m.user_id)));
  let d = $("#dlg-partage");
  if (!d) {
    d = document.createElement("dialog"); d.id = "dlg-partage"; d.className = "feuille"; d.setAttribute("aria-labelledby", "part-titre"); document.body.append(d);
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  }
  d.innerHTML = `<form novalidate>
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="part-titre">Membres de «\u00a0${esc(w.name)}\u00a0»</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      ${personnes.length ? `<p class="aide">Cochez les personnes qui peuvent saisir dans ce portefeuille. Chacune modifie et supprime seulement ses propres opérations ; l'administrateur peut tout modifier.</p>
      <div class="part-liste">${personnes.map((m) => {
        const nom = m.display_name || identifiant(m);
        const perso = etat.projetMembres.find((x) => x.projet_id === projetCourant() && x.user_id === m.user_id)?.wallet_id;
        return `<label class="part-membre"><span class="av">${esc(initiales(nom))}</span><span class="part-txt"><strong>${esc(nom)}</strong><small>${perso ? `Portefeuille personnel : ${esc(nomPf(perso))}` : "Pas de portefeuille personnel"}</small></span><input type="checkbox" name="membre" value="${m.user_id}" ${actuels.has(m.user_id) ? "checked" : ""}></label>`;
      }).join("")}</div>` : `<p class="aide">Aucun autre membre dans le projet « ${esc(nomProjet())} ». Ajoutez d'abord des personnes au projet, puis revenez ici.</p>`}
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Fermer</button>
      ${personnes.length ? `<button class="btn btn-principal" type="submit">Enregistrer</button>` : `<a class="btn btn-principal" href="#/admin" data-fermer>Ajouter des membres</a>`}</div></form>`;
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  $("form", d).addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $(".msg", d), btn = $("[type=submit]", d);
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    const choisis = $$("input[name=membre]:checked", d).map((x) => x.value);
    msg.textContent = ""; btn.disabled = true;
    const { error } = await sb.rpc("mz_partager_portefeuille", { p_wallet: id, p_users: choisis });
    btn.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    d.close(); vibrer();
    toast(choisis.length ? `« ${w.name} » partagé avec ${choisis.length} membre${choisis.length > 1 ? "s" : ""}` : actuels.size ? `« ${w.name} » n'est plus partagé` : "Aucun membre choisi : portefeuille non partagé");
    await rafraichir();
  });
  d.showModal();
}

// ============ Vue : Portefeuilles ============
function vuePortefeuilles() {
  const solde = soldeFamille;
  const total = totalVisible();
  const nbExclus = pfPrincipaux().filter((w) => estExclu(w.id)).length;
  const mois = debutMois(new Date());
  const liste = pfPrincipaux().sort((a, b) => (b.id === monPf()) - (a.id === monPf()) || (b.is_active - a.is_active) || solde(b.id) - solde(a.id));
  $("#vue").innerHTML = `
    <div class="total-pf"><div class="lib">Solde total</div><div class="val num">${nf.format(total)} <small style="font-size:1rem;color:var(--doux)">${DEVISE}</small></div>
      ${nbExclus ? `<div class="aide">${nbExclus} portefeuille${nbExclus > 1 ? "s" : ""} non compté${nbExclus > 1 ? "s" : ""} dans le total</div>` : ""}</div>
    <div class="pf-grille">
      ${liste.map((w) => {
        const depMois = etat.operations.filter((o) => estSortie(o) && dansPf(o.wallet_id, w.id) && new Date(o.occurred_at) >= mois).reduce((t, o) => t + Number(o.amount), 0);
        const membres = etat.membres.filter((m) => etat.projetMembres.some((x) => x.projet_id === projetCourant() && x.user_id === m.user_id && x.wallet_id === w.id) || m.proprietaire === w.id).map((m) => m.display_name || identifiant(m).split("@")[0]);
        const partage = estPartage(w.id);
        if (partage) membres.push(...partageDe(w.id).map(nomMembre).filter((n) => n && !membres.includes(n)));
        const exclu = estExclu(w.id);
        const comptes = comptesDe(w.id);
        const prete = (etat.prets || []).filter((x) => dansPf(x.wallet_id, w.id)).reduce((t, x) => t + Math.max(0, resumePret(x).reste), 0);
        return `<div class="pf-carte ${w.is_active ? "" : "inactif"} ${exclu ? "exclu" : ""}" style="background:${GRADIENTS[w.id % GRADIENTS.length]}">
          <button class="pf-oeil" type="button" data-oeil="${w.id}" aria-pressed="${exclu}" aria-label="${exclu ? "Compter" : "Ne pas compter"} ${esc(w.name)} dans le total" title="${exclu ? "Compter dans le total" : "Ne pas compter dans le total"}">${icone(exclu ? "i-oeil-barre" : "i-oeil")}</button>
          ${estAdmin() && pfSupprimable(w.id) ? `<button class="pf-suppr" type="button" data-suppr-pf="${w.id}" aria-label="Supprimer ${esc(w.name)}" title="Supprimer ce portefeuille vide">${icone("i-trash")}</button>` : ""}
          <button class="pf-lien" type="button" data-pf="${w.id}">
          <div class="pf-haut"><span class="av">${esc(initiales(w.name))}</span><strong>${esc(w.name)}</strong>${w.id === monPf() ? '<span class="badge">Le mien</span>' : partage && w.is_active ? `<span class="badge">${mesPartages().has(w.id) ? "Partagé avec moi" : "Partagé"}</span>` : !w.is_active ? '<span class="badge">Inactif</span>' : ""}</div>
          <div><div class="pf-solde num"><span class="pf-montant">${nf.format(solde(w.id))}</span><small>${DEVISE}</small></div><div style="font-size:.8rem;opacity:.85">${exclu ? "Non compté dans le total" : comptes.length ? `Total de ${comptes.length} compte${comptes.length > 1 ? "s" : ""}` : "Solde disponible"}${prete > 0 ? ` · ${court(prete)} prêtés` : ""}</div></div>
          <div class="pf-bas"><span>Ce mois : −${court(depMois)}</span><span>${membres.length ? esc(membres.join(", ")) : "Aucun membre"}</span></div>
        </button>${comptes.length ? `<div class="pf-comptes">${[...comptes, ...(soldeDe(w.id) ? [{ id: w.id, name: "Non réparti", is_active: true }] : [])].map((c) =>
          `<button type="button" class="pf-compte ${c.is_active ? "" : "inactif"}" data-compte-pf="${c.id}"><span>${esc(c.name)}</span><strong class="num">${nf.format(soldeDe(c.id))}</strong></button>`).join("")}</div>` : ""}${estAdmin() && w.is_active && !proprietairesPf(w.id).length ? `<button class="pf-partager" type="button" data-partage="${w.id}">${icone("i-users")}${partage ? "Gérer les membres" : "Partager avec des membres"}</button>` : ""}</div>`;
      }).join("")}
    </div>
    ${estAdmin() ? `<form id="form-pf-rapide" class="carte pf-ajout">
      <label class="champ" style="flex:1">Nouveau portefeuille ou compte<input name="name" required maxlength="40" placeholder="Ex. : Caisse, CIH, Espèce" autocomplete="off"></label>
      <label class="champ" style="flex:1">Dans<select name="parent"><option value="">— Portefeuille séparé —</option><option value="partage">Portefeuille partagé entre membres</option>${pfPrincipaux().filter((w) => w.is_active).map((w) => `<option value="${w.id}">Compte de ${esc(w.name)}</option>`).join("")}</select></label>
      <button class="btn btn-principal" type="submit">${icone("i-plus")}Ajouter</button>
    </form>` : ""}`;
  $("#form-pf-rapide")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nom = e.target.name.value.trim(), parent = Number(e.target.parent.value) || null, partager = e.target.parent.value === "partage";
    if (!navigator.onLine) return toast("Connexion internet nécessaire");
    const { data: cree, error } = await sb.from("wallets").insert({ name: nom, projet_id: projetCourant(), ...(parent ? { parent_id: parent } : {}) }).select("id").single();
    if (error) return toast(error.code === "23505" ? "Ce nom existe déjà dans ce projet" : erreur(error));
    toast(parent ? `Compte « ${nom} » ajouté à ${nomPf(parent)}` : `Portefeuille « ${nom} » ajouté`); await rafraichir();
    if (partager) ouvrirPartage(cree.id);
  });
  $$("[data-oeil]").forEach((b) => b.addEventListener("click", async () => { await basculerExclu(b.dataset.oeil); vuePortefeuilles(); }));
  $$("[data-partage]").forEach((b) => b.addEventListener("click", () => ouvrirPartage(Number(b.dataset.partage))));
  $$("[data-suppr-pf]").forEach((b) => b.addEventListener("click", () => supprimerPf(Number(b.dataset.supprPf))));
  $$("[data-pf], [data-compte-pf]").forEach((b) => b.addEventListener("click", () => {
    etat.filtres = { ...filtresVides(), wallet: b.dataset.pf || b.dataset.comptePf };
    etat.rechercheLimite = 60;
    location.hash = "#/operations";
  }));
}

// ============ Vue : Sauvegardes (admin) ============
const fDateLongue = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
async function vueSauvegardes() {
  $("#vue").innerHTML = `
    <section class="carte">
      <h2>Télécharger maintenant</h2>
      <p class="aide" style="margin:.3rem 0 .8rem">Un fichier Excel avec toutes les données de tous les projets : opérations, portefeuilles, catégories, crédits, membres.</p>
      <button class="btn btn-principal btn-large" type="button" id="sv-maintenant" style="width:100%">${icone("i-download")}Télécharger la sauvegarde</button>
    </section>
    <section class="carte">
      <h2>Sauvegardes automatiques</h2>
      <p class="aide" style="margin:.3rem 0 .6rem">Une copie est faite automatiquement chaque dimanche vers 3 h du matin. Les 8 dernières sont gardées.</p>
      <div id="sv-liste" class="liste-sauv">${squelette()}</div>
    </section>`;
  $("#sv-maintenant").addEventListener("click", (e) => telechargerSauvegarde(e.currentTarget, null));
  const { data, error } = await sb.rpc("mz_liste_sauvegardes");
  const liste = $("#sv-liste");
  if (!liste) return;
  if (error) { liste.innerHTML = `<p class="aide">Liste indisponible (hors ligne ?).</p>`; return; }
  liste.innerHTML = (data ?? []).length ? data.map((x) => `
    <div class="sauv-ligne">
      <span class="ic-boite" style="background:#0e74901f;color:#0e7490">${icone("i-download")}</span>
      <span class="sauv-txt"><strong>${esc(fDateLongue.format(new Date(x.cree_le)))}</strong><span class="aide">${x.nb_operations} opérations</span></span>
      <button class="pilule" type="button" data-sauv="${x.id}" data-le="${esc(x.cree_le)}" aria-label="Télécharger la sauvegarde du ${esc(fDateLongue.format(new Date(x.cree_le)))}">Excel</button>
    </div>`).join("") : `<p class="aide">Aucune sauvegarde pour le moment.</p>`;
  $$("[data-sauv]").forEach((b) => b.addEventListener("click", () => telechargerSauvegarde(b, Number(b.dataset.sauv), b.dataset.le)));
}

// iPhone : un fichier se garde par la feuille de partage (« Enregistrer dans Fichiers », WhatsApp, Mail…).
// Renvoie "ok", "annule", "toucher" (Safari exige un nouvel appui) ou "impossible".
async function partagerFichier(blob, nom) {
  const files = [new File([blob], nom, { type: blob.type })];
  if (!navigator.canShare?.({ files })) return "impossible";
  try { await navigator.share({ files }); return "ok"; } catch (e) {
    if (e.name === "AbortError") return "annule";
    if (e.name === "NotAllowedError") return "toucher";
    console.error(e); return "impossible";
  }
}
// Sauvegardes préparées qui attendent un second appui sur leur bouton : bouton -> { blob, nom, txt }
const fichiersPrets = new WeakMap();

async function telechargerSauvegarde(bouton, id, le = null) {
  if (bouton.disabled) return;
  const pret = fichiersPrets.get(bouton);
  if (pret) {
    const res = await partagerFichier(pret.blob, pret.nom);
    if (res === "impossible") toast("Enregistrement impossible sur ce téléphone");
    if (res !== "toucher") { fichiersPrets.delete(bouton); bouton.innerHTML = pret.txt; }
    return;
  }
  let txt = bouton.innerHTML;
  bouton.disabled = true; bouton.innerHTML = "Préparation…";
  try {
    const { data, error } = id ? await sb.rpc("mz_lire_sauvegarde", { p_id: id }) : await sb.rpc("mz_donnees");
    if (error || !data) throw error || new Error("vide");
    const XLSX = await import("./vendor/xlsx-0.18.5.mjs");
    const d = new Date(le || Date.now());
    const nom = `mizania-sauvegarde-${d.toISOString().slice(0, 10)}.xlsx`;
    const octets = XLSX.write(classeurSauvegarde(XLSX, data), { bookType: "xlsx", type: "array", compression: true });
    const blob = new Blob([octets], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    if (estAppIOS) {
      const res = await partagerFichier(blob, nom);
      if (res === "toucher") {
        fichiersPrets.set(bouton, { blob, nom, txt });
        txt = "Enregistrer";
        toast("Sauvegarde prête : touchez « Enregistrer »");
      }
      if (res !== "impossible") return;
    }
    const a = document.createElement("a");
    if (estApplication()) {
      // Dans l'application, le fichier passe par le stockage puis s'ouvre dans le navigateur du téléphone
      const chemin = `exports/${nom}`;
      const up = await sb.storage.from("sauvegardes").upload(chemin, blob, { upsert: true, contentType: blob.type });
      if (up.error) throw up.error;
      const sig = await sb.storage.from("sauvegardes").createSignedUrl(chemin, 900, { download: nom });
      if (sig.error) throw sig.error;
      a.href = sig.data.signedUrl;
    } else {
      a.href = URL.createObjectURL(blob); a.download = nom;
    }
    document.body.appendChild(a); a.click(); a.remove();
    toast("Sauvegarde prête : le téléchargement commence"); vibrer();
  } catch (e) {
    console.error(e);
    toast("Téléchargement impossible. Vérifiez la connexion.");
  } finally {
    bouton.disabled = false; bouton.innerHTML = txt;
  }
}

function classeurSauvegarde(XLSX, data) {
  const wb = XLSX.utils.book_new();
  const pfs = new Map((data.wallets ?? []).map((w) => [w.id, w]));
  const projets = new Map((data.projets ?? []).map((p) => [p.id, p.nom]));
  const ops = [...(data.transactions ?? [])].sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  const lisible = ops.map((o) => ({
    "Date": new Date(o.occurred_at),
    "Projet": projets.get(pfs.get(o.wallet_id)?.projet_id ?? 1) ?? "",
    "Type": TYPES[o.kind] ?? o.kind,
    "Portefeuille": pfs.get(o.wallet_id)?.name ?? "",
    "Vers": o.to_wallet_id ? pfs.get(o.to_wallet_id)?.name ?? "" : "",
    "Catégorie principale": o.main_category ?? "",
    "Sous-catégorie": o.category ?? "",
    "Montant (DH)": Number(o.amount),
    "Notes": o.notes ?? "",
    "N°": o.id,
  }));
  const f1 = XLSX.utils.json_to_sheet(lisible, { cellDates: true, dateNF: "dd/mm/yyyy hh:mm" });
  f1["!cols"] = [{ wch: 17 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 22 }, { wch: 13 }, { wch: 40 }, { wch: 7 }];
  XLSX.utils.book_append_sheet(wb, f1, "Opérations");
  // Soldes calculés
  const soldes = new Map();
  ops.forEach((o) => {
    const m = Number(o.amount);
    const plus = (id, v) => soldes.set(id, (soldes.get(id) ?? 0) + v);
    if (o.kind === "entree") plus(o.wallet_id, m);
    else if (o.kind === "transfert") { plus(o.wallet_id, -m); if (o.to_wallet_id) plus(o.to_wallet_id, m); }
    else plus(o.wallet_id, -m);
  });
  const f2 = XLSX.utils.json_to_sheet([...pfs.values()].map((w) => ({ "Projet": projets.get(w.projet_id ?? 1) ?? "", "Portefeuille": w.name, "Solde (DH)": Math.round((soldes.get(w.id) ?? 0) * 100) / 100 })));
  f2["!cols"] = [{ wch: 16 }, { wch: 16 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, f2, "Soldes");
  // Tables brutes (pour une restauration complète)
  Object.entries(data).forEach(([table, lignes]) => {
    const propres = (lignes ?? []).map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v !== null && typeof v === "object" ? JSON.stringify(v) : v])));
    const f = propres.length ? XLSX.utils.json_to_sheet(propres) : XLSX.utils.aoa_to_sheet([["(vide)"]]);
    XLSX.utils.book_append_sheet(wb, f, `table_${table}`.slice(0, 31));
  });
  return wb;
}

// ============ Vue : Plus ============
function vuePlus() {
  const item = (href, ic, coul, titre, sous) => `<a href="${href}"><span class="ic-boite" style="background:${coul}1f;color:${coul}">${icone(ic)}</span><span><strong style="display:block">${titre}</strong><span class="aide">${sous}</span></span><svg class="ic chev" aria-hidden="true"><use href="#i-chev"/></svg></a>`;
  $("#vue").innerHTML = `
    <nav class="carte menu" aria-label="Plus d'options">
      ${estAdmin() ? item("#/projets", "c-construction", "#0e7490", "Projets", `Projet affiché : ${esc(nomProjet())}`) : ""}
      ${item("#/bord", "i-bord", "#0b7a55", "Tableau de bord", "Dépensé, reste du budget, top catégories")}
      ${item("#/operations", "i-search", "#1c5fb4", "Recherche et export", "Par montant, note ou catégorie ; export CSV")}
      ${item("#/categories", "i-tags", "#0b7a55", "Catégories", "Catégories et sous-catégories de dépenses")}
      ${item("#/credits", "c-banque", "#7c3aed", "Crédits", "Échéances, capital restant, intérêts payés")}
      ${item("#/prets", "c-pret", "#c2410c", "Prêts accordés", resumePretsTexte())}
      ${item("#/contributions", "c-entree", "#be123c", "Contributions", "Combien chacun a apporté de sa poche")}
      ${estAdmin() ? item("#/admin", "i-users", "#7c3aed", "Administration", "Membres, accès et portefeuilles") : ""}
      ${estAdmin() ? item("#/sauvegardes", "i-download", "#0e7490", "Sauvegardes", "Copie chaque dimanche, téléchargement en Excel") : ""}
    </nav>
    ${estIOS || window.Capacitor?.isNativePlatform?.() ? "" : `<nav class="carte menu" aria-label="Application">
      ${item(APK_URL, "i-download", "#0b7a55", "Télécharger l'application Android", "Fichier APK à installer sur le téléphone")}
    </nav>`}
    <nav class="carte menu" aria-label="Compte">
      ${item("#/compte", "i-user", "#b45309", "Mon compte", esc(identifiant(etat.moi)))}
      <button type="button" id="plus-maj"><span class="ic-boite" style="background:#1c5fb41f;color:#1c5fb4">${icone("i-download")}</span><span><strong style="display:block">Mettre à jour l'application</strong><span class="aide">Version ${VERSION}</span></span></button>
      <button type="button" id="plus-deco"><span class="ic-boite" style="background:#c628281f;color:#c62828">${icone("i-logout")}</span><strong>Se déconnecter</strong></button>
    </nav>`;
  $("#plus-deco").addEventListener("click", deconnexion);
  $("#plus-maj").addEventListener("click", async () => {
    try {
      const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
      const { version } = await r.json();
      if (version === VERSION) return toast("L'application est à jour");
      recharger(version);
    } catch { toast("Pas de connexion internet"); }
  });
}
async function deconnexion() { await arreterRappels(); await sb.auth.signOut(); etat.moi = null; location.hash = ""; }

// ============ Vue : Recherche ============
// Texte sans accents ni majuscules (garde l'arabe tel quel)
const plat = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Montant écrit librement : « 1 500 », « 1500,50 », « 1.500 »
function lireMontant(t) {
  let x = String(t).replace(/[\s\u00a0\u202f]/g, "");
  if (!/^\d[\d.,]*$/.test(x)) return NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, "");
  return Number(x.replace(",", "."));
}
// Recherche : chaque mot doit correspondre. Un nombre cherche le montant (et les notes) ;
// « >5000 », « <200 » et « 1000-3000 » donnent une fourchette de montants.
function analyserRecherche(q) {
  const crit = [];
  const src = String(q).replace(/(\d)\s+(?=\d{3}\b)/g, "$1");  // « 1 500 » -> « 1500 »
  for (const mot of src.trim().split(/\s+/).filter(Boolean)) {
    let m;
    if ((m = /^([<>]=?)(.+)$/.exec(mot)) && !Number.isNaN(lireMontant(m[2]))) {
      const n = lireMontant(m[2]), op = m[1];
      crit.push((o) => { const a = Number(o.amount); return op === ">" ? a > n : op === ">=" ? a >= n : op === "<" ? a < n : a <= n; });
    } else if ((m = /^([\d.,]+)-([\d.,]+)$/.exec(mot)) && !Number.isNaN(lireMontant(m[1])) && !Number.isNaN(lireMontant(m[2]))) {
      const [a, b] = [lireMontant(m[1]), lireMontant(m[2])].sort((x, y) => x - y);
      crit.push((o) => Number(o.amount) >= a && Number(o.amount) <= b);
    } else if (!Number.isNaN(lireMontant(mot))) {
      const n = lireMontant(mot), txt = plat(mot);
      crit.push((o) => Math.abs(Number(o.amount) - n) < 0.005 || plat(o.notes).includes(txt));
    } else {
      const txt = plat(mot);
      crit.push((o) => plat(`${o.notes ?? ""} ${o.category ?? ""} ${o.main_category ?? ""} ${nomPf(o.wallet_id)} ${o.to_wallet_id ? nomPf(o.to_wallet_id) : ""} ${TYPES[o.kind]} ${parQui(o)}`).includes(txt));
    }
  }
  return (o) => crit.every((c) => c(o));
}
const nbFiltres = (f) => ["wallet", "kind", "main", "sous", "du", "au"].filter((k) => f[k]).length + (f.photos ? 1 : 0);
function opsFiltrees() {
  const f = etat.filtres, wid = f.wallet ? Number(f.wallet) : 0;
  const du = f.du ? new Date(f.du + "T00:00") : null, au = f.au ? new Date(f.au + "T23:59:59") : null;
  const correspond = f.q.trim() ? analyserRecherche(f.q) : null;
  return etat.operations.filter((o) => {
    if (!concerne(o, wid)) return false;
    if (f.kind && o.kind !== f.kind) return false;
    if (f.main && o.main_category !== f.main) return false;
    if (f.sous && o.category !== f.sous) return false;
    if (f.photos && !etat.photos.get(o.id)?.length) return false;
    const d = new Date(o.occurred_at);
    if ((du && d < du) || (au && d > au)) return false;
    if (correspond && !correspond(o)) return false;
    return true;
  });
}

function vueOperations() {
  const f = etat.filtres;
  const principales = [...new Set(etat.operations.map((o) => o.main_category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  $("#barre-actions").innerHTML = `<button class="btn-icone" type="button" id="btn-csv" aria-label="Exporter en CSV" title="Exporter en CSV">${icone("i-download")}</button>`;
  const nb = nbFiltres(f);
  etat.filtresOuverts ??= nb > 0;
  $("#vue").innerHTML = `
    <form id="filtres" role="search" class="pile recherche-form">
      <div class="recherche-barre">
        <label class="recherche-champ">${icone("i-search")}<input type="search" name="q" placeholder="Montant, note…" dir="auto" enterkeyhint="search" autocomplete="off" aria-label="Rechercher"></label>
        <button class="btn btn-petit${nb ? " actif" : ""}" type="button" id="btn-filtres" aria-expanded="${etat.filtresOuverts}" aria-controls="filtres-plus">Filtres${nb ? ` (${nb})` : ""}</button>
      </div>
      <p class="aide recherche-aide">Ex. : <button type="button" data-ex="1500">1500</button> <button type="button" data-ex=">5000">&gt;5000</button> <button type="button" data-ex="1000-3000">1000-3000</button> <button type="button" data-ex="ciment">ciment</button></p>
      <section class="carte filtres" id="filtres-plus" ${etat.filtresOuverts ? "" : "hidden"}>
        <label class="champ">Portefeuille<select name="wallet"><option value="">Tous</option>${ordrePf(etat.portefeuilles).map((w) => `<option value="${w.id}">${w.parent_id ? "\u00a0\u00a0\u21b3 " + esc(w.name) : esc(w.name)}</option>`).join("")}</select></label>
        <label class="champ">Type<select name="kind"><option value="">Tous</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
        <label class="champ">Catégorie<select name="main"><option value="">Toutes</option>${principales.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label class="champ">Sous-catégorie<select name="sous" ${f.main ? "" : "disabled"}><option value="">Toutes</option>${sousDe(f.main).map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label class="champ">Du<input type="date" name="du"></label>
        <label class="champ">Au<input type="date" name="au"></label>
        <label class="champ" style="flex-direction:row;align-items:center;gap:.5rem;min-height:46px;align-self:end"><input type="checkbox" name="photos" style="width:22px;min-height:22px">Avec photos</label>
        <div style="display:flex;gap:.5rem;align-self:end"><button class="btn btn-petit" id="btn-reinit" type="button">Réinitialiser</button></div>
      </section>
    </form>
    <div id="resultats" class="pile"></div>`;
  const form = $("#filtres");
  for (const [k, v] of Object.entries(f)) if (form[k]) form[k].type === "checkbox" ? (form[k].checked = v) : (form[k].value = v);
  form.addEventListener("input", (e) => {
    for (const k of Object.keys(f)) f[k] = form[k].type === "checkbox" ? form[k].checked : form[k].value;
    etat.rechercheLimite = 60;
    if (e.target.name === "main") { f.sous = ""; vueOperations(); } else { rendreResultats(); majBoutonFiltres(); }
  });
  $("#btn-filtres").addEventListener("click", (e) => {
    etat.filtresOuverts = !etat.filtresOuverts;
    $("#filtres-plus").hidden = !etat.filtresOuverts;
    e.currentTarget.setAttribute("aria-expanded", etat.filtresOuverts);
  });
  $$("[data-ex]").forEach((b) => b.addEventListener("click", () => { form.q.value = f.q = b.dataset.ex; etat.rechercheLimite = 60; rendreResultats(); form.q.focus(); }));
  // Après le focus que le routeur donne à la vue
  if (etat.focusRecherche) { etat.focusRecherche = false; setTimeout(() => { form.q.focus(); form.q.select(); }, 0); }
  form.addEventListener("submit", (e) => e.preventDefault());
  $("#btn-reinit").addEventListener("click", () => { etat.filtres = filtresVides(); vueOperations(); });
  $("#btn-csv").addEventListener("click", exporterCSV);
  rendreResultats();
}

function majBoutonFiltres() {
  const b = $("#btn-filtres"), nb = nbFiltres(etat.filtres);
  if (!b) return;
  b.textContent = `Filtres${nb ? ` (${nb})` : ""}`; b.classList.toggle("actif", nb > 0);
}
function rendreResultats() {
  const ops = opsFiltrees(), wid = etat.filtres.wallet ? Number(etat.filtres.wallet) : 0;
  const dep = ops.filter((o) => estSortie(o) && dansPf(o.wallet_id, wid)).reduce((s, o) => s + Number(o.amount), 0);
  const ent = ops.reduce((s, o) => s + (wid ? Math.max(0, signe(o, wid)) : o.kind === "entree" ? Number(o.amount) : 0), 0);
  const q = etat.filtres.q.trim();
  if (q && !ops.length) { $("#resultats").innerHTML = `<div class="carte vide">${icone("i-search")}Aucun résultat pour « ${esc(q)} ».</div>`; return; }
  $("#resultats").innerHTML = `
    <div class="section-titre"><h2>${ops.length} opération${ops.length > 1 ? "s" : ""}</h2>
      <span class="aide num"><span class="pos">+${court(ent)}</span> · <span class="neg">−${court(dep)}</span></span></div>
    ${groupesParJour(ops.slice(0, etat.rechercheLimite), wid)}
    ${ops.length > etat.rechercheLimite ? `<button class="btn" type="button" id="plus-res">Afficher plus (${ops.length - etat.rechercheLimite} restantes)</button>` : ""}`;
  $("#plus-res")?.addEventListener("click", () => { etat.rechercheLimite += 100; rendreResultats(); });
  brancherOps($("#resultats"));
}

async function exporterCSV() {
  const lignes = [["Date", "Type", "Portefeuille", "Vers", "Catégorie principale", "Sous-catégorie", "Montant", "Notes", "Photos"]];
  opsFiltrees().forEach((o) => lignes.push([
    new Date(o.occurred_at).toLocaleString("fr-FR"), TYPES[o.kind], nomPf(o.wallet_id), o.to_wallet_id ? nomPf(o.to_wallet_id) : "",
    o.main_category ?? "", o.category ?? "", String(o.amount).replace(".", ","), (o.notes ?? "").replace(/\r?\n/g, " "), etat.photos.get(o.id)?.length || 0,
  ]));
  const csv = "﻿" + lignes.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const nom = `mizania-operations-${new Date().toISOString().slice(0, 10)}.csv`;
  if (estAppIOS && (await partagerFichier(blob, nom)) !== "impossible") return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nom;
  a.click(); URL.revokeObjectURL(a.href);
}

// ============ Vue : Catégories ============
function principalesDepense() {
  const set = new Set(etat.categories.map((c) => c.main).filter((m) => !["Retrait", "Ajout de solde"].includes(m)));
  etat.operations.forEach((o) => o.kind === "depense" && o.main_category && set.add(o.main_category));
  return [...set].sort((a, b) => (STYLE_CAT[a] ? 0 : 1) - (STYLE_CAT[b] ? 0 : 1) || a.localeCompare(b, "fr"));
}
function sousDe(main) {
  if (!main) return [];
  return [...new Set(etat.operations.filter((o) => o.kind === "depense" && o.main_category === main && o.category).map((o) => o.category))].sort((a, b) => a.localeCompare(b, "fr"));
}
// Ouvre la recherche filtrée sur une catégorie (et éventuellement une sous-catégorie / une période)
function voirCategorie(main, sous = "", du = "", au = "", wallet = "") {
  etat.filtres = { ...filtresVides(), kind: "depense", main, sous, du, au, wallet };
  etat.rechercheLimite = 60;
  location.hash = "#/operations";
}
const isoJour = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const PERIODES_CAT = { tout: "Tout", annee: "Cette année", mois: "Ce mois" };
function bornesPeriode(p) {
  const n = new Date();
  if (p === "mois") return [isoJour(new Date(n.getFullYear(), n.getMonth(), 1)), isoJour(new Date(n.getFullYear(), n.getMonth() + 1, 0))];
  if (p === "annee") return [`${n.getFullYear()}-01-01`, `${n.getFullYear()}-12-31`];
  return ["", ""];
}
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
const somme = (l) => l.reduce((s, o) => s + Number(o.amount), 0);

function vueCategories() {
  etat.catPeriode ??= "tout";
  etat.catOuvertes ??= new Set();
  const [du, au] = bornesPeriode(etat.catPeriode);
  const deps = etat.operations.filter((o) => o.kind === "depense" && (!du || isoJour(new Date(o.occurred_at)) >= du) && (!au || isoJour(new Date(o.occurred_at)) <= au));
  const total = somme(deps);
  const q = (etat.catRecherche || "").trim().toLowerCase();
  const blocs = principalesDepense().map((m) => {
    const liste = deps.filter((o) => o.main_category === m);
    const noms = [...new Set([...etat.categories.filter((c) => c.main === m).map((c) => c.name), ...sousDe(m)])];
    const sous = noms.map((s) => { const l = liste.filter((o) => o.category === s); return { nom: s, n: l.length, t: somme(l) }; })
      .sort((a, b) => b.t - a.t || a.nom.localeCompare(b.nom, "fr"));
    return { m, n: liste.length, t: somme(liste), sous };
  })
    .map((b) => (q && !b.m.toLowerCase().includes(q) ? { ...b, sous: b.sous.filter((s) => s.nom.toLowerCase().includes(q)) } : b))
    .filter((b) => !q || b.m.toLowerCase().includes(q) || b.sous.length)
    .sort((a, b) => b.t - a.t || a.m.localeCompare(b.m, "fr"));
  const admin = estAdmin();
  const periodeAttr = du ? `data-du="${du}" data-au="${au}"` : "";
  $("#vue").innerHTML = `
    <section class="carte cat-resume">
      <div class="cat-resume-haut"><div><p class="aide">Dépenses · ${esc(PERIODES_CAT[etat.catPeriode])}</p><p class="cat-total num">${mad(total)}</p></div>
        <p class="aide">${blocs.length} catégories · ${deps.length} opérations</p></div>
      <div class="cat-filtres" role="group" aria-label="Période">${Object.entries(PERIODES_CAT).map(([k, v]) => `<button class="pilule" type="button" data-periode="${k}" aria-pressed="${etat.catPeriode === k}">${v}</button>`).join("")}</div>
      <label class="cat-recherche">${icone("i-search")}<input id="cat-q" type="search" placeholder="Chercher une catégorie…" value="${esc(etat.catRecherche || "")}" aria-label="Chercher une catégorie"></label>
      ${total > 0 ? `<div class="cat-barre-pile" aria-hidden="true">${blocs.filter((b) => b.t > 0).map((b) => `<span style="flex:${b.t};background:${styleMain(b.m)[1]}" title="${esc(b.m)}"></span>`).join("")}</div>` : ""}
    </section>
    <section class="pile-cats">
      ${blocs.length ? blocs.map((b) => {
        const [ic, coul] = styleMain(b.m);
        const ouvert = q || etat.catOuvertes.has(b.m);
        return `<details class="carte cat-bloc" data-main="${esc(b.m)}" ${ouvert ? "open" : ""} style="--c:${coul}">
          <summary class="cat-tete">${pastille([ic, coul])}
            <span class="cat-info"><strong>${esc(b.m)}</strong>
              <span class="aide">${b.sous.length} sous-catégorie${b.sous.length > 1 ? "s" : ""} · ${b.n} opération${b.n > 1 ? "s" : ""}</span>
              <span class="cat-jauge"><span style="width:${pct(b.t, total)}%"></span></span></span>
            <span class="cat-montant"><strong class="num">${court(b.t)}</strong><span class="aide num">${pct(b.t, total)} %</span></span>
            <svg class="ic cat-chev" aria-hidden="true"><use href="#i-chev"/></svg>
          </summary>
          <ul class="cat-sous">
            ${b.sous.map((s) => `<li>
              <button class="cat-sous-ligne" type="button" data-voir-main="${esc(b.m)}" data-voir-sous="${esc(s.nom)}" ${periodeAttr} ${s.n ? "" : "disabled"}>
                <span class="cat-point" aria-hidden="true"></span>
                <span class="cat-info"><span class="cat-nom">${esc(s.nom)}</span>
                  <span class="cat-jauge fine"><span style="width:${pct(s.t, b.t)}%"></span></span></span>
                <span class="cat-montant"><span class="num">${court(s.t)}</span><span class="aide">${s.n} op.</span></span>
                ${s.n ? `<svg class="ic cat-chev-d" aria-hidden="true"><use href="#i-chev"/></svg>` : `<span class="cat-chev-d"></span>`}
              </button>
              ${admin ? `<button class="btn-icone petit" type="button" data-renommer-main="${esc(b.m)}" data-renommer-sous="${esc(s.nom)}" aria-label="Modifier ${esc(s.nom)}">${icone("i-edit")}</button>` : ""}
              ${admin && !nbToutes(b.m, s.nom) ? `<button class="btn-icone petit suppr" type="button" data-suppr-main="${esc(b.m)}" data-suppr-sous="${esc(s.nom)}" aria-label="Supprimer ${esc(s.nom)}">${icone("i-trash")}</button>` : ""}
            </li>`).join("")}
          </ul>
          <div class="cat-actions">
            <button class="pilule pilule-pleine" type="button" data-voir-main="${esc(b.m)}" ${periodeAttr} ${b.n ? "" : "disabled"}>Voir les ${b.n} opérations</button>
            ${admin ? `<button class="pilule" type="button" data-ajout-sous="${esc(b.m)}">${icone("i-plus")}Sous-catégorie</button>
            <button class="pilule" type="button" data-renommer-main="${esc(b.m)}">${icone("i-edit")}Modifier</button>
            ${!nbToutes(b.m) ? `<button class="pilule pilule-danger" type="button" data-suppr-main="${esc(b.m)}">${icone("i-trash")}Supprimer</button>` : ""}` : ""}
          </div>
        </details>`;
      }).join("") : `<p class="carte aide" style="text-align:center">Aucune catégorie trouvée.</p>`}
    </section>
    ${admin ? `<button class="btn btn-principal" type="button" id="cat-nouvelle" style="align-self:center">${icone("i-plus")}Nouvelle catégorie</button>` : ""}`;

  $$("[data-periode]").forEach((b) => b.addEventListener("click", () => { etat.catPeriode = b.dataset.periode; vueCategories(); }));
  const champ = $("#cat-q");
  champ.addEventListener("input", () => { etat.catRecherche = champ.value; const pos = champ.selectionStart; vueCategories(); const c = $("#cat-q"); c.focus(); c.setSelectionRange(pos, pos); });
  $$(".cat-bloc").forEach((d) => d.addEventListener("toggle", () => { d.open ? etat.catOuvertes.add(d.dataset.main) : etat.catOuvertes.delete(d.dataset.main); }));
  $$("[data-ajout-sous]").forEach((b) => b.addEventListener("click", () => ouvrirEditionCat({ main: b.dataset.ajoutSous })));
  $$("[data-renommer-main]").forEach((b) => b.addEventListener("click", () => ouvrirEditionCat({ main: b.dataset.renommerMain, sous: b.dataset.renommerSous, renommer: true })));
  $("#cat-nouvelle")?.addEventListener("click", () => ouvrirEditionCat({}));
  $$("[data-suppr-main]").forEach((b) => b.addEventListener("click", () => supprimerCat(b.dataset.supprMain, b.dataset.supprSous)));
}

// Nombre d'opérations (tous types, tous portefeuilles, toutes dates) d'une catégorie / sous-catégorie
const nbToutes = (main, sous) => etat.operations.filter((o) => o.main_category === main && (sous === undefined || o.category === sous)).length;

async function supprimerCat(main, sous) {
  if (!estAdmin()) return;
  const n = nbToutes(main, sous);
  if (n) return toast(`Impossible : ${n} opération${n > 1 ? "s utilisent" : " utilise"} cette catégorie`);
  if (!navigator.onLine) return toast("Connexion internet nécessaire");
  const nom = sous ?? main;
  if (!confirm(sous ? `Supprimer la sous-catégorie « ${nom} » ?` : `Supprimer la catégorie « ${nom} » et ses sous-catégories ?`)) return;
  let q = sb.from("categories").delete().eq("projet_id", projetCourant()).eq("main", main);
  if (sous !== undefined) q = q.eq("name", sous);
  const { error } = await q;
  if (error) return toast(erreur(error));
  if (sous === undefined) await sb.from("categorie_icones").delete().eq("projet_id", projetCourant()).eq("main", main);
  toast(sous ? "Sous-catégorie supprimée" : "Catégorie supprimée");
  await rafraichir();
}

// Ajouter / renommer / déplacer une catégorie ou une sous-catégorie
function ouvrirEditionCat({ main = "", sous, renommer = false }) {
  let dlg = $("#dlg-cat");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dlg-cat"; dlg.className = "feuille"; dlg.setAttribute("aria-labelledby", "cat-titre"); document.body.append(dlg); }
  const mode = !renommer ? "ajout" : sous !== undefined ? "sous" : "main";
  const titre = { ajout: main ? "Nouvelle sous-catégorie" : "Nouvelle catégorie", sous: "Modifier la sous-catégorie", main: "Modifier la catégorie" }[mode];
  // Choix de l'icône : nouvelle catégorie principale ou modification d'une catégorie principale
  const avecIcone = (mode === "ajout" && !main) || mode === "main";
  const existantes = principalesDepense();
  const iconeDe = (nom) => existantes.includes(nom) ? styleMain(nom)[0] : devinerStyle(nom)?.[0] || "c-divers";
  const iconeAvant = mode === "main" ? styleMain(main)[0] : null;
  let choix = mode === "main" ? iconeAvant : "c-divers", manuel = false;
  const n = mode === "sous" ? etat.operations.filter((o) => o.main_category === main && o.category === sous).length
    : mode === "main" ? etat.operations.filter((o) => o.main_category === main).length : 0;
  dlg.innerHTML = `<form method="dialog" id="form-cat">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="cat-titre">${titre}</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <label class="champ">Catégorie principale<input name="main" list="dl-main" required value="${esc(main)}" autocomplete="off"></label>
      ${mode !== "main" ? `<label class="champ">Sous-catégorie<input name="name" required value="${esc(sous ?? "")}" autocomplete="off"></label>` : ""}
      ${avecIcone ? `<div class="champ ico-champ"><span>Icône</span>
        <label class="cat-recherche">${icone("i-search")}<input id="ico-q" type="search" placeholder="Chercher (jeux, café…)" autocomplete="off" dir="auto" aria-label="Chercher une icône"></label>
        <div class="ico-grille" role="radiogroup" aria-label="Icône">${DEVINE_CAT.map(([ic, coul, , nom]) => `<button type="button" class="ico-btn" role="radio" aria-checked="false" data-ic="${ic}" style="--c:${coul}" title="${esc(nom)}"><span class="ico-rond">${icone(ic)}</span><span class="ico-nom">${esc(nom)}</span></button>`).join("")}</div>
        <p class="aide ico-vide" hidden>Aucune icône trouvée. Essayez un autre mot.</p></div>` : ""}
      <datalist id="dl-main">${existantes.map((m) => `<option value="${esc(m)}">`).join("")}</datalist>
      ${mode === "sous" ? `<p class="aide">Pour déplacer cette sous-catégorie, choisissez une autre catégorie principale. ${n > 1 ? `Ses ${n} opérations suivront.` : n === 1 ? "Son opération suivra." : ""}</p>` : ""}
      ${mode === "main" ? `<p class="aide">Les ${n} opérations de cette catégorie seront mises à jour.</p>` : ""}
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button>
      <button class="btn btn-principal" type="submit">Enregistrer</button></div></form>`;
  $$("[data-fermer]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  const marquer = (defiler) => {
    $$(".ico-btn", dlg).forEach((b) => b.setAttribute("aria-checked", String(b.dataset.ic === choix)));
    if (defiler) $(`.ico-btn[data-ic="${choix}"]`, dlg)?.scrollIntoView({ block: "nearest" });
  };
  if (avecIcone) {
    const champMain = $("[name=main]", dlg);
    if (mode === "ajout") choix = iconeDe(champMain.value.trim());
    marquer(true);
    // Tant que l'icône n'a pas été choisie à la main, elle suit le nom tapé
    champMain.addEventListener("input", () => { if (!manuel) { choix = iconeDe(champMain.value.trim()); marquer(true); } });
    $$(".ico-btn", dlg).forEach((b) => b.addEventListener("click", () => { choix = b.dataset.ic; manuel = true; marquer(false); }));
    const q = $("#ico-q", dlg);
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $(".ico-btn:not([hidden])", dlg)?.click(); } });
    q.addEventListener("input", () => {
      const t = plat(q.value).trim();
      let n = 0;
      for (const [ic, , mots, nom] of DEVINE_CAT) {
        const ok = !t || plat(nom).includes(t) || mots.some((m) => m.replace(/=$/, "").includes(t));
        $(`.ico-btn[data-ic="${ic}"]`, dlg).hidden = !ok; if (ok) n++;
      }
      $(".ico-vide", dlg).hidden = n > 0;
    });
  }
  const enregistrerIcone = async (nom) => {
    const r = await sb.from("categorie_icones").upsert({ projet_id: projetCourant(), main: nom, icone: choix }, { onConflict: "projet_id,main" });
    if (r.error) throw r.error;
  };
  $("#form-cat", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const nm = e.target.elements.main.value.trim(), ns = e.target.elements.namedItem("name")?.value.trim();
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      if (mode === "ajout") {
        const { error } = await sb.from("categories").insert({ projet_id: projetCourant(), main: nm, name: ns });
        if (error && error.code !== "23505") throw error;
        // Une catégorie déjà existante garde son icône, sauf si on en a choisi une autre
        if (avecIcone && (manuel || !existantes.includes(nm))) await enregistrerIcone(nm);
        toast("Catégorie ajoutée");
      } else if (mode === "sous") {
        if (nm === main && ns === sous) { dlg.close(); return; }
        let r = await sb.from("transactions").update({ main_category: nm, category: ns }).in("wallet_id", idsPf()).eq("main_category", main).eq("category", sous);
        if (r.error) throw r.error;
        r = await sb.from("categories").upsert({ projet_id: projetCourant(), main: nm, name: ns }, { onConflict: "projet_id,main,name", ignoreDuplicates: true });
        if (r.error) throw r.error;
        r = await sb.from("categories").delete().eq("projet_id", projetCourant()).eq("main", main).eq("name", sous);
        if (r.error) throw r.error;
        toast("Sous-catégorie modifiée");
      } else {
        if (nm === main) {
          if (choix !== iconeAvant) { await enregistrerIcone(nm); toast("Icône modifiée"); await rafraichir(); }
          dlg.close(); return;
        }
        let r = await sb.from("transactions").update({ main_category: nm }).in("wallet_id", idsPf()).eq("main_category", main);
        if (r.error) throw r.error;
        const noms = etat.categories.filter((c) => c.main === main).map((c) => ({ projet_id: projetCourant(), main: nm, name: c.name }));
        if (noms.length) { r = await sb.from("categories").upsert(noms, { onConflict: "projet_id,main,name", ignoreDuplicates: true }); if (r.error) throw r.error; }
        r = await sb.from("categories").delete().eq("projet_id", projetCourant()).eq("main", main);
        if (r.error) throw r.error;
        await enregistrerIcone(nm);
        await sb.from("categorie_icones").delete().eq("projet_id", projetCourant()).eq("main", main);
        etat.catOuvertes?.delete(main); etat.catOuvertes?.add(nm);
        toast("Catégorie renommée");
      }
      dlg.close();
      if (main) etat.catOuvertes?.add(nm);
      await rafraichir();
    } catch (err) { toast(erreur(err)); if (btn) btn.disabled = false; }
  });
  dlg.showModal();
  (mode === "ajout" && main ? $("[name=name]", dlg) : $("[name=main]", dlg)).focus();
}

// ============ Vue : Crédits & terrain ============
const fDateCourte = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const dateEch = (d) => fDateCourte.format(new Date(`${d}T12:00:00`));
const TYPES_FIN = { credit: ["Crédit", "#7c3aed"], cash: ["Espèces", "#0b7a55"], apport: ["Apport", "#b45309"] };

const estManuel = (c) => c.mode_remboursement === "manuel";
const libPreteur = (c) => c.preteur_type === "personne" ? `Prêté par ${c.preteur_nom || "une personne"}` : `Banque${c.preteur_nom ? ` · ${c.preteur_nom}` : ""}`;
const libMode = (c) => estManuel(c) ? "Remboursement manuel" : "Prélèvement automatique";
function resumeCredit(c) {
  const ech = etat.echeances.filter((e) => e.credit_id === c.id);
  const payees = ech.filter((e) => e.statut !== "a_venir");
  const somme = (l, k) => l.reduce((t, e) => t + Number(e[k]), 0);
  const derniere = payees[payees.length - 1];
  const prochaine = ech.find((e) => e.statut === "a_venir");
  return {
    ech, payees, prochaine, fin: ech[ech.length - 1],
    // Remboursements partiels (montant libre) : lignes « partiel » du tableau, pas des échéances
    partiels: payees.filter((e) => e.statut === "partiel"),
    nbEch: ech.filter((e) => e.statut !== "partiel").length,
    nbPayees: payees.filter((e) => e.statut !== "partiel").length,
    aVenir: ech.filter((e) => e.statut === "a_venir"),
    restant: derniere ? Number(derniere.capital_restant) : Number(c.montant),
    capitalPaye: somme(payees, "capital"),
    fraisPayes: somme(payees, "interets") + somme(payees, "tva") + somme(payees, "assurance"),
    totalPaye: somme(payees, "mensualite"),
    resteAPayer: somme(ech.filter((e) => e.statut === "a_venir"), "mensualite"),
  };
}

// ============ Vue : Prêts accordés (argent que je prête à quelqu'un) ============
// Prêter = l'argent sort du portefeuille (retrait) ; remboursement = il y revient (entrée).
function resumePret(p) {
  const ops = etat.operations.filter((o) => o.pret_id === p.id && !o.enAttente).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const prete = ops.filter((o) => o.kind === "retrait").reduce((t, o) => t + Number(o.amount), 0);
  const rendu = ops.filter((o) => o.kind === "entree").reduce((t, o) => t + Number(o.amount), 0);
  return { ops, prete, rendu, reste: Math.round((prete - rendu) * 100) / 100, debut: ops[0]?.occurred_at };
}
const peutGererPret = (p) => estAdmin() || mesPfs().has(p.wallet_id);
function resumePretsTexte() {
  const r = (etat.prets || []).map(resumePret).filter((x) => x.reste > 0);
  return r.length ? `${mad(r.reduce((t, x) => t + x.reste, 0))} à récupérer` : "L'argent que vous prêtez et qu'on vous rend";
}

function vuePrets() {
  etat.pretOuvert ??= null;
  const liste = (etat.prets || []).map((p) => ({ p, r: resumePret(p) })).filter((x) => x.r.ops.length)
    .sort((a, b) => (b.r.reste > 0) - (a.r.reste > 0) || String(b.r.debut).localeCompare(String(a.r.debut)));
  const enCours = liste.filter((x) => x.r.reste > 0);
  const aRecup = enCours.reduce((t, x) => t + x.r.reste, 0);
  const totPrete = liste.reduce((t, x) => t + x.r.prete, 0), totRendu = liste.reduce((t, x) => t + x.r.rendu, 0);
  const peutPreter = estAdmin() || !!monPf();
  const fJ = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

  $("#vue").innerHTML = `
    <section class="credit-hero pret-hero">
      <div class="credit-hero-haut"><div><p class="lib">À récupérer</p><p class="val num">${mad(aRecup)}</p>
        <p class="sous">${enCours.length ? `${enCours.length} prêt${enCours.length > 1 ? "s" : ""} en cours` : "Aucun prêt en cours"}</p></div></div>
      <div class="credit-hero-chiffres">
        <div><span>Prêté au total</span><strong class="num">${mad(totPrete)}</strong></div>
        <div><span>Déjà rendu</span><strong class="num">${mad(totRendu)}</strong></div>
      </div>
    </section>
    ${peutPreter ? `<button class="btn btn-principal" type="button" id="pret-ajout" style="align-self:center">${icone("i-plus")}Prêter de l'argent</button>` : ""}
    ${liste.length ? liste.map(({ p, r }) => {
      const pct = r.prete ? Math.round((r.rendu / r.prete) * 100) : 0;
      const gerer = peutGererPret(p), ouvert = etat.pretOuvert === p.id;
      return `<section class="carte credit pret ${r.reste > 0 ? "" : "solde"}">
        <div class="credit-tete">
          ${pastille(r.reste > 0 ? ["c-pret", "#c2410c"] : ["c-pret-retour", "#0f7d45"])}
          <div class="cat-info"><h2>${esc(p.emprunteur)}</h2>
            <p class="aide">Depuis <strong>${esc(nomPf(p.wallet_id))}</strong>${r.debut ? ` · le ${fJ.format(new Date(r.debut))}` : ""}</p>
            ${p.notes ? `<p class="aide" dir="auto">${esc(p.notes)}</p>` : ""}</div>
          <div class="pret-reste"><span class="aide">${r.reste > 0 ? "Reste" : ""}</span><strong class="num">${r.reste > 0 ? mad(r.reste) : "Soldé"}</strong></div>
        </div>
        <div class="credit-ligne-temps" aria-hidden="true"><span style="width:${pct}%"></span></div>
        <p class="aide" style="margin-top:-.4rem">Prêté ${mad(r.prete)} · rendu ${mad(r.rendu)} (${pct} %)</p>
        <div class="cat-actions" style="padding:0;border:none">
          ${gerer && r.reste > 0 ? `<button class="pilule pilule-ok" type="button" data-pret-rendu="${p.id}">${icone("c-pret-retour")}Remboursement reçu</button>` : ""}
          ${gerer ? `<button class="pilule" type="button" data-pret-encore="${p.id}">${icone("i-plus")}Prêter encore</button>` : ""}
          <button class="pilule" type="button" data-pret-histo="${p.id}" aria-expanded="${ouvert}">${icone("i-list")}${ouvert ? "Masquer" : "Historique"}</button>
          ${gerer ? `<button class="pilule" type="button" data-pret-modif="${p.id}">${icone("i-edit")}Modifier</button>` : ""}
          ${gerer ? `<button class="pilule pilule-danger" type="button" data-pret-suppr="${p.id}">${icone("i-trash")}Supprimer</button>` : ""}
        </div>
        ${ouvert ? `<ul class="pret-histo">${r.ops.map((o) => `<li>
          <span class="cat-info"><strong>${o.kind === "entree" ? "Rendu" : "Prêté"}</strong><span class="aide">${fJ.format(new Date(o.occurred_at))}${o.notes ? ` · <bdi>${esc(o.notes)}</bdi>` : ""}</span></span>
          <strong class="num ${o.kind === "entree" ? "pos" : "neg"}">${o.kind === "entree" ? "+" : "−"}${nf.format(o.amount)}</strong>
          ${gerer ? `<button class="btn-icone" type="button" data-pret-mvt="${o.id}" aria-label="Modifier ce mouvement" title="Modifier">${icone("i-edit")}</button>
          <button class="btn-icone" type="button" data-pret-annuler="${o.id}" aria-label="Annuler ce mouvement" title="Annuler">${icone("i-x")}</button>` : ""}</li>`).join("")}</ul>` : ""}
      </section>`;
    }).join("") : `<p class="carte aide">Aucun prêt enregistré. Quand vous prêtez de l'argent à quelqu'un, il sort de votre portefeuille ; quand la personne vous le rend, il y revient.</p>`}
    ${!peutPreter ? `<p class="aide" style="text-align:center">Il faut un portefeuille pour prêter de l'argent.</p>` : ""}`;

  const trouver = (id) => etat.prets.find((x) => x.id === Number(id));
  $("#pret-ajout")?.addEventListener("click", () => ouvrirPret("nouveau"));
  $$("[data-pret-encore]").forEach((b) => b.addEventListener("click", () => ouvrirPret("encore", trouver(b.dataset.pretEncore))));
  $$("[data-pret-rendu]").forEach((b) => b.addEventListener("click", () => ouvrirPret("rendu", trouver(b.dataset.pretRendu))));
  $$("[data-pret-modif]").forEach((b) => b.addEventListener("click", () => ouvrirModifPret(trouver(b.dataset.pretModif))));
  $$("[data-pret-mvt]").forEach((b) => b.addEventListener("click", () => ouvrirMouvementPret(etat.operations.find((o) => o.id === Number(b.dataset.pretMvt)))));
  $$("[data-pret-histo]").forEach((b) => b.addEventListener("click", () => {
    const id = Number(b.dataset.pretHisto); etat.pretOuvert = etat.pretOuvert === id ? null : id; vuePrets();
  }));
  $$("[data-pret-suppr]").forEach((b) => b.addEventListener("click", async () => {
    const p = trouver(b.dataset.pretSuppr);
    if (!p || !confirm(`Supprimer le prêt à « ${p.emprunteur} » et toutes ses opérations ? Le solde du portefeuille sera recalculé.`)) return;
    if (!navigator.onLine) return toast("Connexion internet nécessaire");
    const { error } = await sb.rpc("mz_supprimer_pret", { p_pret: p.id });
    if (error) return toast(erreur(error));
    toast("Prêt supprimé"); await rafraichir();
  }));
  $$("[data-pret-annuler]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Annuler ce mouvement ? Il sera retiré du portefeuille.")) return;
    if (!navigator.onLine) return toast("Connexion internet nécessaire");
    const { error } = await sb.rpc("mz_annuler_mouvement_pret", { p_tx: Number(b.dataset.pretAnnuler) });
    if (error) return toast(erreur(error));
    toast("Mouvement annulé"); await rafraichir();
  }));
  if (etat.pretOuvert) $(`[data-pret-histo="${etat.pretOuvert}"]`)?.scrollIntoView({ block: "center" });
}

// Modifier un prêt : la personne et le portefeuille (toutes ses opérations suivent)
function ouvrirModifPret(p) {
  if (!p || !peutGererPret(p)) return;
  let d = $("#dlg-pret-modif");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-pret-modif"; d.className = "feuille"; d.setAttribute("aria-labelledby", "pret-modif-titre"); document.body.append(d); }
  const pfs = etat.portefeuilles.filter((w) => (w.is_active || w.id === p.wallet_id) && (estAdmin() || mesPfs().has(w.id)));
  d.innerHTML = `<form id="form-pret-modif">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="pret-modif-titre">Modifier le prêt</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <label class="champ">À qui ?<input name="nom" required maxlength="60" value="${esc(p.emprunteur)}" autocomplete="off"></label>
      <label class="champ">Portefeuille<select name="wallet" required>${pfs.map((w) => `<option value="${w.id}" ${w.id === p.wallet_id ? "selected" : ""}>${esc(nomPf(w.id))}</option>`).join("")}</select></label>
      <p class="aide">Changer de portefeuille déplace tout le prêt (l'argent prêté et les remboursements) : les deux soldes sont recalculés. Pour changer un montant ou une date, ouvrez l'historique et appuyez sur le crayon.</p>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button><button class="btn btn-principal" type="submit">Enregistrer</button></div></form>`;
  const f = $("#form-pret-modif", d), msg = $(".msg", f);
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    const btn = $("[type=submit]", f); btn.disabled = true; msg.textContent = "";
    const { error } = await sb.rpc("mz_modifier_pret", { p_pret: p.id, p_emprunteur: f.nom.value.trim(), p_wallet: Number(f.wallet.value) });
    btn.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    vibrer(); d.close(); toast("Prêt modifié"); await rafraichir();
  });
  d.showModal();
  f.nom.focus();
}

// Modifier un mouvement d'un prêt (argent prêté ou remboursement reçu) : montant, date, note
function ouvrirMouvementPret(o) {
  const p = o && (etat.prets || []).find((x) => x.id === o.pret_id);
  if (!p || !peutGererPret(p)) return;
  let d = $("#dlg-pret-mvt");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-pret-mvt"; d.className = "feuille"; d.setAttribute("aria-labelledby", "pret-mvt-titre"); document.body.append(d); }
  const auj = isoJour(new Date()), rendu = o.kind === "entree";
  d.innerHTML = `<form id="form-pret-mvt">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="pret-mvt-titre">${rendu ? "Modifier le remboursement" : "Modifier l'argent prêté"}</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <p><strong>${esc(p.emprunteur)}</strong> · <span class="aide">${esc(nomPf(p.wallet_id))}</span></p>
      <div class="grille2">
        <label class="champ">Montant (${DEVISE})<input name="montant" type="number" inputmode="decimal" min="0.01" step="0.01" value="${Number(o.amount)}" required></label>
        <label class="champ">Date<input name="date" type="date" value="${isoJour(new Date(o.occurred_at))}" max="${auj}" required></label>
      </div>
      <label class="champ">Note<input name="notes" maxlength="200" dir="auto" value="${esc(o.notes || "")}"></label>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button><button class="btn btn-principal" type="submit">Enregistrer</button></div></form>`;
  const f = $("#form-pret-mvt", d), msg = $(".msg", f);
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    const montant = Number(String(f.montant.value).replace(",", "."));
    if (!(montant > 0)) { msg.textContent = "Montant invalide."; return; }
    const btn = $("[type=submit]", f); btn.disabled = true; msg.textContent = "";
    const { error } = await sb.rpc("mz_modifier_mouvement_pret", { p_tx: o.id, p_montant: montant, p_date: f.date.value, p_notes: f.notes.value.trim() || null });
    btn.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    vibrer(); d.close(); toast("Mouvement modifié"); await rafraichir();
  });
  d.showModal();
  f.montant.focus();
}

// mode : "nouveau" (prêter à quelqu'un), "encore" (prêter encore à la même personne), "rendu" (remboursement reçu)
function ouvrirPret(mode, p = null) {
  let d = $("#dlg-pret");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-pret"; d.className = "feuille"; d.setAttribute("aria-labelledby", "pret-titre"); document.body.append(d); }
  const r = p ? resumePret(p) : null;
  const auj = isoJour(new Date());
  const titre = mode === "rendu" ? `Remboursement de ${esc(p.emprunteur)}` : mode === "encore" ? `Prêter encore à ${esc(p.emprunteur)}` : "Prêter de l'argent";
  const pfs = etat.portefeuilles.filter((w) => w.is_active && (estAdmin() || mesPfs().has(w.id)));
  const noms = [...new Set((etat.prets || []).map((x) => x.emprunteur))].sort((a, b) => a.localeCompare(b, "fr"));
  d.innerHTML = `<form id="form-pret">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="pret-titre">${titre}</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      ${mode === "nouveau" ? `<label class="champ">À qui ?<input name="nom" required maxlength="60" placeholder="ex. Youssef" autocomplete="off" list="pret-noms"></label>
        <datalist id="pret-noms">${noms.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
        <label class="champ">Depuis le portefeuille<select name="wallet" required>${pfs.map((w) => `<option value="${w.id}" ${w.id === monPf() ? "selected" : ""}>${esc(nomPf(w.id))}</option>`).join("")}</select></label>`
        : `<p>${mode === "rendu" ? `Reste à rendre : <strong class="num">${mad(r.reste)}</strong>` : `Déjà prêté : <strong class="num">${mad(r.prete)}</strong> · reste <strong class="num">${mad(r.reste)}</strong>`}<br><span class="aide">Portefeuille : ${esc(nomPf(p.wallet_id))}</span></p>`}
      <div class="grille2">
        <label class="champ">Montant (${DEVISE})<input name="montant" type="number" inputmode="decimal" min="0.01" step="0.01" ${mode === "rendu" ? `max="${r.reste}" value="${r.reste}"` : ""} required></label>
        <label class="champ">Date<input name="date" type="date" value="${auj}" max="${auj}" required></label>
      </div>
      ${mode === "rendu" && r.reste > 0 ? `<div class="filtre-bar"><button class="pilule" type="button" data-tout>Tout (${court(r.reste)})</button><button class="pilule" type="button" data-moitie>La moitié</button></div>` : ""}
      <label class="champ">Note (facultatif)<input name="notes" maxlength="200" dir="auto" placeholder="${mode === "rendu" ? "ex. en espèces" : "ex. pour la voiture"}"></label>
      <p class="aide">${mode === "rendu" ? "L'argent rendu revient dans le portefeuille (son solde augmente)." : "L'argent prêté sort du portefeuille (son solde baisse). Ce n'est pas compté comme une dépense."}</p>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button>
      <button class="btn btn-principal" type="submit">${mode === "rendu" ? "Enregistrer le remboursement" : "Prêter"}</button></div></form>`;
  const f = $("#form-pret", d), msg = $(".msg", f);
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  $("[data-tout]", f)?.addEventListener("click", () => { f.montant.value = r.reste; });
  $("[data-moitie]", f)?.addEventListener("click", () => { f.montant.value = Math.round(r.reste * 50) / 100; });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    const montant = Number(f.montant.value);
    if (!(montant > 0)) { msg.textContent = "Montant invalide."; return; }
    if (mode === "rendu" && montant > r.reste) { msg.textContent = `Le montant dépasse ce qui reste à rendre (${mad(r.reste)}).`; return; }
    const btn = $("[type=submit]", f); btn.disabled = true; msg.textContent = "";
    const notes = f.notes.value.trim() || null;
    const { error } = mode === "rendu"
      ? await sb.rpc("mz_rembourser_pret", { p_pret: p.id, p_montant: montant, p_date: f.date.value, p_notes: notes })
      : await sb.rpc("mz_preter", { p_wallet: mode === "nouveau" ? Number(f.wallet.value) : null, p_emprunteur: mode === "nouveau" ? f.nom.value.trim() : null,
          p_montant: montant, p_date: f.date.value, p_notes: notes, p_pret: p?.id ?? null });
    btn.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    vibrer(); d.close();
    toast(mode === "rendu" ? (montant >= r.reste ? `Prêt soldé : ${p.emprunteur} a tout rendu` : "Remboursement enregistré") : "Prêt enregistré");
    await rafraichir();
  });
  d.showModal();
  (f.nom || f.montant).focus();
}

// ============ Vue : Contributions (argent sorti de la poche de chacun) ============
const COUL_PERS = ["#0b7a55", "#1c5fb4", "#b45309", "#7c3aed", "#be123c", "#0e7490"];
function typeContribution(o) {
  if (o.kind !== "entree" || o.enAttente) return null;
  const c = o.category || "";
  if (/^Crédit bancaire/i.test(c)) return null; // argent de la banque, pas de leur poche
  if (c === "Versement mensuel pour le crédit") return "mensualites";
  if (o.pret_id) return null; // remboursement d'un prêt accordé : c'était déjà leur argent
  if (o.credit_id) return null; // argent prêté (banque ou personne), pas de leur poche
  if (o.main_category === "Financement terrain") return "terrain";
  return "ajouts";
}
const LIB_CONTRIB = { terrain: "Achat du terrain", mensualites: "Mensualités du crédit", ajouts: "Ajouts de solde" };

function vueContributions() {
  etat.contribAnnee ??= "tout";
  const annees = [...new Set(etat.operations.filter(typeContribution).map((o) => new Date(o.occurred_at).getFullYear()))].sort((a, b) => b - a);
  const filtre = (o) => etat.contribAnnee === "tout" || new Date(o.occurred_at).getFullYear() === Number(etat.contribAnnee);
  const parPf = new Map();
  for (const o of etat.operations) {
    const t = typeContribution(o);
    if (!t || !filtre(o)) continue;
    const p = parPf.get(o.wallet_id) || { id: o.wallet_id, total: 0, terrain: 0, mensualites: 0, ajouts: 0, nb: 0 };
    p[t] += Number(o.amount); p.total += Number(o.amount); p.nb++;
    parPf.set(o.wallet_id, p);
  }
  const liste = [...parPf.values()].sort((a, b) => b.total - a.total);
  liste.forEach((p, i) => (p.coul = COUL_PERS[i % COUL_PERS.length]));
  const total = liste.reduce((t, p) => t + p.total, 0);
  const pct = (v) => (total ? Math.round((v / total) * 1000) / 10 : 0);
  const solde = (id) => Number(etat.soldes.find((s) => s.id === id)?.balance || 0);
  const choix = (v, lib) => `<button type="button" class="pilule ${String(etat.contribAnnee) === String(v) ? "actif" : ""}" data-annee="${v}" aria-pressed="${String(etat.contribAnnee) === String(v)}">${lib}</button>`;

  $("#vue").innerHTML = `
    <div class="contrib-annees" role="group" aria-label="Période">${choix("tout", "Tout")}${annees.map((a) => choix(a, a)).join("")}</div>
    <section class="credit-hero">
      <p class="lib">Argent apporté par la famille${etat.contribAnnee === "tout" ? "" : ` en ${etat.contribAnnee}`}</p>
      <p class="val num">${mad(total)}</p>
      <p class="sous">Le crédit de la banque n'est pas compté : seules les mensualités payées le sont.</p>
      <div class="contrib-pile" aria-hidden="true">${liste.map((p, i) => `<span style="width:${pct(p.total)}%;background:${["#ffffff", "#9cc4f5", "#fcd34d", "#d8b4fe", "#fda4af", "#a5f3fc"][i % 6]}"></span>`).join("")}</div>
      <div class="contrib-legende">${liste.map((p, i) => `<span><i style="background:${["#ffffff", "#9cc4f5", "#fcd34d", "#d8b4fe", "#fda4af", "#a5f3fc"][i % 6]}"></i>${esc(nomPf(p.id))} ${String(pct(p.total)).replace(".", ",")} %</span>`).join("")}</div>
    </section>
    ${liste.length ? liste.map((p) => `<section class="carte contrib">
      <div class="contrib-tete">
        <span class="contrib-avatar" style="background:${p.coul}">${esc(nomPf(p.id).slice(0, 1).toUpperCase())}</span>
        <div class="cat-info"><h2>${esc(nomPf(p.id))}</h2><span class="aide">${p.nb} versement${p.nb > 1 ? "s" : ""}</span></div>
        <div class="contrib-montant"><strong class="num">${mad(p.total)}</strong><span style="color:${p.coul}">${String(pct(p.total)).replace(".", ",")} %</span></div>
      </div>
      <div class="credit-ligne-temps" aria-hidden="true"><span style="width:${pct(p.total)}%;background:${p.coul}"></span></div>
      <ul class="contrib-detail">${["terrain", "mensualites", "ajouts"].filter((k) => p[k] > 0).map((k) => `<li><span>${LIB_CONTRIB[k]}</span><strong class="num">${mad(p[k])}</strong></li>`).join("")}
        ${etat.contribAnnee === "tout" && solde(p.id) > 0.005 ? `<li class="contrib-reste"><span>Encore dans son portefeuille (pas encore dépensé)</span><strong class="num">${mad(solde(p.id))}</strong></li>` : ""}
      </ul>
    </section>`).join("") : `<section class="carte"><p class="aide">Aucun apport sur cette période.</p></section>`}
    <p class="aide" style="padding:0 .25rem">Calcul : toutes les entrées d'argent de chaque portefeuille (apport et espèces du terrain, mensualités du crédit, ajouts de solde). Les transferts entre portefeuilles ne comptent pas : l'argent reste à celui qui l'a apporté.</p>`;
  $$("[data-annee]").forEach((b) => b.addEventListener("click", () => { etat.contribAnnee = b.dataset.annee; vueContributions(); }));
}

// ============ Vue : Projets ============
document.addEventListener("click", (e) => { if (e.target.closest("#btn-projet")) ouvrirChoixProjet(); });

// Feuille « Changer de projet »
function ouvrirChoixProjet() {
  if (!etat.brut) return;
  const b = etat.brut, pid = projetCourant();
  let dlg = $("#dlg-projets");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dlg-projets"; dlg.className = "feuille"; dlg.setAttribute("aria-labelledby", "dp-titre"); document.body.append(dlg); }
  const ligne = (p) => {
    const ids = new Set(b.pf.filter((w) => (w.projet_id ?? 1) === p.id).map((w) => w.id));
    const solde = b.soldes.filter((s) => ids.has(s.id)).reduce((s, x) => s + Number(x.balance), 0);
    const [c1, , c3] = themeProjet(p.id), actuel = p.id === pid;
    return `<li><button type="button" class="choix-projet ${actuel ? "actuel" : ""}" data-choix-projet="${p.id}" aria-current="${actuel}" style="--c:${c1};--cf:${c3}">
      <span class="cp-av">${esc(p.nom.slice(0, 1).toUpperCase())}</span>
      <span class="cp-txt"><strong>${esc(p.nom)}</strong><span class="aide">${ids.size} portefeuille${ids.size > 1 ? "s" : ""} · <span class="num">${mad(solde)}</span></span></span>
      ${actuel ? `<span class="cp-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>` : ""}
    </button></li>`;
  };
  dlg.innerHTML = `<div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="dp-titre">Changer de projet</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps"><ul class="liste-projets">${etat.projets.map(ligne).join("")}</ul></div>
    ${estAdmin() ? `<div class="feuille-pied"><a class="btn" href="#/projets" data-fermer style="flex:1">${icone("c-construction")}Gérer les projets</a></div>` : ""}`;
  $$("[data-fermer]", dlg).forEach((x) => x.addEventListener("click", () => dlg.close()));
  $$("[data-choix-projet]", dlg).forEach((x) => x.addEventListener("click", () => {
    const id = Number(x.dataset.choixProjet);
    dlg.close();
    if (id !== projetCourant()) { changerProjet(id); toast(`Projet « ${nomProjet()} »`); }
  }));
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.showModal();
}

// Suppression d'un projet : l'administrateur confirme avec son mot de passe
function ouvrirSuppressionProjet(id) {
  if (!estAdmin() || id === 1) return;
  const ids = new Set(etat.brut.pf.filter((w) => w.projet_id === id).map((w) => w.id));
  const nbOps = etat.brut.ops.filter((o) => ids.has(o.wallet_id) && !o.enAttente).length;
  let dlg = $("#dlg-suppr-projet");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dlg-suppr-projet"; dlg.className = "feuille"; dlg.setAttribute("aria-labelledby", "sp-titre"); document.body.append(dlg); }
  dlg.innerHTML = `<form method="dialog" id="form-suppr-projet">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="sp-titre">Supprimer « ${esc(nomProjet(id))} »</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <p>Le projet, ses ${ids.size} portefeuille${ids.size > 1 ? "s" : ""}, ses catégories et ses ${nbOps} opération${nbOps > 1 ? "s" : ""} seront supprimés définitivement. Cette action est irréversible.</p>
      <label class="champ">Votre mot de passe<input name="mdp" type="password" required autocomplete="current-password"></label>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button>
      <button class="btn btn-danger" type="submit">Supprimer le projet</button></div></form>`;
  $$("[data-fermer]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  $("#form-suppr-projet", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, msg = $(".msg", f), btn = e.submitter;
    msg.textContent = "";
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire"; return; }
    if (btn) btn.disabled = true;
    try {
      const { data: s } = await sb.auth.getSession();
      const email = s.session?.user?.email;
      const v = await sb.auth.signInWithPassword({ email, password: f.mdp.value });
      if (v.error) throw new Error("Mot de passe incorrect");
      const { error } = await sb.rpc("mz_supprimer_projet", { p_id: id });
      if (error) throw error;
      if (projetCourant() === id) localStorage.setItem("mz_projet", "1");
      dlg.close();
      toast("Projet supprimé");
      await rafraichir();
    } catch (err) { msg.textContent = erreur(err); if (btn) btn.disabled = false; }
  });
  dlg.showModal();
  setTimeout(() => $("[name=mdp]", dlg)?.focus(), 50);
}

function vueProjets() {
  const admin = estAdmin(), b = etat.brut, pid = projetCourant();
  const stats = (id) => {
    const ids = new Set(b.pf.filter((w) => (w.projet_id ?? 1) === id).map((w) => w.id));
    const ops = b.ops.filter((o) => ids.has(o.wallet_id) && !o.enAttente);
    const dep = ops.filter((o) => o.kind === "depense").reduce((t, o) => t + Number(o.amount), 0);
    const solde = b.soldes.filter((s) => ids.has(s.id)).reduce((t, s) => t + Number(s.balance), 0);
    return { nbPf: ids.size, nbOps: ops.length, dep, solde };
  };
  $("#vue").innerHTML = `
    ${etat.projets.map((p) => {
      const s = stats(p.id), actuel = p.id === pid;
      return `<section class="carte ${actuel ? "projet-carte-wrap" : ""}">
        <div class="projet-carte">
          <span class="contrib-avatar">${esc(p.nom.slice(0, 1).toUpperCase())}</span>
          <div class="cat-info"><h2 style="margin:0">${esc(p.nom)}</h2>
            <div class="projet-chiffres aide"><span>${s.nbPf} portefeuille${s.nbPf > 1 ? "s" : ""}</span><span>${s.nbOps} opération${s.nbOps > 1 ? "s" : ""}</span></div></div>
          ${actuel ? '<span class="badge-payee">Affiché</span>' : ""}
        </div>
        <div class="credit-chiffres" style="margin-top:.75rem">
          <div><span class="aide">Dépenses</span><strong class="num">${mad(s.dep)}</strong></div>
          <div><span class="aide">Solde des portefeuilles</span><strong class="num">${mad(s.solde)}</strong></div>
        </div>
        <div class="projet-actions">
          ${actuel ? "" : `<button class="pilule pilule-pleine" type="button" data-ouvrir-projet="${p.id}">Ouvrir ce projet</button>`}
          ${admin ? `<button class="pilule" type="button" data-renommer-projet="${p.id}">${icone("i-edit")}Renommer</button>` : ""}
          ${admin && p.id !== 1 ? `<button class="pilule pilule-danger" type="button" data-suppr-projet="${p.id}">${icone("i-trash")}Supprimer</button>` : ""}
        </div>
      </section>`;
    }).join("")}
    ${admin ? `<section class="carte">
      <h2 style="margin-bottom:.6rem">Nouveau projet</h2>
      <form id="form-projet" class="pile">
        <label class="champ">Nom du projet<input name="nom" required maxlength="60" placeholder="Ex. : Nouveau chantier" autocomplete="off"></label>
        <label class="champ">Portefeuilles (un nom par ligne)<textarea name="pfs" rows="3" placeholder="Ex. : Caisse&#10;Banque"></textarea></label>
        <p class="aide">Le projet commence vide : ajoutez ses catégories dans « Catégories ». Il n'est visible que par l'administrateur.</p>
        <p class="msg" id="msg-projet" role="alert"></p>
        <button class="btn btn-principal" type="submit">Créer le projet</button>
      </form>
    </section>` : `<p class="aide" style="padding:0 .25rem">Seul l'administrateur peut créer ou renommer un projet.</p>`}`;

  $$("[data-ouvrir-projet]").forEach((bt) => bt.addEventListener("click", () => { changerProjet(Number(bt.dataset.ouvrirProjet)); toast(`Projet « ${nomProjet()} » ouvert`); }));
  $$("[data-renommer-projet]").forEach((bt) => bt.addEventListener("click", async () => {
    const id = Number(bt.dataset.renommerProjet);
    const nom = prompt("Nouveau nom du projet :", nomProjet(id));
    if (!nom || !nom.trim()) return;
    const { error } = await sb.from("projets").update({ nom: nom.trim() }).eq("id", id);
    if (error) return toast(erreur(error));
    toast("Projet renommé"); await rafraichir();
  }));
  $$("[data-suppr-projet]").forEach((bt) => bt.addEventListener("click", () => ouvrirSuppressionProjet(Number(bt.dataset.supprProjet))));
  $("#form-projet")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("button[type=submit]", f), msg = $("#msg-projet");
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire"; return; }
    btn.disabled = true; msg.textContent = "";
    try {
      const { data: proj, error } = await sb.from("projets").insert({ nom: f.nom.value.trim() }).select("id").single();
      if (error) throw error.code === "23505" ? new Error("Un projet porte déjà ce nom") : error;
      const noms = [...new Set(f.pfs.value.split("\n").map((s) => s.trim()).filter(Boolean))];
      if (noms.length) { const r = await sb.from("wallets").insert(noms.map((name) => ({ name, projet_id: proj.id }))); if (r.error) throw r.error; }
      await sb.from("projet_membres").insert({ projet_id: proj.id, user_id: etat.moi.user_id });
      localStorage.setItem("mz_projet", String(proj.id));
      toast("Projet créé");
      await charger();
      location.hash = "#/accueil";
      routeur();
    } catch (err) { msg.textContent = erreur(err); btn.disabled = false; }
  });
}

function vueCredits() {
  etat.creditOuvert ??= null;
  const admin = estAdmin();
  const terrain = etat.terrains[0];
  const fins = terrain ? etat.financements.filter((f) => f.terrain_id === terrain.id) : [];
  const totFin = fins.reduce((t, f) => t + Number(f.montant), 0);
  const resumes = etat.credits.map((c) => ({ c, r: resumeCredit(c) }));
  const tot = (k) => resumes.reduce((t, x) => t + x.r[k], 0);
  const actifs = resumes.filter((x) => x.r.prochaine);
  const parMois = actifs.reduce((t, x) => t + Number(x.r.prochaine.mensualite), 0);
  const emprunte = etat.credits.reduce((t, c) => t + Number(c.montant), 0);
  const pctGlobal = emprunte ? Math.round(((emprunte - tot("restant")) / emprunte) * 100) : 0;
  const anneau = (pct, coul, taille = 92) => {
    const R = 40, L = 2 * Math.PI * R;
    return `<svg class="anneau" width="${taille}" height="${taille}" viewBox="0 0 100 100" role="img" aria-label="${pct} % remboursé">
      <circle cx="50" cy="50" r="${R}" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="10"/>
      <circle cx="50" cy="50" r="${R}" fill="none" stroke="${coul}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(L * pct) / 100} ${L}" transform="rotate(-90 50 50)"/>
      <text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="20" font-weight="800" fill="currentColor">${pct}%</text></svg>`;
  };
  const prochaines = actifs.map((x) => ({ ...x.r.prochaine, nom: x.c.nom, wallet: x.c.wallet_id, credit: x.c })).sort((a, b) => a.date_echeance.localeCompare(b.date_echeance));
  const jours = (d) => Math.round((new Date(`${d}T12:00:00`) - debutJour(new Date())) / 864e5);

  $("#vue").innerHTML = `
    ${resumes.length ? `<section class="credit-hero">
      <div class="credit-hero-haut">
        <div><p class="lib">Capital restant à rembourser</p><p class="val num">${mad(tot("restant"))}</p>
          <p class="sous">sur ${mad(emprunte)} empruntés · ${etat.credits.length} crédit${etat.credits.length > 1 ? "s" : ""}</p></div>
        ${anneau(pctGlobal, "#fff")}
      </div>
      <div class="credit-hero-chiffres">
        <div><span>Par mois</span><strong class="num">${mad(parMois)}</strong></div>
        <div><span>Intérêts et frais payés</span><strong class="num">${mad(tot("fraisPayes"))}</strong></div>
        <div><span>Reste à payer</span><strong class="num">${mad(tot("resteAPayer"))}</strong></div>
      </div>
    </section>` : ""}

    ${prochaines.length ? `<section class="carte">
      <div class="carte-tete"><h2>Prochaines échéances</h2></div>
      <ul class="liste-echeances">${prochaines.map((e) => {
        const j = jours(e.date_echeance);
        const man = estManuel(e.credit), retard = man && j < 0;
        const quand = j === 0 ? "aujourd'hui" : j > 0 ? `dans ${j} jour${j > 1 ? "s" : ""}` : man ? `en retard de ${-j} jour${j < -1 ? "s" : ""}` : "aujourd'hui";
        return `<li class="${retard ? "ech-retard" : ""}"><span class="date-bloc"><strong>${new Date(`${e.date_echeance}T12:00:00`).getDate()}</strong><small>${fMoisCourt.format(new Date(`${e.date_echeance}T12:00:00`))}</small></span>
          <span class="cat-info"><strong>${esc(e.nom)}</strong><span class="aide">Échéance ${e.n} · ${esc(nomPf(e.wallet))} · <span class="${retard ? "txt-retard" : ""}">${quand}</span></span>
            <span class="aide">${esc(libPreteur(e.credit))} · ${man ? "à payer à la main" : "automatique"}</span></span>
          <span class="ech-droite"><strong class="num">${court(e.mensualite)}</strong>${man && admin ? `<button class="pilule pilule-petite" type="button" data-echeance="${e.credit_id}:${e.n}">Payer</button>` : ""}</span></li>`;
      }).join("")}</ul>
      <p class="aide">${prochaines.some((e) => !estManuel(e.credit)) ? "Automatique : enregistrée toute seule le jour de l'échéance (l'argent entre dans le portefeuille puis rembourse le prêteur). " : ""}${prochaines.some((e) => estManuel(e.credit)) ? "Manuel : rien ne se fait tout seul, l'administrateur appuie sur « Payer » quand l'argent est rendu." : ""}</p>
    </section>` : ""}

    ${resumes.map(({ c, r }) => {
      const pct = Math.round((r.nbPayees / (r.nbEch || 1)) * 100);
      const dernierPartiel = r.payees[r.payees.length - 1]?.statut === "partiel" ? r.payees[r.payees.length - 1] : null;
      const ouvert = etat.creditOuvert === c.id;
      const pctCap = Math.round((r.capitalPaye / Number(c.montant)) * 100);
      return `<section class="carte credit">
        <div class="credit-tete">
          ${anneau(pctCap, "#0b7a55", 76)}
          <div class="cat-info"><h2>${esc(c.nom)}</h2>
            <p class="credit-badges"><span class="badge-preteur ${c.preteur_type === "personne" ? "personne" : ""}">${icone(c.preteur_type === "personne" ? "i-user" : "c-banque")}${esc(libPreteur(c))}</span><span class="badge-mode ${estManuel(c) ? "manuel" : ""}">${libMode(c)}</span></p>
            <p class="aide">${mad(c.montant)} · ${r.nbEch} ${estManuel(c) ? `échéance${r.nbEch > 1 ? "s" : ""}` : "mois"}${Number(c.taux_nominal) ? ` · ${String(c.taux_nominal).replace(".", ",")} % HT` : " · sans intérêts"}</p>
            <p class="aide">Payé depuis <strong>${esc(nomPf(c.wallet_id))}</strong> · fin ${dateEch(r.fin.date_echeance)}</p></div>
        </div>
        <div class="credit-ligne-temps" aria-hidden="true"><span style="width:${pct}%"></span></div>
        <p class="aide" style="margin-top:-.4rem"><strong>${r.nbPayees}</strong> / ${r.nbEch} échéances payées${r.partiels.length ? ` · ${r.partiels.length} remboursement${r.partiels.length > 1 ? "s" : ""} libre${r.partiels.length > 1 ? "s" : ""}` : ""} · capital remboursé ${pctCap} %</p>
        <div class="credit-chiffres">
          <div><span class="aide">Capital restant</span><strong class="num">${mad(r.restant)}</strong></div>
          <div><span class="aide">${estManuel(c) && r.aVenir.length === 1 ? "À rendre" : "Mensualité"}</span><strong class="num">${mad(estManuel(c) && r.aVenir.length === 1 ? r.prochaine.mensualite : c.mensualite)}</strong></div>
          <div><span class="aide">Capital remboursé</span><strong class="num">${mad(r.capitalPaye)}</strong></div>
          <div class="frais"><span class="aide">Intérêts, TVA, assurance</span><strong class="num">${mad(r.fraisPayes)}</strong></div>
        </div>
        ${r.prochaine ? (estManuel(c) ? `<div class="credit-prochaine ${jours(r.prochaine.date_echeance) < 0 ? "retard" : ""}">Prochain remboursement : <strong>${dateEch(r.prochaine.date_echeance)}</strong> · ${mad(r.prochaine.mensualite)}${admin ? ` <button class="pilule pilule-petite" type="button" data-echeance="${c.id}:${r.prochaine.n}">Payer / changer la date</button>` : ""}</div>` : "")
          : `<div class="credit-prochaine fini">Crédit entièrement remboursé</div>`}
        <div class="cat-actions" style="padding:0;border:none">
          ${admin && r.prochaine ? `<button class="pilule pilule-ok" type="button" data-remb-credit="${c.id}">${icone("c-pret-retour")}Rembourser un montant</button>` : ""}
          ${admin && dernierPartiel ? `<button class="pilule" type="button" data-annul-remb="${c.id}">${icone("i-x")}Annuler le dernier remboursement (${court(dernierPartiel.capital)})</button>` : ""}
          <button class="pilule" type="button" data-tableau="${c.id}" aria-expanded="${ouvert}">${icone("i-list")}${ouvert ? "Masquer" : "Voir"} le tableau</button>
          ${admin ? `<button class="pilule" type="button" data-modif-credit="${c.id}">${icone("i-edit")}Modifier</button>
          <button class="pilule pilule-danger" type="button" data-suppr-credit="${c.id}">${icone("i-trash")}Supprimer</button>` : ""}
        </div>
        ${ouvert ? `<div class="table-wrap"><table class="tableau-amort">
          <thead><tr><th>N°</th><th>Échéance</th><th class="montant">Mensualité</th><th class="montant">Capital</th><th class="montant">Intérêts HT</th><th class="montant">TVA</th><th class="montant">Assurance</th><th class="montant">Capital restant</th><th>État</th></tr></thead>
          <tbody>${r.ech.map((e) => `<tr class="${e === r.prochaine ? "prochaine" : e.statut === "a_venir" ? "" : "payee"}">
            <td>${e.statut === "partiel" ? "—" : e.n - r.partiels.filter((x) => x.n < e.n).length}</td><td>${dateEch(e.date_echeance)}</td><td class="montant num">${nf.format(e.mensualite)}</td><td class="montant num">${nf.format(e.capital)}</td>
            <td class="montant num">${nf.format(e.interets)}</td><td class="montant num">${nf.format(e.tva)}</td><td class="montant num">${nf.format(e.assurance)}</td>
            <td class="montant num">${nf.format(e.capital_restant)}</td>
            <td>${e.statut === "a_venir" ? (estManuel(c) && admin && e === r.prochaine ? `<button class="pilule pilule-petite" type="button" data-echeance="${c.id}:${e.n}">Prochaine · Payer / date</button>` : e === r.prochaine ? '<span class="badge-attente">Prochaine</span>' : "À venir") : e.statut === "partiel" ? '<span class="badge-payee">Remboursement libre</span>' : '<span class="badge-payee">Payée</span>'}</td></tr>`).join("")}</tbody>
        </table></div>` : ""}
      </section>`;
    }).join("")}

    ${terrain ? `<section class="carte">
      <div class="carte-tete"><h2>${esc(terrain.nom)}</h2><strong class="num">${mad(terrain.prix)}</strong></div>
      <p class="aide">Financement${terrain.notes ? ` · ${esc(terrain.notes)}` : ""}</p>
      <div class="cat-barre-pile" style="margin:.8rem 0;height:12px" aria-hidden="true">${fins.map((f) => `<span style="flex:${Number(f.montant)};background:${(TYPES_FIN[f.type] || TYPES_FIN.cash)[1]}"></span>`).join("")}</div>
      <ul class="fin-liste">${fins.map((f) => {
        const c = etat.credits.find((x) => x.id === f.credit_id);
        const r = c ? resumeCredit(c) : null;
        return `<li><span class="cat-point" style="--c:${(TYPES_FIN[f.type] || TYPES_FIN.cash)[1]}"></span>
          <span class="cat-info"><strong>${esc(f.libelle)}</strong><span class="aide">${(TYPES_FIN[f.type] || TYPES_FIN.cash)[0]}${r ? ` · capital restant ${mad(r.restant)}` : ""}</span></span>
          <span class="cat-montant"><strong class="num">${court(f.montant)}</strong><span class="aide">${Math.round((Number(f.montant) / (totFin || 1)) * 100)} %</span></span></li>`;
      }).join("")}</ul>
    </section>` : ""}

    ${!terrain && !etat.credits.length ? `<p class="carte aide">Aucun crédit enregistré.</p>` : ""}
    ${admin ? `<button class="btn btn-principal" type="button" id="credit-ajout" style="align-self:center">${icone("i-plus")}Ajouter un crédit</button>`
      : `<p class="aide" style="text-align:center">Seul l'administrateur peut ajouter ou modifier un crédit.</p>`}`;

  $("#credit-ajout")?.addEventListener("click", ouvrirAjoutCredit);
  $$("[data-modif-credit]").forEach((b) => b.addEventListener("click", () => ouvrirModifCredit(etat.credits.find((x) => x.id === Number(b.dataset.modifCredit)))));
  $$("[data-suppr-credit]").forEach((b) => b.addEventListener("click", async () => {
    const c = etat.credits.find((x) => x.id === Number(b.dataset.supprCredit));
    if (!c || !confirm(`Supprimer « ${c.nom} », son tableau et toutes ses opérations (entrée du crédit, mensualités) ? Cette action est définitive.`)) return;
    const { error } = await sb.rpc("mz_supprimer_credit", { p_id: c.id });
    if (error) return toast(erreur(error));
    toast("Crédit supprimé"); await rafraichir();
  }));
  $$("[data-remb-credit]").forEach((b) => b.addEventListener("click", () => ouvrirRembCredit(etat.credits.find((x) => x.id === Number(b.dataset.rembCredit)))));
  $$("[data-annul-remb]").forEach((b) => b.addEventListener("click", async () => {
    const c = etat.credits.find((x) => x.id === Number(b.dataset.annulRemb));
    if (!c || !confirm(`Annuler le dernier remboursement libre de « ${c.nom} » ? Ses opérations sont supprimées et le tableau est recalculé.`)) return;
    if (!navigator.onLine) return toast("Connexion internet nécessaire.");
    b.disabled = true;
    const { error } = await sb.rpc("mz_annuler_remboursement_credit", { p_credit: c.id });
    b.disabled = false;
    if (error) return toast(erreur(error));
    vibrer(); toast("Remboursement annulé"); await rafraichir();
  }));
  $$("[data-echeance]").forEach((b) => b.addEventListener("click", () => {
    const [cid, n] = b.dataset.echeance.split(":").map(Number);
    ouvrirEcheance(etat.credits.find((x) => x.id === cid), etat.echeances.find((e) => e.credit_id === cid && e.n === n));
  }));
  $$("[data-tableau]").forEach((b) => b.addEventListener("click", () => {
    const id = Number(b.dataset.tableau);
    etat.creditOuvert = etat.creditOuvert === id ? null : id;
    vueCredits();
    if (etat.creditOuvert) $(".tableau-amort tr.prochaine")?.scrollIntoView({ block: "center" });
  }));
}

// Rembourser le montant qu'on veut (admin) : tout ou une partie du capital restant.
// La mensualité ne change pas : le reste du tableau est recalculé et la durée raccourcit.
function ouvrirRembCredit(c) {
  if (!c || !estAdmin()) return;
  const r = resumeCredit(c);
  if (!r.prochaine) return;
  let d = $("#dlg-remb-credit");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-remb-credit"; d.className = "feuille"; d.setAttribute("aria-labelledby", "remb-credit-titre"); document.body.append(d); }
  const auj = isoJour(new Date()), reste = Number(r.restant);
  d.innerHTML = `<form id="form-remb-credit">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="remb-credit-titre">Rembourser un montant</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <p><strong>${esc(c.nom)}</strong> · ${esc(libPreteur(c))}<br>Capital restant : <strong class="num">${mad(reste)}</strong><br><span class="aide">Depuis le portefeuille : ${esc(nomPf(c.wallet_id))}</span></p>
      <div class="grille2">
        <label class="champ">Montant (${DEVISE})<input name="montant" type="number" inputmode="decimal" min="0.01" step="0.01" max="${reste}" required></label>
        <label class="champ">Date<input name="date" type="date" value="${auj}" max="${auj}" required></label>
      </div>
      <div class="filtre-bar"><button class="pilule" type="button" data-val="${reste}">Tout (${court(reste)})</button><button class="pilule" type="button" data-val="${Math.round(reste * 50) / 100}">La moitié</button></div>
      <label class="champ">Note (facultatif)<input name="notes" maxlength="200" dir="auto" placeholder="ex. en espèces"></label>
      <p class="aide">Vous pouvez rendre n'importe quel montant, pas forcément toute l'échéance. Il est retiré du capital restant${Number(c.taux_nominal) ? " (les intérêts baissent aussi)" : ""} ; la mensualité reste la même et le crédit finit plus tôt. Une erreur ? « Annuler le dernier remboursement » remet tout comme avant.</p>
      <p class="aide" data-apercu></p>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button><button class="btn btn-principal" type="submit">Rembourser</button></div></form>`;
  const f = $("#form-remb-credit", d), msg = $(".msg", f);
  const apercu = () => {
    const m = Number(f.montant.value);
    $("[data-apercu]", f).innerHTML = m > 0 && m <= reste ? `Après ce remboursement : capital restant <strong class="num">${mad(reste - m)}</strong>${reste - m <= 0.005 ? " · crédit soldé" : ""}` : "";
  };
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  $$("[data-val]", f).forEach((b) => b.addEventListener("click", () => { f.montant.value = b.dataset.val; apercu(); }));
  f.montant.addEventListener("input", apercu);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    const montant = Number(String(f.montant.value).replace(",", "."));
    if (!(montant > 0)) { msg.textContent = "Montant invalide."; return; }
    if (montant > reste + 0.001) { msg.textContent = `Le montant dépasse le capital restant (${mad(reste)}).`; return; }
    const btn = $("[type=submit]", f); btn.disabled = true; msg.textContent = "";
    const { error } = await sb.rpc("mz_rembourser_credit", { p_credit: c.id, p_montant: montant, p_date: f.date.value, p_notes: f.notes.value.trim() || null });
    btn.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    vibrer(); d.close();
    toast(montant >= reste - 0.005 ? "Crédit entièrement remboursé" : `Remboursement de ${mad(montant)} enregistré`);
    await rafraichir();
  });
  d.showModal();
  f.montant.focus();
}

// Modifier le nom ou le portefeuille d'un crédit (admin) : s'applique aux prochaines échéances
function ouvrirModifCredit(c) {
  if (!c || !estAdmin()) return;
  let d = $("#dlg-credit-modif");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-credit-modif"; d.className = "feuille"; d.setAttribute("aria-labelledby", "credit-modif-titre"); document.body.append(d); }
  d.innerHTML = `<form id="form-credit-modif">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="credit-modif-titre">Modifier le crédit</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <label class="champ">Nom du crédit<input name="nom" required value="${esc(c.nom)}"></label>
      ${champsPreteur(c)}
      <label class="champ">Payé depuis le portefeuille<select name="wallet">${etat.portefeuilles.map((w) => `<option value="${w.id}" ${w.id === c.wallet_id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
      <p class="aide">Le portefeuille et le mode choisis s'appliquent aux prochaines échéances. Les échéances déjà enregistrées ne changent pas. En passant en automatique, les échéances en retard sont enregistrées au prochain passage (chaque matin).</p>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button><button class="btn btn-principal" type="submit">Enregistrer</button></div></form>`;
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  brancherPreteur($("#form-credit-modif", d));
  $("#form-credit-modif", d).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from("credits").update({ nom: f.nom.value.trim(), wallet_id: Number(f.wallet.value), ...valeursPreteur(f) }).eq("id", c.id);
    if (error) { $(".msg", f).textContent = erreur(error); return; }
    d.close(); toast("Crédit modifié"); await rafraichir();
  });
  d.showModal();
}

// Champs « Prêteur » et « Remboursement » (ajout et modification d'un crédit)
function champsPreteur(c = {}) {
  const type = c.preteur_type || "banque", mode = c.mode_remboursement || "auto";
  const seg = (nom, val, lib, actuel) => `<label><input type="radio" name="${nom}" value="${val}" ${actuel === val ? "checked" : ""}><span>${lib}</span></label>`;
  return `<div class="champ"><span>Prêteur</span><div class="segment segment-2" role="radiogroup" aria-label="Prêteur">${seg("preteur", "banque", "Banque", type)}${seg("preteur", "personne", "Personne", type)}</div></div>
      <label class="champ"><span data-lib-preteur>${type === "personne" ? "Nom de la personne" : "Nom de la banque (facultatif)"}</span><input name="preteur_nom" maxlength="60" value="${esc(c.preteur_nom || "")}" placeholder="${type === "personne" ? "ex. Ahmed" : "ex. CIH Bank"}" ${type === "personne" ? "required" : ""}></label>
      <div class="champ"><span>Remboursement</span><div class="segment segment-2" role="radiogroup" aria-label="Remboursement">${seg("mode", "auto", "Automatique", mode)}${seg("mode", "manuel", "Manuel", mode)}</div></div>
      <p class="aide" data-aide-mode>${mode === "manuel" ? AIDE_MODE.manuel : AIDE_MODE.auto}</p>`;
}
const AIDE_MODE = {
  auto: "Automatique : chaque échéance est payée toute seule depuis le portefeuille, à la date prévue (comme un prélèvement de la banque).",
  manuel: "Manuel : vous choisissez quand rendre l'argent. Rien ne se fait tout seul : l'application rappelle la date, puis vous appuyez sur « Payer ». Chaque date peut être changée.",
};
function brancherPreteur(f, auChangement = () => {}) {
  f.addEventListener("change", (e) => {
    if (e.target.name === "preteur") {
      const p = e.target.value === "personne";
      $("[data-lib-preteur]", f).textContent = p ? "Nom de la personne" : "Nom de la banque (facultatif)";
      f.preteur_nom.placeholder = p ? "ex. Ahmed" : "ex. CIH Bank";
      f.preteur_nom.required = p;
    }
    if (e.target.name === "mode") $("[data-aide-mode]", f).textContent = AIDE_MODE[e.target.value];
    if (e.target.name === "preteur" || e.target.name === "mode") auChangement(e.target.name, e.target.value);
  });
}
const valeursPreteur = (f) => ({ preteur_type: f.preteur.value, preteur_nom: f.preteur_nom.value.trim() || null, mode_remboursement: f.mode.value });

// Une échéance (mode manuel) : la marquer payée ou changer sa date (admin)
function ouvrirEcheance(c, e) {
  if (!c || !e || !estAdmin() || e.statut !== "a_venir") return;
  const rc = resumeCredit(c), numEch = e.n - rc.partiels.filter((x) => x.n < e.n).length;
  let d = $("#dlg-echeance");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-echeance"; d.className = "feuille"; d.setAttribute("aria-labelledby", "ech-titre"); document.body.append(d); }
  const auj = isoJour(new Date());
  d.innerHTML = `<form id="form-echeance">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="ech-titre">Échéance ${numEch} / ${rc.nbEch}</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <p><strong>${esc(c.nom)}</strong> · ${esc(libPreteur(c))}<br><span class="num" style="font-size:1.3rem;font-weight:800">${mad(e.mensualite)}</span> à rendre depuis <strong>${esc(nomPf(c.wallet_id))}</strong></p>
      <h3>Changer la date prévue</h3>
      <div class="grille2"><label class="champ">Date prévue<input name="date" type="date" value="${e.date_echeance}" required></label>
        <button class="btn" type="button" data-ech-date style="align-self:end">Enregistrer la date</button></div>
      <h3>Marquer comme payée</h3>
      <div class="grille2"><label class="champ">Payée le<input name="payee" type="date" value="${auj}" max="${auj}"></label>
        <button class="btn btn-principal" type="button" data-ech-payer style="align-self:end">Payée</button></div>
      <p class="aide">« Payée » ajoute l'opération dans le portefeuille (remboursement de ${mad(e.capital)}${Number(e.interets) + Number(e.tva) + Number(e.assurance) > 0 ? ` + ${mad(Number(e.interets) + Number(e.tva) + Number(e.assurance))} d'intérêts et frais` : ""}).</p>
      <p class="msg" role="alert"></p>
    </div></form>`;
  const f = $("#form-echeance", d), msg = $(".msg", f);
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  const action = async (b, fn, ok) => {
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    b.disabled = true; msg.textContent = "";
    const { error } = await fn();
    b.disabled = false;
    if (error) { msg.textContent = erreur(error); return; }
    d.close(); toast(ok); await rafraichir();
  };
  $("[data-ech-date]", f).addEventListener("click", (ev) => {
    if (!f.date.value) { msg.textContent = "Choisissez une date."; return; }
    action(ev.currentTarget, () => sb.rpc("mz_changer_date_echeance", { p_credit: c.id, p_n: e.n, p_date: f.date.value }), "Date modifiée");
  });
  $("[data-ech-payer]", f).addEventListener("click", (ev) => {
    action(ev.currentTarget, () => sb.rpc("mz_payer_echeance", { p_credit: c.id, p_n: e.n, p_date: f.payee.value || null }), "Échéance payée");
  });
  d.showModal();
}

// Mensualité TTC calculée comme la banque : taux HT + TVA sur intérêts + assurance sur capital restant
function mensualiteCalculee(montant, taux, nb, tva, assur) {
  const r = (taux / 1200) * (1 + tva / 100) + assur / 100;
  if (!(montant > 0) || !(nb > 0)) return 0;
  return r === 0 ? montant / nb : (montant * r) / (1 - Math.pow(1 + r, -nb));
}
function ouvrirAjoutCredit() {
  let d = $("#dlg-credit");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg-credit"; d.className = "feuille"; d.setAttribute("aria-labelledby", "credit-titre"); document.body.append(d); }
  const auj = new Date();
  const prochain26 = isoJour(new Date(auj.getFullYear(), auj.getMonth() + (auj.getDate() > 26 ? 1 : 0), 26));
  d.innerHTML = `<form id="form-credit">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="credit-titre">Ajouter un crédit</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <label class="champ">Nom du crédit<input name="nom" required placeholder="ex. Crédit 3 (Hicham)"></label>
      ${champsPreteur()}
      <div class="grille2">
        <label class="champ">Montant emprunté (DH)<input name="montant" type="number" inputmode="decimal" step="0.01" min="1" required></label>
        <label class="champ"><span data-lib-nb>Durée (mois)</span><input name="nb" type="number" inputmode="numeric" min="1" max="600" required value="120"></label>
        <label class="champ">Taux nominal HT (%/an)<input name="taux" type="number" inputmode="decimal" step="0.001" min="0" required value="4.2"></label>
        <label class="champ"><span data-lib-premiere>1re échéance</span><input name="premiere" type="date" required value="${prochain26}"></label>
        <label class="champ" data-frais-banque>TVA sur intérêts (%)<input name="tva" type="number" inputmode="decimal" step="0.01" min="0" value="10"></label>
        <label class="champ" data-frais-banque>Assurance (% du capital restant / mois)<input name="assur" type="number" inputmode="decimal" step="0.0001" min="0" value="0.0275"></label>
      </div>
      <label class="champ">Mensualité TTC (DH) — laisser vide pour la calculer<input name="mensualite" type="number" inputmode="decimal" step="0.01" min="0" placeholder="calculée automatiquement"></label>
      <p class="aide" id="credit-apercu"></p>
      <label class="champ">Payé depuis le portefeuille<select name="wallet" required>${etat.portefeuilles.filter((w) => w.is_active).map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select></label>
      <label style="display:flex;gap:.6rem;align-items:center;font-weight:600"><input type="checkbox" name="entree" checked style="width:22px;min-height:22px">Ajouter l'argent du crédit comme entrée dans ce portefeuille</label>
      <label class="champ" id="champ-deblocage"><span data-lib-deblocage>Date où la banque a versé l'argent</span><input name="deblocage" type="date"></label>
      <p class="aide">À chaque échéance : entrée « Versement mensuel pour le crédit », puis remboursement du prêteur (capital, et intérêts ou frais s'il y en a). En automatique, les échéances déjà passées sont enregistrées tout de suite.</p>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied"><span class="espace"></span><button class="btn" type="button" data-fermer>Annuler</button><button class="btn btn-principal" type="submit">Créer le crédit</button></div></form>`;
  const f = $("#form-credit", d);
  const num = (n) => Number(String(f[n].value).replace(",", "."));
  const apercu = () => {
    const m = f.mensualite.value ? num("mensualite") : mensualiteCalculee(num("montant"), num("taux"), num("nb"), num("tva"), num("assur"));
    const total = m * num("nb");
    $("#credit-apercu", d).innerHTML = m > 0 ? `Mensualité : <strong>${mad(m)}</strong> · total remboursé ≈ ${mad(total)} · coût du crédit ≈ <strong>${mad(total - num("montant"))}</strong>` : "";
    if (!f.deblocage.dataset.touche && f.premiere.value) { const p = new Date(`${f.premiere.value}T12:00:00`); p.setMonth(p.getMonth() - 1); f.deblocage.value = isoJour(p); }
    $("#champ-deblocage", d).hidden = !f.entree.checked;
  };
  f.addEventListener("input", (e) => { if (e.target.name === "deblocage") f.deblocage.dataset.touche = "1"; apercu(); });
  const majPreteur = () => {
    const pers = f.preteur.value === "personne", man = f.mode.value === "manuel";
    $$("[data-frais-banque]", f).forEach((x) => (x.hidden = pers));
    if (pers) { f.tva.value = 0; f.assur.value = 0; } else if (Number(f.tva.value) === 0 && Number(f.assur.value) === 0) { f.tva.value = 10; f.assur.value = 0.0275; }
    $("[data-lib-nb]", f).textContent = man ? "Nombre de remboursements" : "Durée (mois)";
    $("[data-lib-premiere]", f).textContent = man ? "1er remboursement prévu" : "1re échéance";
    $("[data-lib-deblocage]", f).textContent = pers ? "Date où la personne a prêté l'argent" : "Date où la banque a versé l'argent";
    apercu();
  };
  brancherPreteur(f, (nom, val) => {
    if (nom === "preteur" && val === "personne") { f.taux.value = 0; if (f.mode.value === "auto") { f.querySelector("[name=mode][value=manuel]").checked = true; $("[data-aide-mode]", f).textContent = AIDE_MODE.manuel; } if (f.nb.value === "120") f.nb.value = 1; }
    if (nom === "preteur" && val === "banque") { if (Number(f.taux.value) === 0) f.taux.value = 4.2; }
    majPreteur();
  });
  apercu();
  $$("[data-fermer]", d).forEach((b) => b.addEventListener("click", () => d.close()));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $(".msg", f), btn = $("button[type=submit]", f);
    if (!navigator.onLine) { msg.textContent = "Connexion internet nécessaire."; return; }
    btn.disabled = true; btn.textContent = "Création…"; msg.textContent = "";
    const { error } = await sb.rpc("mz_creer_credit", {
      p_nom: f.nom.value.trim(), p_montant: num("montant"), p_taux: num("taux"), p_nb: Math.round(num("nb")), p_premiere: f.premiere.value,
      p_wallet: Number(f.wallet.value), p_mensualite: f.mensualite.value ? num("mensualite") : null,
      p_tva_pct: num("tva") || 0, p_assurance_pct: num("assur") || 0,
      p_date_deblocage: f.entree.checked && f.deblocage.value ? f.deblocage.value : null, p_ajouter_entree: f.entree.checked,
      p_preteur_type: f.preteur.value, p_preteur_nom: f.preteur_nom.value.trim() || null, p_mode: f.mode.value,
    });
    btn.disabled = false; btn.textContent = "Créer le crédit";
    if (error) { msg.textContent = erreur(error); return; }
    d.close(); toast("Crédit ajouté"); await rafraichir();
  });
  d.showModal();
  f.nom.focus();
}

// ============ Détail d'une opération ============
const dlgDetail = $("#dlg-detail");
async function ouvrirDetail(id) {
  const o = etat.operations.find((x) => String(x.id) === String(id));
  if (!o) return;
  const s = signe(o, 0);
  const auteur = etat.membres.find((m) => m.user_id === o.created_by);
  const photos = etat.photos.get(o.id) || [];
  const lignes = [
    ["Type", o.pret_id ? `<span class="badge b-${o.kind}">${o.kind === "entree" ? "Remboursement reçu" : "Prêt accordé"}</span>` : `<span class="badge b-${o.kind}">${TYPES[o.kind]}</span>`],
    o.pret_id ? [o.kind === "entree" ? "Rendu par" : "Prêté à", esc(o.category)] : null,
    [o.kind === "transfert" ? "De" : "Portefeuille", esc(nomPf(o.wallet_id))],
    o.kind === "transfert" ? ["Vers", esc(nomPf(o.to_wallet_id))] : null,
    o.kind === "depense" ? ["Catégorie", esc(o.main_category || "—")] : null,
    o.kind === "depense" && o.category && o.category !== o.main_category ? ["Sous-catégorie", esc(o.category)] : null,
    ["Date", esc(fDateHeure.format(new Date(o.occurred_at)))],
    auteur ? ["Saisi par", esc(auteur.display_name || identifiant(auteur))] : null,
  ].filter(Boolean);
  dlgDetail.innerHTML = `
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="det-titre">Détail</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <div class="det-entete">${pastille(styleCat(o))}
        <div class="det-montant num ${o.kind === "transfert" ? "neutre" : s < 0 ? "neg" : "pos"}">${o.kind === "transfert" ? "" : s < 0 ? "−" : "+"}${mad(o.amount)}</div>
      </div>
      <dl class="det-liste">${lignes.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      ${o.enAttente ? `<p class="det-attente${o.erreurSync ? " erreur" : ""}">${o.erreurSync ? `Refusée par le serveur : ${esc(o.erreurSync)}` : "Enregistrée sur le téléphone. Elle sera envoyée automatiquement dès que la connexion revient."}</p>` : ""}
      ${o.notes ? `<div class="det-notes" dir="auto">${esc(o.notes)}</div>` : ""}
      ${photos.length ? `<div><p class="champ-titre">Photos (${photos.length})</p><div class="photos" id="det-photos">${photos.map((p) => `<div class="photo"><img data-path="${esc(p.path)}" alt="Justificatif"></div>`).join("")}</div></div>` : ""}
    </div>
    <div class="feuille-pied">${o.enAttente || o.pret_id || peutDupliquer(o) || peutModifier(o) ? "" : `<button class="btn" type="button" data-fermer>Fermer</button>`}
      ${o.enAttente ? `<button class="btn btn-danger" type="button" id="det-annuler">${icone("i-trash")}Supprimer</button>` : ""}
      ${o.pret_id ? `<button class="btn btn-principal" type="button" id="det-pret">${icone("c-pret")}Voir le prêt</button>` : ""}
      ${peutDupliquer(o) ? `<button class="btn" type="button" id="det-dupliquer">${icone("i-copie")}Dupliquer</button>` : ""}
      ${peutModifier(o) ? `<button class="btn btn-principal" type="button" id="det-modifier">${icone("i-edit")}Modifier</button>` : ""}</div>`;
  $$("[data-fermer]", dlgDetail).forEach((b) => b.addEventListener("click", () => dlgDetail.close()));
  $("#det-modifier")?.addEventListener("click", () => { dlgDetail.close(); ouvrirEdition(o); });
  $("#det-pret")?.addEventListener("click", () => { dlgDetail.close(); etat.pretOuvert = o.pret_id; location.hash = "#/prets"; });
  $("#det-dupliquer")?.addEventListener("click", () => { dlgDetail.close(); ouvrirEdition(null, o); });
  $("#det-annuler")?.addEventListener("click", async () => {
    if (!confirm("Supprimer cette opération qui n'a pas encore été envoyée ?")) return;
    await fileRetirer(String(o.id).slice(2)); dlgDetail.close(); toast("Opération supprimée"); await rafraichir();
  });
  dlgDetail.showModal();
  if (photos.length) await afficherVignettes($("#det-photos"), photos.map((p) => p.path));
}

async function urlsSignees(paths) {
  if (!paths.length) return {};
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) { toast(erreur(error)); return {}; }
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}
async function afficherVignettes(racine, paths) {
  const urls = await urlsSignees(paths);
  $$("img[data-path]", racine).forEach((img) => {
    const u = urls[img.dataset.path];
    if (!u) return;
    img.src = u;
    img.addEventListener("click", () => voirPhoto(u));
  });
}
const dlgPhoto = $("#dlg-photo");
function voirPhoto(url) { $("img", dlgPhoto).src = url; dlgPhoto.showModal(); }
$("[data-fermer]", dlgPhoto).addEventListener("click", () => dlgPhoto.close());
dlgPhoto.addEventListener("click", (e) => { if (e.target === dlgPhoto) dlgPhoto.close(); });

// ============ Édition d'une opération ============
const dlg = $("#dlg-op"), formOp = $("#form-op");
let opEnCours = null;
let photosNouvelles = [];   // {file, url}
let photosASupprimer = [];  // {id, path}

function remplirSelectPf(select, { seulementMien = false, vide = false } = {}) {
  const liste = etat.portefeuilles.filter((w) => w.is_active || (opEnCours && [opEnCours.wallet_id, opEnCours.to_wallet_id].includes(w.id)));
  const choix = ordrePf(seulementMien ? liste.filter((w) => pfsSaisie().has(w.id)) : liste);
  select.innerHTML = (vide ? '<option value="">— Choisir —</option>' : "") + choix.map((w) => `<option value="${w.id}">${esc(nomPf(w.id))}${comptesDe(w.id).length ? " (sans compte)" : ""}</option>`).join("");
}

function rendreGrilleCats(selection) {
  const mains = principalesDepense();
  if (selection && !mains.includes(selection)) mains.push(selection);
  $("#grille-cats").innerHTML = mains.map((m) => `<button type="button" class="cat-choix" role="radio" aria-checked="${m === selection}" data-main="${esc(m)}">${pastille(styleMain(m), true)}<span>${esc(m)}</span></button>`).join("")
    + `<button type="button" class="cat-choix" role="radio" aria-checked="false" data-main="__nouvelle">${pastille(["i-plus", "#94a3b8"], true)}<span>Nouvelle</span></button>`;
  $$("#grille-cats [data-main]").forEach((b) => b.addEventListener("click", () => choisirCat(b.dataset.main)));
}
// Dernières combinaisons catégorie / sous-catégorie utilisées (les miennes d'abord)
function categoriesRecentes(n = 6) {
  const vus = new Set(), res = [];
  const ops = etat.operations.filter((o) => o.kind === "depense" && o.main_category && !o.credit_id);
  const miennes = ops.filter((o) => o.created_by === etat.moi?.user_id || mesPfs().has(o.wallet_id));
  for (const o of [...miennes, ...ops]) {
    const cle = `${o.main_category}\u0000${o.category}`;
    if (vus.has(cle)) continue;
    vus.add(cle); res.push({ main: o.main_category, sous: o.category && o.category !== o.main_category ? o.category : "" });
    if (res.length >= n) break;
  }
  return res;
}
function rendreRecents() {
  const zone = $("#recents-cats");
  const r = opEnCours || formOp.main_category.value ? [] : categoriesRecentes();
  zone.hidden = !r.length;
  $(".puces", zone).innerHTML = r.map((x, i) => `<button type="button" class="puce" data-recent="${i}" style="--c:${styleMain(x.main)[1]}"><i aria-hidden="true"></i>${esc(x.sous || x.main)}</button>`).join("");
  $$("[data-recent]", zone).forEach((b) => b.addEventListener("click", () => {
    const x = r[Number(b.dataset.recent)];
    choisirCat(x.main); formOp.category.value = x.sous; rendrePucesSous(); vibrer();
    $$("[data-recent]", zone).forEach((y) => y.setAttribute("aria-pressed", String(y === b)));
  }));
}
function rendrePucesSous() {
  const main = formOp.main_category.value;
  const sous = [...new Set(etat.categories.filter((c) => c.main === main && c.name !== main).map((c) => c.name))].sort((a, b) => a.localeCompare(b, "fr"));
  const z = $("#puces-sous");
  z.hidden = !sous.length;
  z.innerHTML = sous.map((s) => `<button type="button" class="puce" aria-pressed="${s === formOp.category.value}" data-sous="${esc(s)}">${esc(s)}</button>`).join("");
  $$("[data-sous]", z).forEach((b) => b.addEventListener("click", () => {
    formOp.category.value = formOp.category.value === b.dataset.sous ? "" : b.dataset.sous;
    rendrePucesSous(); vibrer(8);
  }));
}
function choisirCat(main) {
  $$("#grille-cats [data-main]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.main === main)));
  const nouvelle = main === "__nouvelle";
  $("#champ-nouvelle-cat").hidden = !nouvelle;
  formOp.main_category.value = nouvelle ? "" : main;
  if (nouvelle) formOp.nouvelle_cat.focus();
  majSousCategories();
  rendrePucesSous();
}
function majSousCategories() {
  const main = formOp.main_category.value || formOp.nouvelle_cat.value.trim();
  const sous = etat.categories.filter((c) => c.main === main).map((c) => c.name);
  $("#liste-sous").innerHTML = [...new Set(sous)].map((n) => `<option value="${esc(n)}">`).join("");
}
function majTypeOp() {
  const kind = formOp.kind.value;
  $$("[data-pour]", formOp).forEach((el) => (el.hidden = el.dataset.pour !== kind));
  $("#lib-pf").textContent = kind === "transfert" ? "De" : "Portefeuille";
}

function rendrePhotosEdition() {
  const zone = $("#photos-op"), ajout = $(".photo-ajout", zone);
  $$(".photo", zone).forEach((p) => p.remove());
  const existantes = (opEnCours ? etat.photos.get(opEnCours.id) || [] : []).filter((p) => !photosASupprimer.some((x) => x.id === p.id));
  const html = existantes.map((p) => `<div class="photo"><img data-path="${esc(p.path)}" alt="Justificatif"><button type="button" class="suppr" data-suppr-ex="${p.id}" aria-label="Retirer la photo">${icone("i-x")}</button></div>`).join("")
    + photosNouvelles.map((p, i) => `<div class="photo"><img src="${p.url}" alt="Nouvelle photo"><button type="button" class="suppr" data-suppr-nv="${i}" aria-label="Retirer la photo">${icone("i-x")}</button></div>`).join("");
  ajout.insertAdjacentHTML("beforebegin", html);
  $$("[data-suppr-ex]", zone).forEach((b) => b.addEventListener("click", () => { photosASupprimer.push(existantes.find((p) => p.id === Number(b.dataset.supprEx))); rendrePhotosEdition(); }));
  $$("[data-suppr-nv]", zone).forEach((b) => b.addEventListener("click", () => { URL.revokeObjectURL(photosNouvelles[b.dataset.supprNv].url); photosNouvelles.splice(Number(b.dataset.supprNv), 1); rendrePhotosEdition(); }));
  $$(".photo img[src]", zone).forEach((img) => img.addEventListener("click", () => voirPhoto(img.src)));
  if (existantes.length) afficherVignettes(zone, existantes.map((p) => p.path));
}
$("#input-photos").addEventListener("change", (e) => {
  for (const file of e.target.files) {
    if (!file.type.startsWith("image/")) continue;
    if (photosNouvelles.length >= 10) { toast("10 photos maximum par envoi"); break; }
    photosNouvelles.push({ file, url: URL.createObjectURL(file) });
  }
  e.target.value = "";
  rendrePhotosEdition();
});
$(".photo-ajout").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#input-photos").click(); } });

// Réduit une image (max 1600 px, JPEG) avant l'envoi
async function compresser(file) {
  const original = { blob: file, ext: (file.name.split(".").pop() || "jpg").toLowerCase(), type: file.type || "image/jpeg" };
  try {
    const bmp = await createImageBitmap(file);
    const ratio = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * ratio); c.height = Math.round(bmp.height * ratio);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? { blob, ext: "jpg", type: "image/jpeg" } : original;
  } catch { return original; }
}
async function envoyerPhotos(txId) {
  let echecs = 0;
  for (const p of photosNouvelles) {
    const { blob, ext, type } = await compresser(p.file);
    const path = `${txId}/${crypto.randomUUID()}.${ext}`;
    const up = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
    if (up.error) { echecs++; console.error(up.error); continue; }
    const { error } = await sb.from("transaction_photos").insert({ transaction_id: txId, path });
    if (error) { echecs++; await sb.storage.from(BUCKET).remove([path]); }
  }
  for (const p of photosASupprimer) {
    await sb.storage.from(BUCKET).remove([p.path]);
    await sb.from("transaction_photos").delete().eq("id", p.id);
  }
  return echecs;
}

// ============ Calculatrice du montant ============
// Évalue « 1200+350*2 », « 1 500,50 × 3 », « (200+50)/2 »… sans eval(). Renvoie NaN si invalide.
function calculer(texte) {
  const src = String(texte ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(/,/g, ".").replace(/[×xX]/g, "*").replace(/÷|:/g, "/").replace(/[−–]/g, "-");
  if (!src) return NaN;
  let i = 0;
  const nombre = () => {
    const m = /^\d+\.?\d*|^\.\d+/.exec(src.slice(i));
    if (!m) throw 0;
    i += m[0].length; return Number(m[0]);
  };
  const facteur = () => {
    if (src[i] === "-") { i++; return -facteur(); }
    if (src[i] === "+") { i++; return facteur(); }
    if (src[i] === "(") { i++; const v = somme(); if (src[i] !== ")") throw 0; i++; return v; }
    return nombre();
  };
  const terme = () => {
    let v = facteur();
    while (src[i] === "*" || src[i] === "/") { const op = src[i++]; const w = facteur(); v = op === "*" ? v * w : v / w; }
    return v;
  };
  function somme() {
    let v = terme();
    while (src[i] === "+" || src[i] === "-") { const op = src[i++]; const w = terme(); v = op === "+" ? v + w : v - w; }
    return v;
  }
  try { const v = somme(); return i === src.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN; } catch { return NaN; }
}
const estCalcul = (t) => /\d\s*[-+*/×÷x:−]\s*[\d(]|[()]/.test(String(t).replace(/^\s*[-+]/, ""));
const ecrireMontant = (v) => String(v).replace(".", ",");
function majApercuCalc() {
  const t = formOp.amount.value, ap = $("#calc-apercu");
  formOp.amount.classList.toggle("long", t.length > 7);
  if (!estCalcul(t)) { ap.textContent = ""; return; }
  const v = calculer(t);
  ap.textContent = Number.isNaN(v) ? "Calcul incomplet" : `= ${mad(v)}`;
  ap.classList.toggle("erreur", Number.isNaN(v));
}
function basculerCalc(ouvrir = $("#calc").hidden) {
  $("#calc").hidden = !ouvrir;
  $("#btn-calc").setAttribute("aria-expanded", String(ouvrir));
  // Clavier du téléphone masqué quand la calculatrice est ouverte
  formOp.amount.inputMode = ouvrir ? "none" : "decimal";
  if (ouvrir) formOp.amount.blur();
}
$("#btn-calc").addEventListener("click", () => { basculerCalc(); vibrer(8); });
$("#calc").addEventListener("click", (e) => {
  const b = e.target.closest("[data-calc]");
  if (!b) return;
  const k = b.dataset.calc, champ = formOp.amount;
  if (k === "C") champ.value = "";
  else if (k === "⌫") champ.value = champ.value.slice(0, -1);
  else if (k === "=") { const v = calculer(champ.value); if (!Number.isNaN(v)) champ.value = ecrireMontant(v); else { toast("Calcul incomplet"); return; } }
  else if (/[-+*/]/.test(k) && /[-+*/]$/.test(champ.value)) champ.value = champ.value.slice(0, -1) + k; // remplace l'opérateur précédent
  else champ.value += k;
  vibrer(6); majApercuCalc();
});
formOp.amount.addEventListener("input", majApercuCalc);
// Calcul fait automatiquement en quittant le champ
formOp.amount.addEventListener("change", () => {
  if (!estCalcul(formOp.amount.value)) return;
  const v = calculer(formOp.amount.value);
  if (!Number.isNaN(v)) { formOp.amount.value = ecrireMontant(v); majApercuCalc(); }
});

// op : opération à modifier ; modele : opération à dupliquer (nouvelle opération pré-remplie, datée de maintenant)
function ouvrirEdition(op = null, modele = null) {
  opEnCours = op;
  photosNouvelles.forEach((p) => URL.revokeObjectURL(p.url));
  photosNouvelles = []; photosASupprimer = [];
  formOp.reset();
  $(".msg", formOp).textContent = "";
  $("#dlg-op-titre").textContent = op ? "Modifier l'opération" : modele ? "Dupliquer l'opération" : "Nouvelle opération";
  basculerCalc(false); $("#calc-apercu").textContent = ""; formOp.amount.classList.remove("long");
  $("#btn-supprimer-op").hidden = !op;
  $("#champ-nouvelle-cat").hidden = true;
  remplirSelectPf(formOp.wallet_id, { seulementMien: !estAdmin() });
  remplirSelectPf(formOp.to_wallet_id, { vide: true });
  const source = op || modele;
  if (!op && monPf()) {
    formOp.wallet_id.value = monPf();
    // Portefeuille divisé en comptes : reprendre le dernier compte utilisé, sinon le premier
    const comptes = comptesDe(monPf()).filter((w) => w.is_active);
    const dernier = Number(localStorage.getItem("mz_dernier_compte"));
    if (comptes.length) formOp.wallet_id.value = (comptes.find((w) => w.id === dernier) || comptes[0]).id;
  }
  if (source) {
    formOp.kind.value = source.kind;
    if ([...formOp.wallet_id.options].some((x) => x.value === String(source.wallet_id))) formOp.wallet_id.value = source.wallet_id;
    formOp.amount.value = ecrireMontant(Number(source.amount));
    formOp.to_wallet_id.value = source.to_wallet_id ?? "";
    formOp.category.value = source.category && source.category !== source.main_category ? source.category : "";
    formOp.notes.value = source.notes ?? "";
  }
  formOp.occurred_at.value = op ? localISO(new Date(op.occurred_at)) : localISO();
  const main = source?.kind === "depense" ? source.main_category : "";
  formOp.main_category.value = main || "";
  rendreGrilleCats(main);
  majTypeOp(); majSousCategories(); rendrePhotosEdition(); rendreRecents(); rendrePucesSous(); rendreComptes();
  $("#btn-enreg-nouvelle").hidden = !!op;
  dlg.showModal();
  if (!op && !modele) formOp.amount.focus();
}

$$("input[name=kind]", formOp).forEach((r) => r.addEventListener("change", majTypeOp));
// Membre avec plusieurs portefeuilles (le sien + partagés) : gros boutons pour choisir lequel est utilisé
function rendreChoixPf() {
  const zone = $("#choix-pf"), id = Number(formOp.wallet_id.value), racine = racinePf(id);
  const options = new Set([...formOp.wallet_id.options].map((o) => Number(o.value)));
  const choix = estAdmin() ? [] : [...new Set([...options].map(racinePf))].map(pfParId).filter(Boolean);
  zone.hidden = choix.length < 2;
  formOp.wallet_id.closest("label").hidden = !zone.hidden;   // les boutons remplacent la liste
  if (zone.hidden) { zone.innerHTML = ""; return; }
  zone.innerHTML = `<span class="lib">Quel portefeuille ?</span><div class="choix-compte-liste">${choix.map((w) => `<button type="button" class="compte-puce" role="radio" aria-checked="${w.id === racine}" data-choix-pf="${w.id}"><strong>${esc(w.name)}</strong><small>${estPartage(w.id) ? "Partagé" : "Personnel"} · <span class="num">${court(soldeFamille(w.id))}</span></small></button>`).join("")}</div>`;
  $$("[data-choix-pf]", zone).forEach((b) => b.addEventListener("click", () => {
    const w = Number(b.dataset.choixPf);
    if (w === racine) return;
    const compte = comptesDe(w).find((c) => c.is_active && options.has(c.id));
    formOp.wallet_id.value = compte ? compte.id : w; vibrer(); rendreComptes();
  }));
}
// Choix du compte (Barid, CIH, Espèce…) quand le portefeuille est divisé
function rendreComptes() {
  rendreChoixPf();
  const zone = $("#choix-compte"), id = Number(formOp.wallet_id.value);
  const w = pfParId(id), racine = w?.parent_id || id;
  const comptes = comptesDe(racine).filter((c) => (c.is_active || c.id === id) && [...formOp.wallet_id.options].some((o) => o.value === String(c.id)));
  zone.hidden = !comptes.length;
  if (!comptes.length) { zone.innerHTML = ""; return; }
  zone.innerHTML = `<span class="lib">Depuis quel compte ?</span><div class="choix-compte-liste">${comptes.map((c) => `<button type="button" class="compte-puce" role="radio" aria-checked="${c.id === id}" data-compte="${c.id}"><strong>${esc(c.name)}</strong><small class="num">${court(soldeDe(c.id))}</small></button>`).join("")}</div>`;
  $$("[data-compte]", zone).forEach((b) => b.addEventListener("click", () => { formOp.wallet_id.value = b.dataset.compte; vibrer(); rendreComptes(); }));
}
formOp.wallet_id.addEventListener("change", rendreComptes);
formOp.category.addEventListener("input", () => $$("#puces-sous [data-sous]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sous === formOp.category.value))));
formOp.nouvelle_cat.addEventListener("input", majSousCategories);
$$("[data-fermer]", formOp).forEach((b) => b.addEventListener("click", () => dlg.close()));

formOp.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $(".msg", formOp), btn = e.submitter?.id === "btn-enreg-nouvelle" ? e.submitter : $("#btn-enreg");
  const libBtn = btn.textContent, encore = btn.id === "btn-enreg-nouvelle" && !opEnCours;
  msg.textContent = "";
  const kind = formOp.kind.value;
  const main = kind === "depense" ? (formOp.main_category.value || formOp.nouvelle_cat.value.trim()) : null;
  const sous = formOp.category.value.trim();
  const ligne = {
    kind,
    wallet_id: Number(formOp.wallet_id.value),
    amount: calculer(formOp.amount.value),
    to_wallet_id: kind === "transfert" ? Number(formOp.to_wallet_id.value) || null : null,
    main_category: kind === "depense" ? main : kind === "entree" ? "Ajout de solde" : kind === "retrait" ? "Retrait" : null,
    category: kind === "depense" ? sous || main : kind === "entree" ? "Ajout de solde" : kind === "retrait" ? "Retrait" : null,
    notes: formOp.notes.value.trim() || null,
    occurred_at: new Date(formOp.occurred_at.value).toISOString(),
  };
  if (Number.isNaN(ligne.amount)) { msg.textContent = "Montant ou calcul invalide (exemple : 1200+350*2)."; formOp.amount.focus(); return; }
  if (!(ligne.amount > 0)) { msg.textContent = "Saisissez un montant supérieur à zéro."; formOp.amount.focus(); return; }
  if (!ligne.wallet_id) { msg.textContent = "Choisissez un portefeuille."; return; }
  if (kind === "depense" && !main) { msg.textContent = "Choisissez une catégorie."; return; }
  if (kind === "transfert" && (!ligne.to_wallet_id || ligne.to_wallet_id === ligne.wallet_id)) { msg.textContent = "Choisissez un portefeuille de destination différent."; return; }
  btn.disabled = true; btn.textContent = "Enregistrement…";
  const enFile = async () => {
    const photos = [];
    for (const p of photosNouvelles) photos.push(await compresser(p.file));
    const nouvelleCat = kind === "depense" && main && !etat.categories.some((c) => c.main === main && c.name === ligne.category) ? { projet_id: projetCourant(), main, name: ligne.category } : null;
    await fileAjouter({ cle: crypto.randomUUID(), ligne, nouvelleCat, photos, cree: Date.now() });
    dlg.close();
    toast("Pas de connexion : opération gardée sur le téléphone, elle sera envoyée automatiquement");
    await rafraichir();
  };
  if (opEnCours && !navigator.onLine) { msg.textContent = "Connexion internet nécessaire pour modifier une opération."; btn.disabled = false; btn.textContent = libBtn; return; }
  if (!opEnCours && (!navigator.onLine || etat.horsLigne)) { try { await enFile(); } catch (err) { msg.textContent = erreur(err); } btn.disabled = false; btn.textContent = libBtn; return; }
  try {
    let id = opEnCours?.id;
    if (opEnCours) {
      const { error } = await sb.from("transactions").update(ligne).eq("id", id);
      if (error) throw error;
    } else {
      const cle = crypto.randomUUID();
      const { data, error } = await sb.from("transactions").insert({ ...ligne, cle_client: cle }).select("id").single();
      if (error && estErreurReseau(error)) { await enFile(); btn.disabled = false; btn.textContent = libBtn; return; }
      if (error) throw error;
      id = data.id;
    }
    if (kind === "depense" && main && !etat.categories.some((c) => c.main === main && c.name === ligne.category)) {
      await sb.from("categories").insert({ projet_id: projetCourant(), main, name: ligne.category });
    }
    const echecs = (photosNouvelles.length || photosASupprimer.length) ? await envoyerPhotos(id) : 0;
    vibrer(20);
    const garder = { kind, wallet_id: formOp.wallet_id.value, date: formOp.occurred_at.value };
    dlg.close();
    toast(echecs ? `Opération enregistrée, mais ${echecs} photo(s) n'ont pas pu être envoyées` : opEnCours ? "Opération modifiée" : encore ? "Enregistrée. Saisissez la suivante" : "Opération enregistrée");
    await rafraichir();
    if (encore) {
      btn.disabled = false; btn.textContent = libBtn;
      ouvrirEdition();
      formOp.kind.value = garder.kind; majTypeOp();
      formOp.wallet_id.value = garder.wallet_id; formOp.occurred_at.value = garder.date;
      return;
    }
  } catch (err) { msg.textContent = erreur(err); }
  btn.disabled = false; btn.textContent = libBtn;
});

$("#btn-supprimer-op").addEventListener("click", () => {
  if (!opEnCours) return;
  if (!navigator.onLine) { $(".msg", formOp).textContent = "Connexion internet nécessaire pour supprimer."; return; }
  const op = opEnCours;
  dlg.close();
  // On la cache tout de suite ; la suppression réelle a lieu après 6 s, sauf si l'utilisateur annule
  const masquer = (liste) => liste.filter((o) => o.id !== op.id);
  etat.brut.ops = masquer(etat.brut.ops); etat.operations = masquer(etat.operations);
  const ajuste = (s) => (concerne(op, s.id) ? { ...s, balance: Number(s.balance) - signe(op, s.id) } : s);
  etat.brut.soldes = etat.brut.soldes.map(ajuste); etat.soldes = etat.soldes.map(ajuste);
  routeur(); vibrer(20);
  let annule = false;
  const minuteur = setTimeout(async () => {
    if (annule) return;
    const photos = etat.photos.get(op.id) || [];
    if (photos.length) await sb.storage.from(BUCKET).remove(photos.map((p) => p.path));
    const { error } = await sb.from("transactions").delete().eq("id", op.id);
    if (error) toast(erreur(error));
    await rafraichir();
  }, 6000);
  toast("Opération supprimée", { libelle: "Annuler", faire: async () => { annule = true; clearTimeout(minuteur); toast("Suppression annulée"); await rafraichir(); } }, 6000);
});

// ============ Vue : Administration ============
function vueAdmin() {
  const pid = projetCourant();
  const optsPf = (sel) => `<option value="">— Aucun —</option>${etat.portefeuilles.filter((w) => (!w.parent_id && !estPartage(w.id)) || w.id === sel).map((w) => `<option value="${w.id}" ${w.id === sel ? "selected" : ""}>${esc(w.name)}</option>`).join("")}`;
  const liens = etat.projetMembres.filter((x) => x.projet_id === pid);
  const membresProjet = etat.membres.filter((m) => liens.some((x) => x.user_id === m.user_id)).map((m) => ({ ...m, wallet_id: liens.find((x) => x.user_id === m.user_id).wallet_id }));
  const autres = etat.membres.filter((m) => !liens.some((x) => x.user_id === m.user_id));
  $("#vue").innerHTML = `
    <section class="carte">
      <div class="carte-tete"><h2>Membres · ${esc(nomProjet())} (${membresProjet.length})</h2></div>
      <p class="aide" style="margin:-.2rem 0 .6rem">Chaque membre voit seulement les projets dont il fait partie. L'administrateur voit tous les projets.</p>
      ${membresProjet.map((m) => `
        <div class="membre" data-membre="${m.user_id}">
          <div class="membre-tete"><span class="av">${esc(initiales(m.display_name || identifiant(m)))}</span><div><strong>${esc(m.display_name || "Sans nom")}</strong><span>${m.username ? "Identifiant : " + esc(m.username) : esc(m.email) + " (pas encore d'identifiant)"}</span></div></div>
          <div class="membre-champs">
            <label class="champ">Nom<input name="display_name" value="${esc(m.display_name)}"></label>
            <label class="champ">Identifiant<input name="username" value="${esc(m.username || "")}" autocapitalize="none" spellcheck="false" placeholder="ex. hicham"></label>
            <label class="champ">Portefeuille<select name="wallet_id">${optsPf(m.wallet_id)}</select></label>
            <label class="champ">Rôle<select name="role" ${m.user_id === etat.moi.user_id ? "disabled" : ""}><option value="membre">Membre</option><option value="admin" ${m.role === "admin" ? "selected" : ""}>Admin</option></select></label>
          </div>
          <div class="membre-actions">
            <button class="btn btn-petit btn-principal" data-act="enregistrer" type="button">Enregistrer</button>
            <button class="btn btn-petit" data-act="mdp" type="button">Nouveau mot de passe</button>
            ${m.user_id === etat.moi.user_id ? "" : '<button class="btn btn-petit btn-danger" data-act="retirer" type="button">Retirer du projet</button>'}
          </div>
        </div>`).join("")}
    </section>

    ${autres.length ? `<section class="carte">
      <h2>Ajouter une personne qui a déjà un compte</h2>
      <form id="form-membre-existant" class="grille2" style="margin-top:.8rem">
        <label class="champ">Personne<select name="user_id" required>${autres.map((m) => `<option value="${m.user_id}">${esc(m.display_name || m.username || "—")}</option>`).join("")}</select></label>
        <label class="champ">Portefeuille dans ce projet<select name="wallet_id">${optsPf(null)}</select></label>
        <button class="btn btn-principal" type="submit" style="align-self:end">Ajouter au projet</button>
      </form>
    </section>` : ""}

    <section class="carte">
      <h2>Nouveau compte dans ce projet</h2>
      <p class="aide" style="margin:.35rem 0 .9rem">Aucun e-mail n'est nécessaire : la personne se connecte avec son <strong>identifiant</strong> et son <strong>mot de passe</strong>. Elle pourra changer le mot de passe dans « Mon compte ».</p>
      <form id="form-membre" class="grille2">
        <label class="champ">Nom<input name="display_name" required></label>
        <label class="champ">Identifiant de connexion<input name="username" required autocapitalize="none" spellcheck="false" placeholder="ex. hicham"></label>
        <label class="champ">Mot de passe<input name="password" minlength="6" required value="${motDePasseAleatoire()}"></label>
        <label class="champ">Portefeuille<select name="wallet_id">${optsPf(null)}</select></label>
        <label class="champ">Rôle<select name="role"><option value="membre">Membre</option><option value="admin">Administrateur</option></select></label>
        <button class="btn btn-principal" type="submit" style="align-self:end">Créer le compte</button>
      </form>
      <p class="msg" id="msg-membre" role="alert" style="margin-top:.6rem"></p>
    </section>

    <section class="carte">
      <h2 style="margin-bottom:.6rem">Portefeuilles · ${esc(nomProjet())}</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Nom</th><th class="montant">Solde</th><th>Actif</th><th></th></tr></thead>
        <tbody>${ordrePf(etat.portefeuilles).map((w) => `
          <tr data-wallet="${w.id}">
            <td>${w.parent_id ? `<small class="aide">Compte de ${esc(nomPf(w.parent_id))}</small>` : ""}<input name="name" value="${esc(w.name)}" aria-label="Nom du portefeuille"></td>
            <td class="montant num">${court(etat.soldes.find((s) => s.id === w.id)?.balance)}</td>
            <td><input type="checkbox" name="is_active" ${w.is_active ? "checked" : ""} aria-label="Actif" style="width:22px;min-height:22px"></td>
            <td style="white-space:nowrap"><button class="btn btn-petit" data-act="pf" type="button">OK</button>${pfSupprimable(w.id) ? ` <button class="btn-icone petit suppr" data-act="suppr-pf" type="button" aria-label="Supprimer ${esc(w.name)}" title="Supprimer (aucune opération)">${icone("i-trash")}</button>` : ""}</td>
          </tr>`).join("")}</tbody>
      </table></div>
      <form id="form-pf" style="display:flex;gap:.5rem;margin-top:.85rem">
        <input name="name" placeholder="Nouveau portefeuille" required aria-label="Nom du nouveau portefeuille">
        <button class="btn" type="submit">Ajouter</button>
      </form>
    </section>`;

  $$("[data-membre]").forEach((bloc) => {
    const uid = bloc.dataset.membre;
    $$("[data-act]", bloc).forEach((b) => b.addEventListener("click", async () => {
      try {
        if (b.dataset.act === "enregistrer") {
          const wid = Number($("[name=wallet_id]", bloc).value) || null;
          const maj = { display_name: $("[name=display_name]", bloc).value.trim() || null };
          if (pid === 1) maj.wallet_id = wid;
          const rl = await sb.from("projet_membres").update({ wallet_id: wid }).eq("projet_id", pid).eq("user_id", uid);
          if (rl.error) throw rl.error;
          if (uid !== etat.moi.user_id) maj.role = $("[name=role]", bloc).value;
          const { error } = await sb.from("members").update(maj).eq("user_id", uid);
          if (error) throw error;
          const m = etat.membres.find((x) => x.user_id === uid);
          const nouvel = normaliser($("[name=username]", bloc).value);
          if (nouvel && nouvel !== (m?.username || "")) {
            await fonctionAdmin({ action: "identifiant", user_id: uid, username: nouvel });
            toast(`Enregistré. Identifiant de connexion : ${nouvel}`);
          } else toast("Membre mis à jour");
        } else if (b.dataset.act === "mdp") {
          const pw = prompt("Nouveau mot de passe (6 caractères min.) :", motDePasseAleatoire());
          if (!pw) return;
          await fonctionAdmin({ action: "mot_de_passe", user_id: uid, password: pw });
          toast("Mot de passe modifié");
        } else if (b.dataset.act === "retirer") {
          const m = etat.membres.find((x) => x.user_id === uid);
          if (!confirm(`Retirer ${m?.display_name || "ce membre"} du projet « ${nomProjet()} » ? Son compte et ses opérations sont conservés.`)) return;
          const { error } = await sb.from("projet_membres").delete().eq("projet_id", pid).eq("user_id", uid);
          if (error) throw error;
          if (pid === 1) await sb.from("members").update({ wallet_id: null }).eq("user_id", uid);
          toast("Membre retiré du projet");
        } else if (b.dataset.act === "supprimer") {
          if (!confirm("Supprimer ce compte ? Ses opérations sont conservées.")) return;
          await fonctionAdmin({ action: "supprimer", user_id: uid });
          toast("Compte supprimé");
        }
        if (uid === etat.moi.user_id) await rechargerMoi();
        await rafraichir();
      } catch (e) { toast(erreur(e)); }
    }));
  });

  $("#form-membre-existant")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from("projet_membres").insert({ projet_id: pid, user_id: f.user_id.value, wallet_id: Number(f.wallet_id.value) || null });
    if (error) return toast(erreur(error));
    toast("Ajouté au projet"); await rafraichir();
  });
  $("#form-membre").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("button", f), msg = $("#msg-membre");
    msg.className = "msg"; msg.textContent = ""; btn.disabled = true;
    try {
      const r = await fonctionAdmin({ action: "creer", display_name: f.display_name.value, username: f.username.value, password: f.password.value, wallet_id: pid === 1 ? f.wallet_id.value || null : null, role: f.role.value });
      const rl = await sb.from("projet_membres").insert({ projet_id: pid, user_id: r.user_id, wallet_id: Number(f.wallet_id.value) || null });
      if (rl.error) throw rl.error;
      const info = `Compte créé. Nom d'utilisateur : ${r.username} — mot de passe : ${f.password.value}. Notez-les et transmettez-les à la personne.`;
      await rafraichir();
      const m = $("#msg-membre"); m.className = "msg ok"; m.textContent = info;
    } catch (err) { msg.textContent = erreur(err); btn.disabled = false; }
  });

  // Identifiant proposé à partir du nom
  const fm = $("#form-membre");
  fm.display_name.addEventListener("input", () => { if (!fm.username.dataset.touche) fm.username.value = normaliser(fm.display_name.value.split(" ")[0]); });
  fm.username.addEventListener("input", () => (fm.username.dataset.touche = "1"));

  $$("[data-act=suppr-pf]").forEach((b) => b.addEventListener("click", () => supprimerPf(Number(b.closest("tr").dataset.wallet))));
  $$("tr[data-wallet]").forEach((tr) => $("[data-act=pf]", tr).addEventListener("click", async () => {
    const maj = { name: $("[name=name]", tr).value.trim(), is_active: $("[name=is_active]", tr).checked };
    if ($("[name=proprietaire]", tr)) maj.proprietaire = $("[name=proprietaire]", tr).value || null;
    const { error } = await sb.from("wallets").update(maj).eq("id", Number(tr.dataset.wallet));
    if (error) return toast(erreur(error));
    toast("Portefeuille mis à jour"); await rafraichir();
  }));
  $("#form-pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.from("wallets").insert({ name: e.target.name.value.trim(), projet_id: projetCourant() });
    if (error) return toast(erreur(error));
    toast("Portefeuille ajouté"); await rafraichir();
  });
}

async function fonctionAdmin(corps) {
  const { data, error } = await sb.functions.invoke("gerer-membres", { body: corps });
  if (error) {
    let m = error.message;
    try { m = (await error.context.json()).error || m; } catch { /* réponse non JSON */ }
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
function motDePasseAleatoire() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint32Array(8))].map((n) => a[n % a.length]).join("");
}
async function rechargerMoi() {
  const { data } = await sb.from("members").select("*").eq("user_id", etat.session.user.id).maybeSingle();
  if (data) { etat.moi = data; construireNav(); }
}

// ============ Vue : Mon compte ============
function vueCompte() {
  const qui = etat.moi.display_name || identifiant(etat.moi);
  $("#vue").innerHTML = `<div class="compte">
    <section class="carte membre-tete"><span class="av" aria-hidden="true">${esc(initiales(qui))}</span>
      <div><strong>${esc(qui)}</strong>
        <span>${estAdmin() ? "Administrateur" : "Membre"} · Identifiant : <strong>${esc(identifiant(etat.moi))}</strong></span>
        <span>${monPf() ? `Portefeuille : <strong>${esc(nomPf(monPf()))}</strong>` : "Aucun portefeuille attribué"}</span></div></section>
    <section class="carte">
      <h2>Apparence</h2>
      <div class="segment segment-3" role="radiogroup" aria-label="Apparence">
        ${[["auto", "Automatique"], ["clair", "Clair"], ["sombre", "Sombre"]].map(([v, l]) => `<label><input type="radio" name="theme" value="${v}" ${themeChoisi() === v ? "checked" : ""}><span>${l}</span></label>`).join("")}
      </div>
      <p class="aide">« Automatique » suit le réglage du téléphone.</p>
    </section>
    <section class="carte">
      <h2>Changer le mot de passe</h2>
      <form id="form-mdp" class="pile">
        <label class="champ">Nouveau mot de passe<input type="password" name="p1" minlength="6" autocomplete="new-password" required></label>
        <label class="champ">Confirmer le mot de passe<input type="password" name="p2" minlength="6" autocomplete="new-password" required></label>
        <p class="msg" role="alert"></p>
        <button class="btn btn-principal" type="submit">Changer le mot de passe</button>
      </form>
    </section>
    <button class="btn btn-danger" id="btn-deconnexion" type="button">${icone("i-logout")}Se déconnecter</button></div>`;
  $("#form-mdp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, msg = $(".msg", f);
    msg.className = "msg";
    if (f.p1.value !== f.p2.value) { msg.textContent = "Les mots de passe ne correspondent pas."; return; }
    const { error } = await sb.auth.updateUser({ password: f.p1.value });
    if (error) { msg.textContent = erreur(error); return; }
    f.reset(); msg.className = "msg ok"; msg.textContent = "Mot de passe mis à jour.";
  });
  $("#btn-deconnexion").addEventListener("click", deconnexion);
  $$("input[name=theme]").forEach((r) => r.addEventListener("change", () => { localStorage.setItem("mz_theme", r.value); appliquerTheme(); vibrer(8); }));
}

// Clic sur une catégorie (n'importe quelle vue) : voir toutes ses opérations
$("#vue").addEventListener("click", (e) => {
  const el = e.target.closest("[data-voir-main]");
  if (el && !el.disabled) voirCategorie(el.dataset.voirMain, el.dataset.voirSous || "", el.dataset.du || "", el.dataset.au || "");
});
$("#vue").addEventListener("keydown", (e) => {
  const el = e.target.closest("[data-voir-main][role=button]");
  if (el && e.key === "Enter") voirCategorie(el.dataset.voirMain, el.dataset.voirSous || "", el.dataset.du || "", el.dataset.au || "");
});

// Fermer les feuilles en touchant le fond
[dlg, dlgDetail].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

// ============ Listes « À acheter » (volet à droite) et « À faire » (volet à gauche) ============
// Partagées entre les membres du projet. Chaque ajout, validation ou suppression passe par une file gardée
// sur le téléphone : les listes marchent aussi sans internet.
// Une suppression n'est envoyée qu'après le délai d'annulation.
const DELAI_ANNULER = 5000;

// cfg.cle sert de nom de table, de préfixe des identifiants HTML et de clé dans le cache du téléphone.
// Colonnes communes aux deux tables : id, projet_id, texte, created_by, created_at, valide_le.
function creerListe(cfg) {
  const { cle, titre } = cfg;
  const l = { uid: null, serveur: [], file: [], ouvert: false };
  const app = $("#app"), volet = $(`#${cle}`), onglet = $(`#${cle}-onglet`), voile = $(`#${cle}-voile`), form = $(`#${cle}-form`), ul = $(`#${cle}-liste`);
  const garderFile = () => cacheEcrire(`${cle}-file-${l.uid}`, l.file);
  const garderServeur = () => cacheEcrire(`${cle}-liste-${l.uid}`, l.serveur);

  // Lignes de tous les projets, avec ce qui attend encore d'être envoyé
  function toutes() {
    const retires = new Set(l.file.filter((x) => x.type === "suppr").map((x) => x.id));
    const connus = new Set(l.serveur.map((a) => a.id));
    const ajouts = l.file.filter((x) => x.type === "ajout" && !connus.has(x.id)).map((x) => ({ ...x.ligne, enAttente: true }));
    const modifs = new Map();
    l.file.filter((x) => x.type === "modif").forEach((x) => modifs.set(x.id, { ...modifs.get(x.id), ...x.champs }));
    return [...l.serveur, ...ajouts].filter((a) => !retires.has(a.id)).map((a) => (modifs.has(a.id) ? { ...a, ...modifs.get(a.id) } : a));
  }
  // Ce qui reste d'abord (ordre propre à la liste, puis le plus récent en haut), puis les lignes validées
  const visibles = () => toutes().filter((a) => a.projet_id === projetCourant())
    .sort((a, b) => !!a.valide_le - !!b.valide_le || (!a.valide_le && cfg.trier?.(a, b)) || new Date(b.valide_le || b.created_at) - new Date(a.valide_le || a.created_at));

  // Ce que le téléphone connaît déjà, une fois par utilisateur connecté
  async function ouvrirLocale() {
    const uid = etat.moi?.user_id;
    if (!uid || l.uid === uid) return;
    const [liste, file] = await Promise.all([cacheLire(`${cle}-liste-${uid}`), cacheLire(`${cle}-file-${uid}`)]);
    // Avant, une validation avait son propre type dans la file
    const attente = (file || []).map((x) => (x.type === "valide" ? { type: "modif", id: x.id, champs: { valide_le: x.valide_le } } : x));
    Object.assign(l, { uid, serveur: liste || [], file: attente });
    rendre();
  }

  // Envoie la file puis relit la liste. Une seule exécution à la fois, sinon une lecture ancienne effacerait un ajout récent.
  let chaine = Promise.resolve();
  const actualiser = () => (chaine = chaine.then(envoyerEtLire).catch((e) => console.warn(e)));
  async function envoyerEtLire() {
    const uid = l.uid;
    if (!uid || etat.moi?.user_id !== uid || !navigator.onLine) return;
    const { data: sess } = await sb.auth.getSession();
    if (sess?.session?.user?.id !== uid) return;
    for (const x of [...l.file]) {
      if (x.type === "suppr" && x.apres > Date.now()) continue;
      if (!l.file.includes(x)) continue; // annulé entre-temps
      x.envoi = true;
      const table = sb.from(cle);
      const { error } = x.type === "ajout" ? await table.insert(x.ligne)
        : x.type === "modif" ? await table.update(x.champs).eq("id", x.id)
        : await table.delete().eq("id", x.id);
      x.envoi = false;
      if (l.uid !== uid) return;
      const dejaFait = x.type === "ajout" && error?.code === "23505";
      if (error && !dejaFait) {
        if (estErreurReseau(error)) return;
        toast(`« ${titre} » : ${erreur(error)}`);
      } else if (x.type === "ajout") l.serveur = [...l.serveur.filter((a) => a.id !== x.id), x.ligne];
      else if (x.type === "modif") l.serveur = l.serveur.map((a) => (a.id === x.id ? { ...a, ...x.champs } : a));
      else l.serveur = l.serveur.filter((a) => a.id !== x.id);
      l.file = l.file.filter((y) => y !== x);
      garderFile(); garderServeur();
    }
    const { data, error } = await sb.from(cle).select(cfg.colonnes).order("created_at", { ascending: false });
    if (error || l.uid !== uid) return;
    l.serveur = data;
    garderServeur();
    rendre();
  }

  function ajouter(champs) {
    const ligne = { id: crypto.randomUUID(), projet_id: projetCourant(), ...champs, created_by: l.uid, created_at: new Date().toISOString() };
    l.file.push({ type: "ajout", id: ligne.id, ligne });
    garderFile(); rendre(); actualiser();
  }

  function modifier(id, champs) {
    l.file.push({ type: "modif", id, champs });
    garderFile();
    deplacer();
    actualiser();
  }

  // Valide une ligne (elle descend en bas de la liste) ou la remet en haut
  function basculerValide(id) {
    const a = visibles().find((x) => x.id === id);
    if (!a) return;
    vibrer();
    if (!a.valide_le && cfg.valider?.(a)) return;
    modifier(id, { valide_le: a.valide_le ? null : new Date().toISOString() });
    if (!a.valide_le) cfg.apresValider?.(a);
  }

  // Les lignes glissent de leur ancienne place à la nouvelle
  function deplacer() {
    const places = () => new Map($$("[data-ligne]", ul).map((li) => [li.dataset.ligne, li]));
    const avant = new Map([...places()].map(([id, li]) => [id, li.getBoundingClientRect().top]));
    rendre();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    places().forEach((li, id) => {
      const dy = avant.has(id) ? avant.get(id) - li.getBoundingClientRect().top : 0;
      if (dy) li.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 260, easing: "ease-out" });
    });
  }

  function supprimer(id) {
    const a = visibles().find((x) => x.id === id);
    if (!a) return;
    const suppr = { type: "suppr", id, apres: Date.now() + DELAI_ANNULER };
    l.file.push(suppr);
    garderFile(); vibrer();
    deplacer();
    setTimeout(actualiser, DELAI_ANNULER + 100);
    toast(`« ${a.texte} » ${cfg.supprime}`, {
      libelle: "Annuler",
      faire: () => {
        if (suppr.envoi || !l.file.includes(suppr)) return toast("Déjà retiré de la liste");
        l.file = l.file.filter((x) => x !== suppr);
        garderFile(); deplacer();
      },
    }, DELAI_ANNULER - 300);
  }

  function rendre() {
    if (!etat.projets) return;
    const complete = visibles(), reste = complete.filter((a) => !a.valide_le), n = reste.length;
    const liste = cfg.filtre ? complete.filter(cfg.filtre) : complete;
    const nb = $(".achats-nb", onglet);
    nb.textContent = n > 99 ? "99+" : String(n);
    nb.hidden = !n;
    onglet.setAttribute("aria-label", `Ouvrir la liste ${titre}${n ? ` (${n} ${cfg.nom}${n > 1 ? "s" : ""})` : ""}`);
    $(`#${cle}-projet`).textContent = nomProjet();
    const auteur = (a) => {
      if (a.created_by === etat.moi?.user_id) return "";
      const m = etat.membres.find((x) => x.user_id === a.created_by);
      return m ? m.display_name || identifiant(m) : "";
    };
    ul.innerHTML = liste.map((a, i) => {
      const details = [...(cfg.details?.(a) || []), auteur(a) && `par ${esc(auteur(a))}`, a.enAttente && !navigator.onLine && "en attente d'envoi"].filter(Boolean);
      const nom = esc(a.texte), fait = !!a.valide_le;
      const groupe = (x) => (!x ? "" : x.valide_le ? cfg.valides : cfg.groupe?.(x, liste) || "");
      const separe = groupe(a) && groupe(a) !== groupe(liste[i - 1]) ? `<li class="achats-separe${groupe(a) === "En retard" ? " retard" : ""}">${groupe(a)}</li>` : "";
      const texte = `<strong dir="auto">${nom}</strong>${details.length ? `<small>${details.join(" · ")}</small>` : ""}`;
      return `${separe}<li class="achat${fait ? " fait" : ""}" data-ligne="${esc(a.id)}">
      ${cfg.editer ? `<button type="button" class="achat-txt" data-editer title="Modifier">${texte}</button>` : `<span class="achat-txt">${texte}</span>`}
      <button type="button" class="achat-btn suppr" data-suppr aria-label="Supprimer « ${nom} »" title="Supprimer">${icone("i-trash")}</button>
      <button type="button" class="achat-btn valider" data-valider aria-pressed="${fait}" aria-label="Valider « ${nom} »" title="${fait ? cfg.remettre : "Valider"}">${icone("i-valide")}</button>
    </li>`;
    }).join("");
    $(`#${cle}-vide`).hidden = liste.length > 0;
    cfg.pied?.(reste, onglet);
  }

  // ---- Ouverture, fermeture et glissement du volet ----
  const fond = [$(".rail"), $(".colonne"), $("#nav-bas"), ...$$(".achats-onglet")];
  const cote = cfg.gauche ? -1 : 1; // sens dans lequel le volet se cache
  const glisse = (oui) => [volet, voile].forEach((el) => el.classList.toggle("glisse", oui));

  function basculer(ouvrir) {
    const change = ouvrir !== l.ouvert;
    l.ouvert = ouvrir;
    volet.style.transform = voile.style.opacity = "";
    glisse(false);
    [volet, voile].forEach((el) => el.classList.toggle("ouvert", ouvrir));
    app.classList.toggle("volet-ouvert", ouvrir);
    if (!change) return;
    fond.forEach((el) => { el.inert = ouvrir; });
    if (ouvrir) {
      // Le bouton Retour du téléphone ferme le volet
      if (history.state?.volet !== cle) history.pushState({ volet: cle }, "");
      actualiser();
      volet.focus({ preventScroll: true });
    } else {
      if (volet.contains(document.activeElement)) document.activeElement.blur();
      if (history.state?.volet === cle) history.back();
      onglet.focus({ preventScroll: true });
    }
  }
  addEventListener("popstate", () => { if (l.ouvert && history.state?.volet !== cle) basculer(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && l.ouvert) basculer(false); });

  // Le volet suit le doigt : vers le centre de l'écran il sort, vers son bord il se cache
  let geste = null, vientDeGlisser = false;
  const debut = (e) => {
    vientDeGlisser = false;
    if (e.isPrimary && e.button === 0) geste = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, actif: false, dx: 0 };
  };
  const bouge = (e) => {
    if (!geste || e.pointerId !== geste.id) return;
    const dx = e.clientX - geste.x, dy = e.clientY - geste.y;
    if (!geste.actif) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { geste = null; return; }
      if (Math.abs(dx) < 8) return;
      geste.actif = true;
      e.currentTarget.setPointerCapture(geste.id);
      glisse(true);
    }
    geste.dx = dx * cote;
    const largeur = volet.offsetWidth;
    const cache = Math.min(largeur, Math.max(0, (l.ouvert ? 0 : largeur) + geste.dx));
    volet.style.transform = `translateX(${cache * cote}px)`;
    voile.style.opacity = String(1 - cache / largeur);
  };
  const fin = (e) => {
    if (!geste || e.pointerId !== geste.id) return;
    const { actif, dx, t } = geste;
    geste = null;
    if (!actif) return;
    vientDeGlisser = true;
    const sens = l.ouvert ? dx : -dx;
    const assez = sens > volet.offsetWidth * 0.3 || (sens > 30 && sens / (e.timeStamp - t) > 0.4);
    basculer(e.type === "pointerup" && assez ? !l.ouvert : l.ouvert);
  };
  [onglet, volet].forEach((el) => {
    el.addEventListener("pointerdown", debut);
    el.addEventListener("pointermove", bouge);
    el.addEventListener("pointerup", fin);
    el.addEventListener("pointercancel", fin);
    // La fin d'un glissement ne compte pas comme un appui
    el.addEventListener("click", (e) => { if (vientDeGlisser) { vientDeGlisser = false; e.stopPropagation(); e.preventDefault(); } }, true);
  });
  onglet.addEventListener("click", () => basculer(true));
  if (cfg.gauche && estIOS) {
    // iPhone : glisser depuis le bord gauche veut dire « Retour ». On garde le geste pour la languette ;
    // le navigateur n'envoie alors plus de « click », l'appui simple est donc traité ici.
    onglet.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    onglet.addEventListener("touchend", () => { if (!vientDeGlisser && !l.ouvert) basculer(true); });
  }
  voile.addEventListener("click", () => basculer(false));
  $(`#${cle}-fermer`).addEventListener("click", () => basculer(false));
  ul.addEventListener("click", (e) => {
    const id = e.target.closest("[data-ligne]")?.dataset.ligne;
    if (e.target.closest("[data-editer]")) cfg.editer(visibles().find((x) => x.id === id));
    else if (e.target.closest("[data-suppr]")) supprimer(id);
    else if (e.target.closest("[data-valider]")) {
      basculerValide(id);
      $(`[data-ligne="${id}"] [data-valider]`, ul)?.focus({ preventScroll: true });
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const { champs, erreur: msg, champ } = cfg.lire(form);
    $(".msg", form).textContent = msg || "";
    if (msg) { champ.focus(); return; }
    ajouter(champs);
    form.reset();
    form.texte.focus();
  });

  return { cle, etat: l, toutes, ajouter, modifier, supprimer, ouvrir: () => basculer(true), fermer: () => basculer(false), ouvrirLocale, actualiser, rendre };
}

const LISTES = [
  creerListe({
    cle: "achats", titre: "À acheter", nom: "article", valides: "Achetés", remettre: "Remettre à acheter", supprime: "supprimé",
    colonnes: "id,projet_id,texte,quantite,prix,created_by,created_at,valide_le",
    details: (a) => [a.quantite && esc(a.quantite), a.prix != null && `<span class="num">≈ ${mad(a.prix)}</span>`],
    lire: (form) => {
      const texte = form.texte.value.trim(), brut = form.prix.value.trim();
      const prix = brut ? lireMontant(brut) : null;
      if (!texte) return { erreur: "Écrivez ce qu'il faut acheter.", champ: form.texte };
      if (Number.isNaN(prix)) return { erreur: "Prix invalide.", champ: form.prix };
      return { champs: { texte, quantite: form.quantite.value.trim() || null, prix } };
    },
    pied: (reste) => {
      const total = reste.reduce((t, a) => t + Number(a.prix || 0), 0);
      $("#achats-total").hidden = !total;
      $("#achats-total strong").textContent = mad(total);
    },
  }),
  creerListe({
    cle: "taches", gauche: true, titre: "À faire", nom: "tâche", valides: "Faites", remettre: "Remettre à faire", supprime: "supprimée",
    colonnes: "id,projet_id,texte,created_by,created_at,valide_le,echeance,rappel_le,assigne_a,repetition,jour_mois,derniere_le,urgent,depense,montant",
    lire: (form) => {
      const texte = form.texte.value.trim();
      return texte ? { champs: { texte } } : { erreur: "Écrivez ce qu'il faut faire.", champ: form.texte };
    },
    // « Sans date » seulement s'il y a autre chose au-dessus
    groupe: (a, liste) => (rangTache(a) === 4 && rangTache(liste[0]) === 4 ? "" : GROUPES_TACHE[rangTache(a)]),
    trier: (a, b) => rangTache(a) - rangTache(b) || (a.echeance || "").localeCompare(b.echeance || "") || (a.rappel_le ? Date.parse(a.rappel_le) : Infinity) - (b.rappel_le ? Date.parse(b.rappel_le) : Infinity) || 0,
    filtre: (a) => !pourMoiSeulement() || a.assigne_a === etat.moi?.user_id,
    details: detailsTache,
    editer: (a) => a && ouvrirTache(a),
    valider: refaireTache,
    apresValider: depenseTache,
    pied: (reste, onglet) => {
      onglet.classList.toggle("retard", reste.some((a) => a.echeance && a.echeance < isoJour(new Date())));
      const equipe = membresProjet().length > 1;
      $("#taches-filtre").hidden = !equipe;
      $$("#taches-filtre [data-pour]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.pour === "moi") === pourMoiSeulement())));
      programmerRappels();
    },
  }),
];
const rendreListes = () => LISTES.forEach((x) => x.rendre());
const actualiserListes = () => LISTES.forEach((x) => x.actualiser());
const ouvrirListesLocales = () => Promise.all(LISTES.map((x) => x.ouvrirLocale()));

// ---- « À faire » : dates, personnes, répétition, dépense liée ----
const TACHES = LISTES.find((x) => x.cle === "taches");
// (fonctions déclarées avec « function » quand LISTES, plus haut, les utilise)
function pourMoiSeulement() { return localStorage.getItem("mz_taches_pour") === "moi" && membresProjet().length > 1; }
function membresProjet() {
  const ids = new Set((etat.projetMembres || []).filter((x) => x.projet_id === projetCourant()).map((x) => x.user_id));
  return etat.membres.filter((m) => m.user_id && (ids.has(m.user_id) || m.role === "admin"));
}
// Urgent d'abord, puis selon la date
var GROUPES_TACHE = ["Urgent", "En retard", "Aujourd'hui", "À venir", "Sans date"];
function rangTache(a) {
  if (a.urgent) return 0;
  if (!a.echeance) return 4;
  const jour = isoJour(new Date());
  return a.echeance < jour ? 1 : a.echeance === jour ? 2 : 3;
}
var REPETITIONS = { jour: "Chaque jour", semaine: "Chaque semaine", mois: "Chaque mois", an: "Chaque année" };
const dateDe = (iso) => new Date(`${iso}T12:00:00`);
function libDateTache(iso) {
  const ecart = Math.round((dateDe(iso) - dateDe(isoJour(new Date()))) / 864e5);
  if (ecart >= -1 && ecart <= 1) return ["Hier", "Aujourd'hui", "Demain"][ecart + 1];
  const memeAnnee = iso.slice(0, 4) === String(new Date().getFullYear());
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", ...(memeAnnee ? {} : { year: "numeric" }) }).format(dateDe(iso));
}
function detailsTache(a) {
  const d = [], retard = !a.valide_le && a.echeance && a.echeance < isoJour(new Date());
  if (a.urgent && !a.valide_le) d.push(`<span class="urgent">Urgent</span>`);
  if (a.echeance) d.push(`<span${retard ? ' class="retard"' : ""}>${libDateTache(a.echeance)}</span>`);
  if (a.rappel_le && !a.valide_le) d.push(`<span class="num">${icone("i-cloche")}${fHeure.format(new Date(a.rappel_le))}</span>`);
  if (a.repetition) d.push(REPETITIONS[a.repetition].toLowerCase());
  if (a.assigne_a) {
    const m = etat.membres.find((x) => x.user_id === a.assigne_a);
    d.push(a.assigne_a === etat.moi?.user_id ? "pour moi" : `pour ${esc(m ? m.display_name || identifiant(m) : "?")}`);
  }
  if (a.depense) d.push(a.montant != null ? `<span class="num">${mad(a.montant)}</span>` : "dépense");
  if (a.derniere_le) d.push(`faite le ${fDateCourte.format(new Date(a.derniere_le)).slice(0, 5)}`);
  return d;
}

// Date suivante d'une tâche répétée. Jour et semaine : jamais dans le passé.
// Mois et année : une seule période, pour ne pas sauter un loyer en retard.
function echeanceSuivante(iso, repetition, jourMois) {
  const aujourdhui = isoJour(new Date());
  const d = dateDe(iso);
  if (repetition === "jour" || repetition === "semaine") {
    do d.setDate(d.getDate() + (repetition === "jour" ? 1 : 7)); while (isoJour(d) < aujourdhui);
    return isoJour(d);
  }
  const an = d.getFullYear() + (repetition === "an" ? 1 : 0), mois = d.getMonth() + (repetition === "mois" ? 1 : 0);
  const dernier = new Date(an, mois + 1, 0).getDate();
  return isoJour(new Date(an, mois, Math.min(jourMois || d.getDate(), dernier), 12));
}
const heureDe = (instant) => (instant ? localISO(new Date(instant)).slice(11) : "");
const instantRappel = (jour, heure) => (jour && heure ? new Date(`${jour}T${heure}`).toISOString() : null);

// Tâche répétée : « ✓ » la remet à la prochaine date au lieu de la ranger dans « Faites »
function refaireTache(a) {
  if (!a.repetition || !a.echeance) return false;
  const echeance = echeanceSuivante(a.echeance, a.repetition, a.jour_mois);
  TACHES.modifier(a.id, { echeance, rappel_le: instantRappel(echeance, heureDe(a.rappel_le)), derniere_le: new Date().toISOString() });
  const avant = { echeance: a.echeance, rappel_le: a.rappel_le ?? null, derniere_le: a.derniere_le ?? null };
  if (!depenseTache(a)) toast(`Fait. Prochaine fois : ${libDateTache(echeance).toLowerCase()}`, { libelle: "Annuler", faire: () => TACHES.modifier(a.id, avant) }, 5000);
  return true;
}

// Tâche liée à une dépense : l'opération s'ouvre déjà remplie ; la fermer sans enregistrer ne crée rien
function depenseTache(a) {
  if (!a.depense || !(estAdmin() || mesPfs().size)) return false;
  // La catégorie vient de la dernière dépense qui porte le même texte (loyer, eau, électricité…)
  const pareille = etat.operations.find((o) => o.kind === "depense" && plat(o.notes).trim() === plat(a.texte).trim());
  ouvrirEdition(null, { kind: "depense", amount: a.montant ?? 0, wallet_id: mesPfs().has(pareille?.wallet_id) ? pareille.wallet_id : null, main_category: pareille?.main_category, category: pareille?.category, notes: a.texte });
  $("#dlg-op-titre").textContent = "Enregistrer la dépense";
  $("#btn-enreg-nouvelle").hidden = true;
  if (a.montant == null) { formOp.amount.value = ""; formOp.amount.focus(); }
  return true;
}

// Fenêtre d'ajout et de modification
function ouvrirTache(a = null, texte = "") {
  let d = $("#dlg-tache");
  if (!d) {
    d = document.createElement("dialog"); d.id = "dlg-tache"; d.className = "feuille"; d.setAttribute("aria-labelledby", "tache-titre");
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
  }
  const moi = etat.moi.user_id, equipe = membresProjet();
  // Une personne sortie du projet reste affichée tant que la tâche lui est confiée
  const ancien = a?.assigne_a && !equipe.some((m) => m.user_id === a.assigne_a) ? etat.membres.find((m) => m.user_id === a.assigne_a) : null;
  const personnes = [...equipe, ...(ancien ? [ancien] : [])].sort((x, y) => (y.user_id === moi) - (x.user_id === moi));
  const choix = (v, lib, actuel) => `<option value="${esc(v)}"${v === (actuel || "") ? " selected" : ""}>${esc(lib)}</option>`;
  d.innerHTML = `<form method="dialog" novalidate autocomplete="off">
    <div class="feuille-tete"><button class="btn-icone" type="button" data-fermer aria-label="Fermer">${icone("i-x")}</button><h2 id="tache-titre">${a ? "Modifier la tâche" : "Nouvelle tâche"}</h2><span class="espace-ic"></span></div>
    <div class="feuille-corps pile">
      <label class="champ">À faire<input name="texte" maxlength="200" dir="auto" value="${esc(a?.texte ?? texte)}" placeholder="Ex. : payer la facture d'eau"></label>
      <div class="grille2">
        <label class="champ">Date<input name="echeance" type="date" value="${esc(a?.echeance ?? "")}"></label>
        <label class="champ">Rappel à<input name="heure" type="time" value="${heureDe(a?.rappel_le)}"></label>
      </div>
      <div class="tache-puces"><button type="button" class="pilule" data-jour="0">Aujourd'hui</button><button type="button" class="pilule" data-jour="1">Demain</button><button type="button" class="pilule" data-jour="">Sans date</button></div>
      <div class="grille2">
        <label class="champ"${personnes.length > 1 ? "" : " hidden"}>Pour<select name="assigne">${choix("", "Tout le monde", a?.assigne_a)}${personnes.map((m) => choix(m.user_id, m.user_id === moi ? "Moi" : m.display_name || identifiant(m), a?.assigne_a)).join("")}</select></label>
        <label class="champ">Répéter<select name="repetition">${choix("", "Jamais", a?.repetition)}${Object.entries(REPETITIONS).map(([v, lib]) => choix(v, lib, a?.repetition)).join("")}</select></label>
      </div>
      <label class="tache-coche"><input type="checkbox" name="urgent"${a?.urgent ? " checked" : ""}>Urgent (en haut de la liste)</label>
      <label class="tache-coche"><input type="checkbox" name="depense"${a?.depense ? " checked" : ""}>Proposer d'enregistrer une dépense quand c'est fait</label>
      <label class="champ" data-montant${a?.depense ? "" : " hidden"}>Montant en MAD (facultatif)<input name="montant" inputmode="decimal" value="${a?.montant != null ? esc(ecrireMontant(Number(a.montant))) : ""}" placeholder="0,00"></label>
      <p class="msg" role="alert"></p>
    </div>
    <div class="feuille-pied">${a ? `<button class="btn btn-danger" type="button" data-suppr-tache>Supprimer</button>` : ""}<span class="espace"></span><button class="btn btn-principal" type="submit">Enregistrer</button></div></form>`;
  const f = $("form", d), msg = $(".msg", f);
  $("[data-fermer]", d).addEventListener("click", () => d.close());
  $("[data-suppr-tache]", d)?.addEventListener("click", () => { d.close(); TACHES.supprimer(a.id); });
  $$("[data-jour]", d).forEach((b) => b.addEventListener("click", () => {
    const j = new Date(); j.setDate(j.getDate() + Number(b.dataset.jour));
    f.echeance.value = b.dataset.jour === "" ? "" : isoJour(j);
    if (b.dataset.jour === "") { f.heure.value = ""; f.repetition.value = ""; }
  }));
  f.depense.addEventListener("change", () => { $("[data-montant]", d).hidden = !f.depense.checked; });
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const dire = (m, champ) => { msg.textContent = m; champ.focus(); };
    const texteFinal = f.texte.value.trim(), heure = f.heure.value, repetition = f.repetition.value || null;
    if (!texteFinal) return dire("Écrivez ce qu'il faut faire.", f.texte);
    const echeance = f.echeance.value || (heure || repetition ? isoJour(new Date()) : null); // un rappel ou une répétition a besoin d'une date
    const rappel = instantRappel(echeance, heure), brut = f.depense.checked ? f.montant.value.trim() : "";
    if (rappel && rappel !== (a?.rappel_le ? new Date(a.rappel_le).toISOString() : null) && Date.parse(rappel) <= Date.now()) return dire("L'heure du rappel est déjà passée.", f.heure);
    const montant = brut ? lireMontant(brut) : null;
    if (Number.isNaN(montant)) return dire("Montant invalide.", f.montant);
    const mensuel = repetition === "mois" || repetition === "an";
    // Une tâche du 31 affichée le 28 février garde son 31, sauf si on change la date
    const jour_mois = !mensuel ? null : a?.jour_mois && a.echeance === echeance ? a.jour_mois : Number(echeance.slice(8));
    const champs = { texte: texteFinal, echeance, rappel_le: rappel, assigne_a: f.assigne.value || null, repetition, jour_mois, urgent: f.urgent.checked, depense: f.depense.checked, montant };
    if (a) TACHES.modifier(a.id, champs); else { TACHES.ajouter(champs); $("#taches-form").reset(); }
    // Demandé pendant l'appui : l'iPhone refuse sinon
    if (rappel && (!champs.assigne_a || champs.assigne_a === moi)) activerRappels();
    d.close();
  });
  d.showModal();
  if (!a && !texte) f.texte.focus();
}
$("#taches-details").addEventListener("click", () => ouvrirTache(null, $("#taches-form").texte.value.trim()));
$$("#taches-filtre [data-pour]").forEach((b) => b.addEventListener("click", () => { localStorage.setItem("mz_taches_pour", b.dataset.pour); TACHES.rendre(); }));

// ---- Rappels sur le téléphone ----
// Android : programmés sur le téléphone par l'APK (plugin LocalNotifications), ils sonnent même application fermée et sans internet.
// iPhone : envoyés par le serveur (fonction « rappels ») à l'icône installée.
// Le rappel est pour la personne chargée de la tâche, sinon pour celle qui l'a écrite.
const alarmes = () => window.Capacitor?.Plugins?.LocalNotifications;
const pushPossible = () => estAppIOS && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const mesRappels = () => TACHES.toutes().filter((a) => a.rappel_le && !a.valide_le && (a.assigne_a || a.created_by) === etat.moi?.user_id && Date.parse(a.rappel_le) > Date.now());

// « ok », « activer » (à demander), « refuse », « apk » (application Android trop ancienne), « icone » (iPhone : icône à refaire ou iOS trop ancien)
async function etatRappels() {
  if (estIOS) {
    if (!pushPossible()) return "icone";
    return { granted: "ok", denied: "refuse" }[Notification.permission] || "activer";
  }
  if (!alarmes()) return "apk";
  const { display } = await alarmes().checkPermissions();
  return { granted: "ok", denied: "refuse" }[display] || "activer";
}
async function activerRappels() {
  try {
    if (estIOS) { if (pushPossible() && Notification.permission === "default") await Notification.requestPermission(); await abonnerPush(); }
    else if (alarmes()) { if ((await alarmes().checkPermissions()).display !== "granted") await alarmes().requestPermissions(); }
  } catch (e) { console.warn(e); }
  programmerRappels();
}
// iPhone : le serveur doit connaître l'adresse d'envoi de ce téléphone (refait à chaque ouverture, elle peut changer)
let abonne = null;
async function abonnerPush() {
  const uid = etat.moi?.user_id;
  if (!uid || abonne === uid || !navigator.onLine || !pushPossible() || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { data: cle, error } = await sb.rpc("mz_push_cle");
    if (error || !cle) throw error || new Error("clé absente");
    const octets = Uint8Array.from(atob(cle.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets });
  }
  const { endpoint, keys } = sub.toJSON();
  const { error } = await sb.rpc("mz_push_abonner", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  if (error) throw error;
  abonne = uid;
}
// Android : identifiant numérique stable tiré de l'identifiant de la tâche
const numeroAlarme = (id) => parseInt(id.replace(/-/g, "").slice(0, 7), 16) + 1;
let chaineRappels = Promise.resolve();
function programmerRappels() { chaineRappels = chaineRappels.then(majRappels).catch((e) => console.warn(e)); return chaineRappels; }
async function majRappels() {
  if (!etat.moi || TACHES.etat.uid !== etat.moi.user_id) return;
  const voulus = mesRappels().sort((a, b) => Date.parse(a.rappel_le) - Date.parse(b.rappel_le)).slice(0, 100);
  const st = await etatRappels();
  const zone = $("#taches-rappels");
  const [texte, bouton] = !voulus.length || st === "ok" ? [] : {
    activer: ["Les rappels ne sont pas encore activés sur ce téléphone.", "Activer les rappels"],
    refuse: ["Les notifications de Mizania sont bloquées. Autorisez-les dans les réglages du téléphone pour recevoir les rappels."],
    apk: ["Installez la nouvelle version de Mizania pour recevoir les rappels sur ce téléphone."],
    icone: ["Pour les rappels, il faut iOS 16.4 ou plus récent. Si l'iPhone est à jour, supprimez l'icône Mizania puis ajoutez-la de nouveau depuis Safari."],
  }[st];
  const html = texte ? `${texte}${bouton ? `<button type="button" class="btn btn-principal">${bouton}</button>` : ""}` : "";
  if (zone.dataset.etat !== html) { zone.dataset.etat = html; zone.innerHTML = html; zone.hidden = !html; $("button", zone)?.addEventListener("click", activerRappels); }
  if (st !== "ok") return;
  if (estIOS) return abonnerPush();

  const signature = (a) => `${Date.parse(a.rappel_le)}|${a.texte}`;
  const prevus = new Map(((await alarmes().getPending()).notifications || []).map((n) => [n.id, n.extra?.signature]));
  const aGarder = new Map(voulus.map((a) => [numeroAlarme(a.id), a]));
  const aRetirer = [...prevus.keys()].filter((id) => !aGarder.has(id) || prevus.get(id) !== signature(aGarder.get(id)));
  if (aRetirer.length) await alarmes().cancel({ notifications: aRetirer.map((id) => ({ id })) });
  const nouveaux = [...aGarder].filter(([id, a]) => prevus.get(id) !== signature(a));
  if (nouveaux.length) await alarmes().schedule({
    notifications: nouveaux.map(([id, a]) => ({
      id, title: a.texte, body: `À faire · ${nomProjet(a.projet_id)}`, channelId: "rappels",
      schedule: { at: new Date(a.rappel_le).toISOString(), allowWhileIdle: true }, extra: { signature: signature(a), projet: a.projet_id },
    })),
  });
}
// À la déconnexion, ce téléphone ne doit plus recevoir les rappels de la personne
async function arreterRappels() {
  try {
    if (alarmes()) {
      const { notifications } = await alarmes().getPending();
      if (notifications?.length) await alarmes().cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
    } else if (pushPossible()) {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) { await sb.rpc("mz_push_desabonner", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    }
  } catch (e) { console.warn(e); }
  abonne = null;
}
// Appui sur une notification : ouvre la liste du bon projet, dès que les données sont là
function ouvrirDepuisRappel(projet, essais = 40) {
  if (!etat.projets || !etat.brut || $("#app").hidden) { if (essais) setTimeout(() => ouvrirDepuisRappel(projet, essais - 1), 250); return; }
  if (projet && projet !== projetCourant() && etat.projets.some((p) => p.id === projet)) changerProjet(projet);
  TACHES.ouvrir();
}
if (alarmes()) {
  alarmes().createChannel({ id: "rappels", name: "Rappels", description: "Rappels de la liste « À faire »", importance: 4, vibration: true })?.catch?.((e) => console.warn(e));
  alarmes().addListener("localNotificationActionPerformed", (e) => ouvrirDepuisRappel(e?.notification?.extra?.projet));
}
navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.ouvrirTaches) ouvrirDepuisRappel(e.data.projet); });
if (new URLSearchParams(location.search).has("taches")) {
  const projet = Number(new URLSearchParams(location.search).get("taches"));
  history.replaceState(null, "", location.pathname + location.hash);
  ouvrirDepuisRappel(projet);
}

// ============ Mise à jour (applications Android et iPhone) ============
async function verifierMiseAJour() {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const { version } = await r.json();
    if (version && version !== VERSION) afficherMiseAJour(version);
  } catch { /* hors ligne */ }
}
// Recharge avec ?v= (contourne les caches). Si on vient déjà de recharger pour cette version
// sans l'obtenir (publication GitHub encore en cours), on le dit au lieu de tourner en boucle.
function recharger(version) {
  if (new URLSearchParams(location.search).get("v") === version) {
    $("#bandeau-maj")?.remove();
    return toast("La nouvelle version est en cours de publication, réessayez dans quelques minutes");
  }
  location.replace(`${location.pathname}?v=${encodeURIComponent(version)}${location.hash}`);
}
function afficherMiseAJour(version) {
  if (new URLSearchParams(location.search).get("v") === version) return; // déjà essayé : pas de bandeau en boucle
  if ($("#bandeau-maj")) return;
  const b = document.createElement("div");
  b.id = "bandeau-maj"; b.setAttribute("role", "status");
  b.innerHTML = `<span>Une nouvelle version est disponible</span><button class="btn btn-petit" type="button">Mettre à jour</button>`;
  $("button", b).addEventListener("click", () => { $("button", b).disabled = true; recharger(version); });
  document.body.append(b);
}
verifierMiseAJour();
setInterval(verifierMiseAJour, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { verifierMiseAJour(); if (etat.brut) rendreListes(); actualiserListes(); } });

if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch((e) => console.warn(e));

demarrer();
