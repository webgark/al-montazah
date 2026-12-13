// Edge Function : gestion des membres (réservée aux administrateurs)
// verify_jwt = false : la fonction vérifie elle-même le jeton (auth.getUser) et le rôle admin.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Vérifier l'appelant
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Non authentifié" }, 401);
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "Non authentifié" }, 401);
  const { data: me } = await admin.from("members").select("role").eq("user_id", who.user.id).maybeSingle();
  if (me?.role !== "admin") return json({ error: "Réservé à l'administrateur" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "JSON invalide" }, 400); }
  const action = String(body.action ?? "");

  if (action === "creer") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const display_name = String(body.display_name ?? "").trim() || null;
    const role = body.role === "admin" ? "admin" : "membre";
    const wallet_id = body.wallet_id ? Number(body.wallet_id) : null;
    if (!email || password.length < 8) return json({ error: "E-mail requis et mot de passe d'au moins 8 caractères" }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) return json({ error: error.message }, 400);
    const { error: e2 } = await admin.from("members").insert({ user_id: data.user.id, email, display_name, role, wallet_id });
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    return json({ ok: true, user_id: data.user.id });
  }

  if (action === "mot_de_passe") {
    const user_id = String(body.user_id ?? "");
    const password = String(body.password ?? "");
    if (!user_id || password.length < 8) return json({ error: "Mot de passe d'au moins 8 caractères" }, 400);
    const { error } = await admin.auth.admin.updateUserById(user_id, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  if (action === "supprimer") {
    const user_id = String(body.user_id ?? "");
    if (!user_id) return json({ error: "user_id requis" }, 400);
    if (user_id === who.user.id) return json({ error: "Vous ne pouvez pas supprimer votre propre compte" }, 400);
    const { error } = await admin.auth.admin.deleteUser(user_id);
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: "Action inconnue" }, 400);
});
