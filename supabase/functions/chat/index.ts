// Qalqan — Edge Function "chat": AI-помощник по кибербезопасности.
//
// Сайт вызывает: supabase.functions.invoke("chat", { body: { text, history, context, lang } })
// Ответ: { answer, provider }. Доступ — для любого вошедшего пользователя (бесплатно); заблокированным — нет.
//
// Провайдер AI (первый, для которого задан ключ):
//   GROQ_API_KEY   — Groq (бесплатно, без карты): console.groq.com → API Keys. Модель: GROQ_MODEL,
//                    по умолчанию llama-3.3-70b-versatile
//   GEMINI_API_KEY — Google Gemini (для части проектов нужна привязка карты). Модель: GEMINI_MODEL,
//                    по умолчанию gemini-flash-latest
// Деплой: supabase functions deploy chat --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const GROQ_KEY = env("GROQ_API_KEY");
const GROQ_MODEL = env("GROQ_MODEL") || "llama-3.3-70b-versatile";
const GEMINI_KEY = env("GEMINI_API_KEY") || env("GOOGLE_API_KEY") || env("GEMINI_KEY");
const GEMINI_MODEL = env("GEMINI_MODEL") || "gemini-flash-latest";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// deno-lint-ignore no-explicit-any
type Any = any;
type Turn = { role: "user" | "assistant"; text: string };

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

// Диалог: чередование user/assistant, начиная с user, последнее — вопрос пользователя
function buildTurns(history: Any[], text: string): Turn[] {
  const turns: Turn[] = [];
  for (const h of Array.isArray(history) ? history.slice(-8) : []) {
    const role = h?.role === "user" ? "user" : "assistant";
    const t = String(h?.text ?? "").slice(0, 1500).trim();
    if (!t || (!turns.length && role === "assistant")) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.text += "\n" + t;
    else turns.push({ role, text: t });
  }
  const last = turns[turns.length - 1];
  if (last && last.role === "user") last.text += "\n" + text;
  else turns.push({ role: "user", text });
  return turns;
}

type Result = { answer?: string; status?: number; detail?: string };

// Модели у Groq периодически снимают с поддержки — если заданной нет, берём лучшую из доступных
let groqModel = env("GROQ_MODEL") || GROQ_MODEL;
async function pickGroqModel(): Promise<string | null> {
  try {
    const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${GROQ_KEY}` } });
    const d = await r.json().catch(() => null) as Any;
    const ids: string[] = (Array.isArray(d?.data) ? d.data : [])
      .filter((m: Any) => m?.active !== false).map((m: Any) => String(m?.id ?? ""))
      .filter((id: string) => id && !/whisper|guard|tts|orpheus|playai|prompt|embed|vision|compound/i.test(id));
    for (const re of [/gpt-oss-120b/i, /llama-4-maverick/i, /llama-3\.3-70b/i, /llama-4/i, /qwen/i, /kimi/i, /llama/i, /gpt-oss/i]) {
      const hit = ids.find((id) => re.test(id));
      if (hit) return hit;
    }
    return ids[0] ?? null;
  } catch {
    return null;
  }
}

async function groqCall(turns: Turn[], model: string) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_KEY}` },
    body: JSON.stringify({
      model, temperature: 0.4, max_tokens: 1500,
      messages: [{ role: "system", content: SYSTEM }, ...turns.map((x) => ({ role: x.role, content: x.text }))],
    }),
  });
  const d = await r.json().catch(() => null) as Any;
  return { r, d, answer: String(d?.choices?.[0]?.message?.content ?? "").trim() };
}

async function askGroq(turns: Turn[]): Promise<Result> {
  let { r, d, answer } = await groqCall(turns, groqModel);
  const msg = String(d?.error?.message ?? "");
  if (!answer && (r.status === 404 || /model/i.test(msg) && /exist|decommission|deprecat|not found/i.test(msg))) {
    const next = await pickGroqModel();
    if (next && next !== groqModel) {
      console.log("groq: model", groqModel, "unavailable, switching to", next);
      groqModel = next;
      ({ r, d, answer } = await groqCall(turns, groqModel));
    }
  }
  return r.ok && answer ? { answer } : { status: r.status, detail: String(d?.error?.message ?? "").slice(0, 160) };
}

async function askGemini(turns: Turn[]): Promise<Result> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM }] },
      contents: turns.map((x) => ({ role: x.role === "user" ? "user" : "model", parts: [{ text: x.text }] })),
      generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
    }),
  });
  const d = await r.json().catch(() => null) as Any;
  const answer = (d?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p?.text ?? "").join("").trim();
  return r.ok && answer ? { answer } : { status: r.status, detail: String(d?.error?.message ?? "").slice(0, 160) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: "auth_required" }, 401);
  if (!GROQ_KEY && !GEMINI_KEY) return json({ error: "ai_not_configured" }, 503);
  let body: Any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  const me = await rpc("fs_me", auth, req.headers.get("apikey") || SUPABASE_ANON_KEY);
  if (!me.ok) return json({ error: "auth_required" }, 401);
  if (me.data?.banned) return json({ error: "banned" }, 403);

  // Номера карт не отправляем внешнему AI даже случайно
  const clean = (s: unknown) => String(s ?? "").replace(/\d(?:[ -]?\d){12,18}/g, "[номер скрыт]");
  const text = clean(body?.text).slice(0, 1500).trim();
  if (!text) return json({ error: "empty" }, 400);
  const context = clean(body?.context).slice(0, 2000).trim();
  const prompt = context ? `${text}\n\n[Результат проверки Qalqan]\n${context}` : text;
  const history = (Array.isArray(body?.history) ? body.history : []).map((h: Any) => ({ role: h?.role, text: clean(h?.text) }));
  const turns = buildTurns(history, prompt);

  // Сначала Groq, при ошибке — Gemini (если задан ключ)
  const providers: [string, (t: Turn[]) => Promise<Result>][] = [];
  if (GROQ_KEY) providers.push(["groq", askGroq]);
  if (GEMINI_KEY) providers.push(["gemini", askGemini]);
  const errors: string[] = [];
  for (const [name, ask] of providers) {
    try {
      const res = await ask(turns);
      if (res.answer) return json({ answer: res.answer.slice(0, 6000), provider: name });
      console.error(name + " error", res.status, res.detail);
      errors.push(`${name} ${res.status ?? ""}: ${res.detail || "empty answer"}`);
    } catch (e) {
      console.error(name + " fetch failed", String(e));
      errors.push(`${name}: ${String(e).slice(0, 120)}`);
    }
  }
  return json({ error: "ai_unavailable", detail: errors.join(" | ").slice(0, 300) }, 502);
});
