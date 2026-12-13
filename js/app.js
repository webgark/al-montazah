// Al Montazah — application de suivi des dépenses (HTML/CSS/JS + Supabase)
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_KEY, DEVISE } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- État ----------
const etat = {
  session: null,
  moi: null,            // ligne de la table members
  portefeuilles: [],    // wallets
  soldes: [],           // wallet_balances
  categories: [],       // categories
  operations: [],       // transactions (toutes)
  membres: [],
  filtres: { wallet: "", kind: "", main: "", du: "", au: "", q: "" },
  page: 1,
};
const PAR_PAGE = 50;
const TYPES = { depense: "Dépense", entree: "Entrée", transfert: "Transfert", retrait: "Retrait" };

// ---------- Utilitaires ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mad = (n) => `${fmt.format(Number(n) || 0)} ${DEVISE}`;
const fmtDate = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
const nomPf = (id) => etat.portefeuilles.find((w) => w.id === id)?.name ?? "—";
const estAdmin = () => etat.moi?.role === "admin";
const peutModifier = (op) => estAdmin() || (etat.moi?.wallet_id && op.wallet_id === etat.moi.wallet_id);

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("visible");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("visible"), 3200);
}
function localISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function erreur(e) {
  console.error(e);
  const m = e?.message || String(e);
  if (/row-level security|permission denied/i.test(m)) return "Action non autorisée pour votre compte.";
  if (/Invalid login credentials/i.test(m)) return "E-mail ou mot de passe incorrect.";
  if (/Email not confirmed/i.test(m)) return "Adresse e-mail non confirmée : ouvrez le lien reçu par e-mail.";
  return m;
}
// Montant signé pour un portefeuille donné
function signe(op, walletId) {
  const a = Number(op.amount);
  if (op.kind === "entree") return a;
  if (op.kind === "transfert") return op.to_wallet_id === walletId ? a : -a;
  return -a;
}

// ---------- Authentification ----------
async function demarrer() {
  const { data } = await sb.auth.getSession();
  etat.session = data.session;
  sb.auth.onAuthStateChange((_e, s) => {
    const avant = etat.session?.user?.id;
    etat.session = s;
    // Différer pour ne pas appeler Supabase à l'intérieur du callback
    if ((s?.user?.id) !== avant) setTimeout(() => (s ? entrer() : afficherAuth()), 0);
  });
  etat.session ? entrer() : afficherAuth();
}

async function afficherAuth() {
  $("#app").hidden = true;
  $("#ecran-auth").hidden = false;
  const { data: existe } = await sb.rpc("mz_admin_exists");
  $("#form-premier").hidden = existe !== false;
  $("#form-connexion").hidden = existe === false;
}

$("#form-connexion").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, msg = $(".msg", f), btn = $("button", f);
  msg.textContent = ""; btn.disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  btn.disabled = false;
  if (error) msg.textContent = erreur(error);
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
      msg.textContent = "Compte créé. Ouvrez le lien de confirmation reçu par e-mail, puis revenez ici pour vous connecter.";
      $("#form-connexion").hidden = false;
    }
  } catch (err) { msg.textContent = erreur(err); }
  btn.disabled = false;
});

async function entrer() {
  $("#ecran-auth").hidden = true;
  // Première configuration : réclamer le rôle admin si aucun n'existe
  let { data: moi } = await sb.from("members").select("*").eq("user_id", etat.session.user.id).maybeSingle();
  if (!moi) {
    const { data: existe } = await sb.rpc("mz_admin_exists");
    if (existe === false) {
      const nom = localStorage.getItem("mz_nom_admin") || etat.session.user.user_metadata?.nom || null;
      await sb.rpc("mz_claim_admin", { p_name: nom });
      ({ data: moi } = await sb.from("members").select("*").eq("user_id", etat.session.user.id).maybeSingle());
    }
  }
  if (!moi) {
    $("#ecran-auth").hidden = false;
    $("#form-premier").hidden = true;
    $("#form-connexion").hidden = false;
    $(".msg", $("#form-connexion")).textContent = "Votre compte n'est pas encore activé. Demandez à l'administrateur de vous ajouter.";
    await sb.auth.signOut();
    return;
  }
  etat.moi = moi;
  $("#app").hidden = false;
  $$("[data-admin]").forEach((el) => (el.hidden = !estAdmin()));
  $("#btn-nouvelle").hidden = !estAdmin() && !moi.wallet_id;
  await charger();
  routeur();
}

