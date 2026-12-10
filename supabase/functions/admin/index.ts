// Qalqan — Edge Function "admin": действия администратора, которым нужен служебный ключ Supabase.
//
// Сайт вызывает: supabase.functions.invoke("admin", { body: { action, user_id, reason } })
//   ban    — заблокировать: отметка в базе (fs_admin_ban) + запрет входа в аккаунт (Supabase Auth)
//   unban  — разблокировать: снять отметку и запрет входа
//   delete — удалить аккаунт: чеки из хранилища, затем сам аккаунт (история и оплаты удаляются вместе с ним)
//
// Права проверяет база от имени вызывающего (его токен): если он не админ, SQL-функция вернёт ошибку
// и служебный ключ не используется. SUPABASE_SERVICE_ROLE_KEY Supabase передаёт функции сам —
// в браузер он не попадает.
// Деплой: supabase functions deploy admin --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// deno-lint-ignore no-explicit-any
type Any = any;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = "876000h"; // 100 лет

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

// Вызов SQL-функции от имени администратора (его токен) — здесь проверяются права
async function rpc(fn: string, args: Record<string, unknown>, auth: string, apikey: string) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST", body: JSON.stringify(args),
      headers: { "Content-Type": "application/json", apikey, Authorization: auth },
    });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) as Any };
  } catch {
    return { ok: false, status: 0, data: null as Any };
  }
}

// Запрос со служебным ключом (Auth admin API, Storage)
async function service(path: string, method: string, body?: unknown) {
  try {
    const r = await fetch(`${SUPABASE_URL}${path}`, {
      method,
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) as Any };
  } catch (e) {
    return { ok: false, status: 0, data: { message: String(e) } as Any };
  }
}

// Ошибка SQL-функции → понятный код для сайта (forbidden, cannot_target_self, target_is_admin, …)
function rpcFail(r: { status: number; data: Any }) {
  const message = String(r.data?.message ?? "failed");
  const status = r.status === 401 ? 401 : r.status === 403 || message === "forbidden" ? 403 : 400;
  return json({ error: message }, status);
}

async function deleteReceipts(userId: string): Promise<number> {
  const list = await service("/storage/v1/object/list/receipts", "POST", { prefix: userId, limit: 1000, offset: 0 });
  const names = Array.isArray(list.data) ? list.data.map((o: Any) => o?.name).filter((n: unknown) => typeof n === "string" && n) : [];
  if (!names.length) return 0;
  const del = await service("/storage/v1/object/receipts", "DELETE", { prefixes: names.map((n: string) => `${userId}/${n}`) });
  if (!del.ok) console.error("receipts delete failed", del.status);
  return del.ok ? names.length : 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: "auth_required" }, 401);
  if (!SERVICE_KEY) return json({ error: "service_key_missing" }, 500);
  let body: Any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const action = String(body?.action ?? "");
  const userId = String(body?.user_id ?? "");
  if (!UUID.test(userId)) return json({ error: "bad_user" }, 400);
  const apikey = req.headers.get("apikey") || SUPABASE_ANON_KEY;

  if (action === "ban") {
    const reason = body?.reason == null ? null : String(body.reason).slice(0, 300);
    const r = await rpc("fs_admin_ban", { p_user: userId, p_reason: reason }, auth, apikey);
    if (!r.ok) return rpcFail(r);
    const a = await service(`/auth/v1/admin/users/${userId}`, "PUT", { ban_duration: BAN_FOREVER });
    if (!a.ok) console.error("auth ban failed", a.status, a.data?.msg ?? a.data?.message);
    return json({ ok: true, banned: true, login_blocked: a.ok });
  }

  if (action === "unban") {
    const r = await rpc("fs_admin_unban", { p_user: userId }, auth, apikey);
    if (!r.ok) return rpcFail(r);
    const a = await service(`/auth/v1/admin/users/${userId}`, "PUT", { ban_duration: "none" });
    if (!a.ok) console.error("auth unban failed", a.status, a.data?.msg ?? a.data?.message);
    return json({ ok: true, banned: false, login_unblocked: a.ok });
  }

  if (action === "delete") {
    const r = await rpc("fs_admin_prepare_delete", { p_user: userId }, auth, apikey);
    if (!r.ok) return rpcFail(r);
    const receipts = await deleteReceipts(userId);
    const d = await service(`/auth/v1/admin/users/${userId}`, "DELETE");
    if (!d.ok) {
      console.error("user delete failed", d.status, d.data?.msg ?? d.data?.message);
      return json({ error: "delete_failed" }, 502);
    }
    return json({ ok: true, deleted: true, receipts_deleted: receipts });
  }

  return json({ error: "bad_action" }, 400);
});
