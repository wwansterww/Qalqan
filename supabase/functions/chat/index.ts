// Qalqan — Edge Function "chat": AI-помощник по кибербезопасности на Google Gemini.
//
// Сайт вызывает: supabase.functions.invoke("chat", { body: { text, history, context, lang } })
// Ответ: { answer }. Доступ — для любого вошедшего пользователя (бесплатно); заблокированным — нет.
//
// Секреты: GEMINI_API_KEY (Google AI Studio → Get API key),
//          GEMINI_MODEL — необязательно, по умолчанию gemini-flash-latest
// Деплой: supabase functions deploy chat --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const GEMINI_KEY = env("GEMINI_API_KEY") || env("GOOGLE_API_KEY") || env("GEMINI_KEY");
const MODEL = env("GEMINI_MODEL") || "gemini-flash-latest";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// deno-lint-ignore no-explicit-any
type Any = any;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

const SYSTEM = `Ты — Qalqan, помощник по кибербезопасности для жителей Казахстана.
Помогаешь распознать мошенничество: фишинговые ссылки, SMS и звонки «из банка», поддельные QR-коды,
схемы с посылками, выигрышами, «родственником в беде», инвестициями, удалённым доступом и APK-файлами.
Правила:
- Отвечай на языке пользователя (русский, казахский или английский), коротко и по шагам: до 8 предложений или до 6 пунктов.
- Никогда не проси пароли, коды из SMS, CVV, PIN и полные номера карт. Если пользователь их прислал — попроси не делать так и сменить их.
- Если человек уже пострадал: сначала срочные шаги — заблокировать карту в приложении банка или по номеру на обороте карты,
  сменить пароли, включить двухфакторную защиту, обратиться в банк и полицию (102), сохранить скриншоты.
- Если в сообщении есть результат проверки Qalqan, объясни его простыми словами и не противоречь ему без причины.
- Не открывай ссылки и не утверждай, что сайт точно безопасен. Не обещай вернуть деньги.
- Отказывайся помогать с мошенничеством, взломом и обходом защиты.`;

async function rpc(fn: string, auth: string, apikey: string) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST", body: "{}", headers: { "Content-Type": "application/json", apikey, Authorization: auth },
    });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) as Any };
  } catch {
    return { ok: false, status: 0, data: null as Any };
  }
}

// Gemini требует чередование user/model, начиная с user
function buildContents(history: Any[], text: string) {
  const contents: { role: string; parts: { text: string }[] }[] = [];
  for (const h of Array.isArray(history) ? history.slice(-8) : []) {
    const role = h?.role === "user" ? "user" : "model";
    const t = String(h?.text ?? "").slice(0, 1500).trim();
    if (!t || (!contents.length && role === "model")) continue;
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += "\n" + t;
    else contents.push({ role, parts: [{ text: t }] });
  }
  const last = contents[contents.length - 1];
  if (last && last.role === "user") last.parts[0].text += "\n" + text;
  else contents.push({ role: "user", parts: [{ text }] });
  return contents;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: "auth_required" }, 401);
  if (!GEMINI_KEY) return json({ error: "ai_not_configured" }, 503);
  let body: Any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  const me = await rpc("fs_me", auth, req.headers.get("apikey") || SUPABASE_ANON_KEY);
  if (!me.ok) return json({ error: "auth_required" }, 401);
  if (me.data?.banned) return json({ error: "banned" }, 403);

  // Номера карт не отправляем в Google даже случайно
  const clean = (s: unknown) => String(s ?? "").replace(/\d(?:[ -]?\d){12,18}/g, "[номер скрыт]");
  const text = clean(body?.text).slice(0, 1500).trim();
  if (!text) return json({ error: "empty" }, 400);
  const context = clean(body?.context).slice(0, 2000).trim();
  const prompt = context ? `${text}\n\n[Результат проверки Qalqan]\n${context}` : text;
  const history = (Array.isArray(body?.history) ? body.history : []).map((h: Any) => ({ role: h?.role, text: clean(h?.text) }));

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: buildContents(history, prompt),
        generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
      }),
    });
    const d = await r.json().catch(() => null);
    const answer = (d?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p?.text ?? "").join("").trim();
    if (!r.ok || !answer) {
      console.error("gemini error", r.status, d?.error?.message);
      // Короткая причина от Google (без ключа): «API key not valid», «model not found», «quota exceeded»…
      return json({ error: "ai_unavailable", status: r.status, detail: String(d?.error?.message ?? "").slice(0, 160) }, 502);
    }
    return json({ answer: answer.slice(0, 6000) });
  } catch (e) {
    console.error("gemini fetch failed", String(e));
    return json({ error: "ai_unavailable", detail: String(e).slice(0, 160) }, 502);
  }
});