// ---------- Données ----------
async function chargerTout(table, select, ordre) {
  // Supabase limite à 1000 lignes par requête : on pagine
  const lignes = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from(table).select(select).range(de, de + 999);
    if (ordre) q = q.order(ordre, { ascending: false }).order("id", { ascending: false });
    const { data, error } = await q;
    if (error) throw error;
    lignes.push(...data);
    if (data.length < 1000) break;
  }
  return lignes;
}

async function charger() {
  try {
    const [pf, soldes, cats, ops, membres] = await Promise.all([
      sb.from("wallets").select("*").order("name"),
      sb.from("wallet_balances").select("*"),
      sb.from("categories").select("*").order("main").order("name"),
      chargerTout("transactions", "*", "occurred_at"),
      sb.from("members").select("*").order("created_at"),
    ]);
    for (const r of [pf, soldes, cats, membres]) if (r.error) throw r.error;
    etat.portefeuilles = pf.data;
    etat.soldes = soldes.data;
    etat.categories = cats.data;
    etat.operations = ops;
    etat.membres = membres.data;
    const pfMoi = etat.moi.wallet_id ? ` · Portefeuille : ${nomPf(etat.moi.wallet_id)}` : "";
    $("#sous-titre").textContent = `${etat.moi.display_name || etat.moi.email}${estAdmin() ? " · Administrateur" : ""}${pfMoi}`;
  } catch (e) { toast(erreur(e)); }
}

// ---------- Routeur ----------
window.addEventListener("hashchange", routeur);
function routeur() {
  if (!etat.moi) return;
  const [, route = "tableau", param] = location.hash.split("/");
  $$(".nav a").forEach((a) => a.classList.toggle("actif", a.getAttribute("href") === `#/${route}`));
  const vues = { tableau: vueTableau, operations: vueOperations, admin: vueAdmin, compte: vueCompte };
  (vues[route] && (route !== "admin" || estAdmin()) ? vues[route] : vueTableau)(param);
  $("#vue").focus({ preventScroll: true });
}

