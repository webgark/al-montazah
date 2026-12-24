// Edge Function : envoie aux iPhone les rappels « À faire » arrivés à l'heure (appelée chaque minute par pg_cron).
// verify_jwt = false : elle ne lit rien de la requête et ne renvoie qu'un nombre. Un appel en trop ne fait rien,
// car mz_prendre_rappels() ne donne que les rappels dus et une seule fois chacun.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SITE = "https://webgark.github.io/al-montazah/";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Méthode non autorisée", { status: 405 });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Clés d'envoi : créées ici au premier appel, la clé privée ne sort jamais du serveur
  let { data: cle } = await admin.from("push_cle").select("publique,privee").maybeSingle();
  if (!cle) {
    const k = webpush.generateVAPIDKeys();
    await admin.from("push_cle").upsert({ id: 1, publique: k.publicKey, privee: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    ({ data: cle } = await admin.from("push_cle").select("publique,privee").maybeSingle());
  }
  if (!cle) return new Response("erreur", { status: 500 });

  const { data, error } = await admin.rpc("mz_prendre_rappels");
  if (error) { console.error(error.message); return new Response("erreur", { status: 500 }); }

  let envoyes = 0;
  await Promise.all((data ?? []).map(async (r: Record<string, string>) => {
    try {
      const d = webpush.generateRequestDetails(
        { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
        JSON.stringify({ titre: r.texte, corps: `À faire · ${r.projet}`, tache: r.tache, projet: r.projet_id }),
        { vapidDetails: { subject: SITE, publicKey: cle.publique, privateKey: cle.privee }, TTL: 6 * 3600, urgency: "high" },
      );
      const rep = await fetch(d.endpoint, { method: "POST", headers: d.headers as HeadersInit, body: d.body });
      if (rep.ok) { envoyes++; await rep.body?.cancel(); return; }
      console.error("push", rep.status, (await rep.text()).slice(0, 200));
      // Application supprimée de l'iPhone ou notifications coupées : l'abonnement ne sert plus
      if (rep.status === 404 || rep.status === 410) await admin.from("push_abonnements").delete().eq("endpoint", r.endpoint);
    } catch (e) { console.error("push", String(e)); }
  }));
  return Response.json({ envoyes });
});