// ---------- Vue : tableau de bord ----------
function vueTableau() {
  const ops = etat.operations;
  const dep = ops.filter((o) => o.kind === "depense" || o.kind === "retrait");
  const totalDep = dep.reduce((s, o) => s + Number(o.amount), 0);
  const totalEnt = ops.filter((o) => o.kind === "entree").reduce((s, o) => s + Number(o.amount), 0);
  const totalSolde = etat.soldes.reduce((s, w) => s + Number(w.balance), 0);
  const debutMois = new Date(); debutMois.setDate(1); debutMois.setHours(0, 0, 0, 0);
  const depMois = dep.filter((o) => new Date(o.occurred_at) >= debutMois).reduce((s, o) => s + Number(o.amount), 0);

  const parCat = {};
  dep.forEach((o) => { const k = o.main_category || "Sans catégorie"; parCat[k] = (parCat[k] || 0) + Number(o.amount); });
  const cats = Object.entries(parCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats[0]?.[1] || 1;

  const parMois = {};
  dep.forEach((o) => { const d = new Date(o.occurred_at); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; parMois[k] = (parMois[k] || 0) + Number(o.amount); });
  const mois = Object.entries(parMois).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
  const maxMois = Math.max(...mois.map((m) => m[1]), 1);
  const nomMois = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

  const soldes = [...etat.soldes].sort((a, b) => (b.id === etat.moi.wallet_id) - (a.id === etat.moi.wallet_id) || Number(b.balance) - Number(a.balance));

  $("#vue").innerHTML = `
    <section class="kpis">
      <div class="carte kpi"><div class="lib">Dépenses totales</div><div class="val num">${mad(totalDep)}</div><div class="sous">${dep.length} opérations</div></div>
      <div class="carte kpi"><div class="lib">Dépenses ce mois-ci</div><div class="val num">${mad(depMois)}</div><div class="sous">${nomMois.format(new Date())}</div></div>
      <div class="carte kpi"><div class="lib">Entrées totales</div><div class="val num">${mad(totalEnt)}</div><div class="sous">Ajouts de solde</div></div>
      <div class="carte kpi"><div class="lib">Solde disponible</div><div class="val num ${totalSolde < 0 ? "neg" : ""}">${mad(totalSolde)}</div><div class="sous">Tous portefeuilles</div></div>
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Portefeuilles</h2><span class="aide">Cliquez sur un portefeuille pour voir ses opérations</span></div>
      <div class="portefeuilles">
        ${soldes.map((w) => `
          <button class="pf ${w.id === etat.moi.wallet_id ? "mien" : ""} ${w.is_active ? "" : "inactif"}" data-pf="${w.id}" type="button">
            <div class="nom"><span>${esc(w.name)}</span>${w.id === etat.moi.wallet_id ? '<span class="badge b-entree">Le mien</span>' : ""}</div>
            <div class="solde num ${Number(w.balance) < 0 ? "neg" : ""}">${mad(w.balance)}</div>
            <div class="det">Dépensé : <span class="num">${mad(w.total_depenses)}</span></div>
          </button>`).join("")}
      </div>
    </section>

    <div class="grille-2col">
      <section class="carte">
        <div class="carte-tete"><h2>Dépenses par catégorie</h2></div>
        <div class="barres">
          ${cats.map(([k, v]) => `
            <div class="barre"><span>${esc(k)}</span><div class="piste"><div class="rempli" style="width:${(v / maxCat) * 100}%"></div></div><span class="num">${mad(v)}</span></div>`).join("") || '<p class="vide">Aucune dépense</p>'}
        </div>
      </section>
      <section class="carte">
        <div class="carte-tete"><h2>Dépenses par mois</h2><span class="aide">12 derniers mois actifs</span></div>
        <div class="barres">
          ${mois.map(([k, v]) => `
            <div class="barre"><span>${nomMois.format(new Date(k + "-01T12:00"))}</span><div class="piste"><div class="rempli" style="width:${(v / maxMois) * 100}%"></div></div><span class="num">${mad(v)}</span></div>`).join("") || '<p class="vide">Aucune dépense</p>'}
        </div>
      </section>
    </div>

    <section class="carte">
      <div class="carte-tete"><h2>Dernières opérations</h2><a href="#/operations">Tout voir →</a></div>
      ${tableOps(ops.slice(0, 10))}
    </section>`;

  $$("[data-pf]").forEach((b) => b.addEventListener("click", () => {
    etat.filtres = { wallet: b.dataset.pf, kind: "", main: "", du: "", au: "", q: "" };
    etat.page = 1;
    location.hash = "#/operations";
  }));
  brancherLignes();
}

function tableOps(ops, walletFiltre) {
  if (!ops.length) return '<p class="vide">Aucune opération</p>';
  return `<div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Type</th><th>Portefeuille</th><th class="col-cachee">Catégorie</th><th class="col-cachee">Notes</th><th class="montant">Montant</th></tr></thead>
    <tbody>${ops.map((o) => {
      const s = walletFiltre ? signe(o, walletFiltre) : (o.kind === "entree" ? Number(o.amount) : o.kind === "transfert" ? null : -Number(o.amount));
      const pf = o.kind === "transfert" ? `${esc(nomPf(o.wallet_id))} → ${esc(nomPf(o.to_wallet_id))}` : esc(nomPf(o.wallet_id));
      const cat = o.kind === "depense" ? `${esc(o.main_category || "")}${o.category && o.category !== o.main_category ? ` · <span class="aide">${esc(o.category)}</span>` : ""}` : "";
      return `<tr class="${peutModifier(o) ? "cliquable" : ""}" data-op="${o.id}" ${peutModifier(o) ? 'tabindex="0" title="Modifier"' : ""}>
        <td class="num">${fmtDate.format(new Date(o.occurred_at))}</td>
        <td><span class="badge b-${o.kind}">${TYPES[o.kind]}</span></td>
        <td>${pf}</td>
        <td class="col-cachee">${cat}</td>
        <td class="col-cachee"><div class="note" dir="auto">${esc(o.notes)}</div></td>
        <td class="montant num ${s == null ? "" : s < 0 ? "neg" : "pos"}">${s == null ? mad(o.amount) : (s > 0 ? "+" : "−") + mad(Math.abs(s))}</td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

function brancherLignes() {
  $$("tr[data-op].cliquable").forEach((tr) => {
    const ouvrir = () => ouvrirOperation(etat.operations.find((o) => o.id === Number(tr.dataset.op)));
    tr.addEventListener("click", ouvrir);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") ouvrir(); });
  });
}

// ---------- Vue : opérations ----------
function opsFiltrees() {
  const f = etat.filtres;
  const wid = f.wallet ? Number(f.wallet) : null;
  const du = f.du ? new Date(f.du + "T00:00") : null;
  const au = f.au ? new Date(f.au + "T23:59:59") : null;
  const q = f.q.trim().toLowerCase();
  return etat.operations.filter((o) => {
    if (wid && o.wallet_id !== wid && o.to_wallet_id !== wid) return false;
    if (f.kind && o.kind !== f.kind) return false;
    if (f.main && o.main_category !== f.main) return false;
    const d = new Date(o.occurred_at);
    if (du && d < du) return false;
    if (au && d > au) return false;
    if (q && !`${o.notes ?? ""} ${o.category ?? ""} ${o.main_category ?? ""} ${o.amount}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function vueOperations() {
  const f = etat.filtres;
  const principales = [...new Set(etat.operations.map((o) => o.main_category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  $("#vue").innerHTML = `
    <section class="carte">
      <div class="carte-tete"><h1>Opérations</h1>
        <div class="actions"><button class="btn btn-petit" id="btn-reinit" type="button">Réinitialiser</button><button class="btn btn-petit" id="btn-csv" type="button">Exporter (CSV)</button></div>
      </div>
      <form class="filtres" id="filtres">
        <label>Portefeuille<select name="wallet"><option value="">Tous</option>${etat.portefeuilles.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select></label>
        <label>Type<select name="kind"><option value="">Tous</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
        <label>Catégorie<select name="main"><option value="">Toutes</option>${principales.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label>Du<input type="date" name="du"></label>
        <label>Au<input type="date" name="au"></label>
        <label>Recherche<input type="search" name="q" placeholder="Notes, montant…" dir="auto"></label>
      </form>
    </section>
    <section class="carte" id="resultats"></section>`;
  const form = $("#filtres");
  for (const [k, v] of Object.entries(f)) if (form[k]) form[k].value = v;
  form.addEventListener("input", () => {
    for (const k of Object.keys(f)) f[k] = form[k].value;
    etat.page = 1;
    rendreResultats();
  });
  $("#btn-reinit").addEventListener("click", () => { etat.filtres = { wallet: "", kind: "", main: "", du: "", au: "", q: "" }; etat.page = 1; vueOperations(); });
  $("#btn-csv").addEventListener("click", exporterCSV);
  rendreResultats();
}

function rendreResultats() {
  const ops = opsFiltrees();
  const wid = etat.filtres.wallet ? Number(etat.filtres.wallet) : null;
  const pages = Math.max(1, Math.ceil(ops.length / PAR_PAGE));
  etat.page = Math.min(etat.page, pages);
  const tranche = ops.slice((etat.page - 1) * PAR_PAGE, etat.page * PAR_PAGE);
  const dep = ops.filter((o) => o.kind === "depense" || o.kind === "retrait").reduce((s, o) => s + Number(o.amount), 0);
  const ent = ops.filter((o) => o.kind === "entree").reduce((s, o) => s + Number(o.amount), 0);
  const net = wid ? ops.reduce((s, o) => s + signe(o, wid), 0) : null;
  $("#resultats").innerHTML = `
    <div class="carte-tete"><h2>${ops.length} opération${ops.length > 1 ? "s" : ""}</h2>
      <span class="aide">Dépenses : <strong class="num">${mad(dep)}</strong> · Entrées : <strong class="num">${mad(ent)}</strong>${net != null ? ` · Mouvement net : <strong class="num ${net < 0 ? "neg" : "pos"}">${mad(net)}</strong>` : ""}</span>
    </div>
    ${tableOps(tranche, wid)}
    <div class="pied-table"><span>Page ${etat.page} / ${pages}</span>
      <span class="actions"><button class="btn btn-petit" data-p="-1" ${etat.page <= 1 ? "disabled" : ""}>← Précédent</button><button class="btn btn-petit" data-p="1" ${etat.page >= pages ? "disabled" : ""}>Suivant →</button></span>
    </div>`;
  $$("[data-p]").forEach((b) => b.addEventListener("click", () => { etat.page += Number(b.dataset.p); rendreResultats(); $("#resultats").scrollIntoView({ behavior: "smooth" }); }));
  brancherLignes();
}

function exporterCSV() {
  const ops = opsFiltrees();
  const lignes = [["Date", "Type", "Portefeuille", "Vers", "Catégorie principale", "Sous-catégorie", "Montant", "Notes"]];
  ops.forEach((o) => lignes.push([
    new Date(o.occurred_at).toLocaleString("fr-FR"), TYPES[o.kind], nomPf(o.wallet_id), o.to_wallet_id ? nomPf(o.to_wallet_id) : "",
    o.main_category ?? "", o.category ?? "", String(o.amount).replace(".", ","), (o.notes ?? "").replace(/\r?\n/g, " "),
  ]));
  const csv = "﻿" + lignes.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `al-montazah-operations-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Fenêtre opération ----------
const dlg = $("#dlg-op"), formOp = $("#form-op");
let opEnCours = null;

function remplirSelectPf(select, { seulementMien = false, inclureVide = false } = {}) {
  const liste = etat.portefeuilles.filter((w) => w.is_active || (opEnCours && [opEnCours.wallet_id, opEnCours.to_wallet_id].includes(w.id)));
  const choix = seulementMien ? liste.filter((w) => w.id === etat.moi.wallet_id) : liste;
  select.innerHTML = (inclureVide ? '<option value="">— Choisir —</option>' : "") + choix.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
}

function majSousCategories() {
  const main = formOp.main_category.value.trim();
  const sous = etat.categories.filter((c) => !main || c.main === main).map((c) => c.name);
  $("#liste-sous").innerHTML = [...new Set(sous)].map((n) => `<option value="${esc(n)}">`).join("");
}

function majTypeOp() {
  const kind = formOp.kind.value;
  $$("[data-pour]", formOp).forEach((el) => (el.hidden = el.dataset.pour !== kind));
  formOp.to_wallet_id.required = kind === "transfert";
  formOp.main_category.required = kind === "depense";
}

function ouvrirOperation(op = null) {
  opEnCours = op;
  formOp.reset();
  $(".msg", formOp).textContent = "";
  $("#dlg-op-titre").textContent = op ? "Modifier l'opération" : "Nouvelle opération";
  $("#btn-supprimer-op").hidden = !op;
  remplirSelectPf(formOp.wallet_id, { seulementMien: !estAdmin() });
  remplirSelectPf(formOp.to_wallet_id, { inclureVide: true });
  $("#liste-principales").innerHTML = [...new Set(etat.categories.map((c) => c.main))].filter((m) => m !== "Retrait").map((m) => `<option value="${esc(m)}">`).join("");
  if (op) {
    formOp.kind.value = op.kind;
    formOp.wallet_id.value = op.wallet_id;
    formOp.amount.value = op.amount;
    formOp.to_wallet_id.value = op.to_wallet_id ?? "";
    formOp.main_category.value = op.main_category ?? "";
    formOp.category.value = op.category ?? "";
    formOp.notes.value = op.notes ?? "";
    formOp.occurred_at.value = localISO(new Date(op.occurred_at));
  } else {
    if (etat.moi.wallet_id) formOp.wallet_id.value = etat.moi.wallet_id;
    formOp.occurred_at.value = localISO();
  }
  majTypeOp();
  majSousCategories();
  dlg.showModal();
  formOp.amount.focus();
}

$("#btn-nouvelle").addEventListener("click", () => ouvrirOperation());
$$("input[name=kind]", formOp).forEach((r) => r.addEventListener("change", majTypeOp));
formOp.main_category.addEventListener("input", majSousCategories);
$("[data-fermer]", formOp).addEventListener("click", () => dlg.close());

formOp.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $(".msg", formOp), btn = $("button[type=submit]", formOp);
  const kind = formOp.kind.value;
  const ligne = {
    kind,
    wallet_id: Number(formOp.wallet_id.value),
    amount: Math.round(Number(formOp.amount.value) * 100) / 100,
    to_wallet_id: kind === "transfert" ? Number(formOp.to_wallet_id.value) || null : null,
    main_category: kind === "depense" ? formOp.main_category.value.trim() || null : kind === "entree" ? "Ajout de solde" : kind === "retrait" ? "Retrait" : null,
    category: kind === "depense" ? formOp.category.value.trim() || formOp.main_category.value.trim() || null : kind === "entree" ? "Ajout de solde" : kind === "retrait" ? "Retrait" : null,
    notes: formOp.notes.value.trim() || null,
    occurred_at: new Date(formOp.occurred_at.value).toISOString(),
  };
  if (!(ligne.amount > 0)) return (msg.textContent = "Le montant doit être supérieur à zéro.");
  if (kind === "transfert" && (!ligne.to_wallet_id || ligne.to_wallet_id === ligne.wallet_id)) return (msg.textContent = "Choisissez un portefeuille de destination différent.");
  btn.disabled = true;
  try {
    const { error } = opEnCours
      ? await sb.from("transactions").update(ligne).eq("id", opEnCours.id)
      : await sb.from("transactions").insert(ligne);
    if (error) throw error;
    // Mémoriser une nouvelle catégorie pour les prochaines saisies
    if (kind === "depense" && ligne.main_category && !etat.categories.some((c) => c.main === ligne.main_category && c.name === ligne.category)) {
      await sb.from("categories").insert({ main: ligne.main_category, name: ligne.category });
    }
    dlg.close();
    toast(opEnCours ? "Opération modifiée" : "Opération enregistrée");
    await charger();
    routeur();
  } catch (err) { msg.textContent = erreur(err); }
  btn.disabled = false;
});

$("#btn-supprimer-op").addEventListener("click", async () => {
  if (!opEnCours || !confirm("Supprimer définitivement cette opération ?")) return;
  const { error } = await sb.from("transactions").delete().eq("id", opEnCours.id);
  if (error) return ($(".msg", formOp).textContent = erreur(error));
  dlg.close();
  toast("Opération supprimée");
  await charger();
  routeur();
});

// ---------- Vue : administration ----------
function vueAdmin() {
  $("#vue").innerHTML = `
    <section class="carte">
      <div class="carte-tete"><h1>Membres</h1></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th>Portefeuille</th><th></th></tr></thead>
        <tbody>${etat.membres.map((m) => `
          <tr data-membre="${m.user_id}">
            <td><input name="display_name" value="${esc(m.display_name)}" aria-label="Nom"></td>
            <td>${esc(m.email)}</td>
            <td><select name="role" aria-label="Rôle" ${m.user_id === etat.moi.user_id ? "disabled" : ""}><option value="membre">Membre</option><option value="admin" ${m.role === "admin" ? "selected" : ""}>Administrateur</option></select></td>
            <td><select name="wallet_id" aria-label="Portefeuille"><option value="">— Aucun —</option>${etat.portefeuilles.map((w) => `<option value="${w.id}" ${w.id === m.wallet_id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></td>
            <td class="actions">
              <button class="btn btn-petit" data-act="enregistrer" type="button">Enregistrer</button>
              <button class="btn btn-petit" data-act="mdp" type="button">Mot de passe</button>
              ${m.user_id === etat.moi.user_id ? "" : '<button class="btn btn-petit btn-danger" data-act="supprimer" type="button">Supprimer</button>'}
            </td>
          </tr>`).join("")}</tbody>
      </table></div>
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Ajouter un membre</h2></div>
      <p class="aide" style="margin-bottom:.85rem">Le compte est créé directement, sans e-mail de confirmation. Communiquez l'e-mail et le mot de passe à la personne : elle pourra le changer dans « Mon compte ».</p>
      <form id="form-membre" class="filtres">
        <label>Nom<input name="display_name" required></label>
        <label>E-mail<input type="email" name="email" required></label>
        <label>Mot de passe<input name="password" minlength="8" required value="${motDePasseAleatoire()}"></label>
        <label>Portefeuille<select name="wallet_id"><option value="">— Aucun —</option>${etat.portefeuilles.filter((w) => w.is_active).map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select></label>
        <label>Rôle<select name="role"><option value="membre">Membre</option><option value="admin">Administrateur</option></select></label>
        <button class="btn btn-principal" type="submit">Créer le compte</button>
      </form>
      <p class="msg" id="msg-membre" role="alert"></p>
    </section>

    <section class="carte">
      <div class="carte-tete"><h2>Portefeuilles</h2></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Nom</th><th class="montant">Solde</th><th>Actif</th><th></th></tr></thead>
        <tbody>${etat.portefeuilles.map((w) => `
          <tr data-wallet="${w.id}">
            <td><input name="name" value="${esc(w.name)}" aria-label="Nom du portefeuille"></td>
            <td class="montant num">${mad(etat.soldes.find((s) => s.id === w.id)?.balance)}</td>
            <td><input type="checkbox" name="is_active" ${w.is_active ? "checked" : ""} aria-label="Actif"></td>
            <td><button class="btn btn-petit" data-act="pf" type="button">Enregistrer</button></td>
          </tr>`).join("")}</tbody>
      </table></div>
      <form id="form-pf" class="actions" style="margin-top:.85rem">
        <input name="name" placeholder="Nouveau portefeuille" required aria-label="Nom du nouveau portefeuille">
        <button class="btn" type="submit">Ajouter</button>
      </form>
    </section>`;

  $$("tr[data-membre]").forEach((tr) => {
    const uid = tr.dataset.membre;
    $$("[data-act]", tr).forEach((b) => b.addEventListener("click", async () => {
      try {
        if (b.dataset.act === "enregistrer") {
          const maj = { display_name: tr.querySelector("[name=display_name]").value.trim() || null, wallet_id: Number(tr.querySelector("[name=wallet_id]").value) || null };
          if (uid !== etat.moi.user_id) maj.role = tr.querySelector("[name=role]").value;
          const { error } = await sb.from("members").update(maj).eq("user_id", uid);
          if (error) throw error;
          toast("Membre mis à jour");
        } else if (b.dataset.act === "mdp") {
          const pw = prompt("Nouveau mot de passe (8 caractères min.) :", motDePasseAleatoire());
          if (!pw) return;
          await fonctionAdmin({ action: "mot_de_passe", user_id: uid, password: pw });
          toast("Mot de passe modifié");
        } else if (b.dataset.act === "supprimer") {
          if (!confirm("Supprimer ce compte ? Ses opérations sont conservées.")) return;
          await fonctionAdmin({ action: "supprimer", user_id: uid });
          toast("Compte supprimé");
        }
        await charger(); if (uid === etat.moi.user_id) await rechargerMoi(); vueAdmin();
      } catch (e) { toast(erreur(e)); }
    }));
  });

  $("#form-membre").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, msg = $("#msg-membre"), btn = $("button", f);
    msg.className = "msg"; msg.textContent = ""; btn.disabled = true;
    try {
      await fonctionAdmin({ action: "creer", display_name: f.display_name.value, email: f.email.value, password: f.password.value, wallet_id: f.wallet_id.value || null, role: f.role.value });
      const info = `Compte créé : ${f.email.value} / ${f.password.value}`;
      await charger(); vueAdmin();
      const m = $("#msg-membre"); m.className = "msg ok"; m.textContent = info + " — notez ces identifiants.";
    } catch (err) { msg.textContent = erreur(err); }
    btn.disabled = false;
  });

  $$("tr[data-wallet]").forEach((tr) => tr.querySelector("[data-act=pf]").addEventListener("click", async () => {
    const { error } = await sb.from("wallets").update({ name: tr.querySelector("[name=name]").value.trim(), is_active: tr.querySelector("[name=is_active]").checked }).eq("id", Number(tr.dataset.wallet));
    if (error) return toast(erreur(error));
    toast("Portefeuille mis à jour"); await charger(); vueAdmin();
  }));
  $("#form-pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.from("wallets").insert({ name: e.target.name.value.trim() });
    if (error) return toast(erreur(error));
    toast("Portefeuille ajouté"); await charger(); vueAdmin();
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
  const v = crypto.getRandomValues(new Uint32Array(10));
  return "Mtz-" + [...v].map((n) => a[n % a.length]).join("");
}
async function rechargerMoi() {
  const { data } = await sb.from("members").select("*").eq("user_id", etat.session.user.id).maybeSingle();
  if (data) etat.moi = data;
}

// ---------- Vue : mon compte ----------
function vueCompte() {
  $("#vue").innerHTML = `
    <section class="carte" style="max-width:520px">
      <div class="carte-tete"><h1>Mon compte</h1></div>
      <p class="aide">${esc(etat.moi.email)} · ${estAdmin() ? "Administrateur" : "Membre"}${etat.moi.wallet_id ? ` · Portefeuille : <strong>${esc(nomPf(etat.moi.wallet_id))}</strong>` : " · Aucun portefeuille attribué"}</p>
      <form id="form-mdp" class="pile" style="margin-top:1rem">
        <h2>Changer le mot de passe</h2>
        <label>Nouveau mot de passe<input type="password" name="p1" minlength="8" autocomplete="new-password" required></label>
        <label>Confirmer<input type="password" name="p2" minlength="8" autocomplete="new-password" required></label>
        <button class="btn btn-principal" type="submit">Mettre à jour</button>
        <p class="msg" role="alert"></p>
      </form>
      <hr style="border:none;border-top:1px solid var(--ligne);margin:1.25rem 0">
      <button class="btn btn-danger" id="btn-deconnexion" type="button">Se déconnecter</button>
    </section>`;
  $("#form-mdp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, msg = $(".msg", f);
    msg.className = "msg";
    if (f.p1.value !== f.p2.value) return (msg.textContent = "Les mots de passe ne correspondent pas.");
    const { error } = await sb.auth.updateUser({ password: f.p1.value });
    if (error) return (msg.textContent = erreur(error));
    f.reset(); msg.className = "msg ok"; msg.textContent = "Mot de passe mis à jour.";
  });
  $("#btn-deconnexion").addEventListener("click", async () => {
    await sb.auth.signOut();
    etat.moi = null;
    location.hash = "";
  });
}

demarrer();
