// Qalqan — Edge Function "notify": уведомления в Telegram и на почту.
//
// Сайт вызывает после события: supabase.functions.invoke("notify", { body: { event, payment_id, lang } })
//   payment_submitted — пользователь отправил чек по заказу → сообщение админам в Telegram
//                       (+ письмо админу и пользователю, если настроена почта)
//   payment_reviewed  — админ подтвердил/отклонил оплату → письмо пользователю (если настроена почта)
//   tg_test           — админ проверяет, что Telegram подключён (тестовое сообщение в его чат)
//   tg_find           — админ ищет свой chat id: кто недавно написал боту /start
// Что и кому отправлять, решает база (fs_claim_notification): каждое уведомление уходит один раз,
// чужие заявки и «админские» события обычному пользователю недоступны.
//
// Секреты (Supabase → Edge Functions → Secrets):
//   TELEGRAM_BOT_TOKEN — токен бота от @BotFather; chat id каждого админа задаётся в админ-панели сайта
//   BREVO_API_KEY      — письма (бесплатно 300/день); или RESEND_API_KEY
//   EMAIL_FROM         — "Qalqan <подтверждённый@адрес>"
//   ADMIN_EMAIL        — почта администратора для писем о новых заявках (можно несколько через запятую)
//   SITE_URL           — адрес сайта, например https://qalqan-dusky.vercel.app/
// Деплой: supabase functions deploy notify --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const TG_TOKEN = env("TELEGRAM_BOT_TOKEN");
const BREVO_KEY = env("BREVO_API_KEY");
const RESEND_KEY = env("RESEND_API_KEY");
const EMAIL_FROM = env("EMAIL_FROM") || (RESEND_KEY ? "Qalqan <onboarding@resend.dev>" : "");
const ADMIN_EMAILS = env("ADMIN_EMAIL").split(",").map((s) => s.trim()).filter(Boolean);
const SITE_URL = (env("SITE_URL") || "https://qalqan-dusky.vercel.app/").replace(/\/?$/, "/");
// Приложение (проверка, аккаунт, оплата, админка) — app.html; SITE_URL — главная страница
const APP_URL = SITE_URL + "app.html";
const EMAIL_ON = (!!BREVO_KEY || !!RESEND_KEY) && !!EMAIL_FROM;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// deno-lint-ignore no-explicit-any
type Any = any;
type Mail = { to: string; subject: string; html: string; text: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const money = (n: unknown) => new Intl.NumberFormat("ru-RU").format(Number(n) || 0) + " ₸";
const date = (s: unknown, lang: string) =>
  s ? new Date(String(s)).toLocaleDateString(lang === "en" ? "en-GB" : "ru-RU", { timeZone: "Asia/Almaty", day: "numeric", month: "long", year: "numeric" }) : "—";
const PLAN_NAMES: Record<string, [string, string]> = {
  w1: ["Premium на неделю", "Premium, 1 week"],
  m1: ["Premium на месяц", "Premium, 1 month"],
  y1: ["Premium на год", "Premium, 1 year"],
  m3: ["Premium на 3 месяца", "Premium, 3 months"],
};
const planName = (p: string, lang: string) => (PLAN_NAMES[p] || PLAN_NAMES.m1)[lang === "en" ? 1 : 0];

function layout(title: string, rows: string, button?: { href: string; label: string }, footer = "") {
  const btn = button
    ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="background:#1f6b55;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(button.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#eef6f2;font-family:Arial,sans-serif;color:#0c1f19">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#0e2c23;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0;font-size:18px;font-weight:bold">Qalqan</div>
<div style="background:#fff;padding:22px;border-radius:0 0 14px 14px">
<h2 style="margin:0 0 14px;font-size:20px">${esc(title)}</h2>${rows}${btn}
<p style="color:#67807a;font-size:12px;margin-top:22px">${footer}</p></div></div></body></html>`;
}
const p = (s: string) => `<p style="line-height:1.5;margin:0 0 10px">${s}</p>`;
const table = (pairs: [string, unknown][]) =>
  `<table style="border-collapse:collapse;width:100%;margin:8px 0 4px">${pairs.map(([k, v]) =>
    `<tr><td style="padding:6px 0;color:#67807a;width:40%">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`).join("")}</table>`;
const textOf = (lines: string[]) => lines.filter(Boolean).join("\n");

function buildMails(kind: string, d: Any, lang: string): Mail[] {
  const en = lang === "en";
  const foot = en ? "Qalqan never asks for passwords, SMS codes or card details by email."
    : "Qalqan никогда не просит пароли, коды из SMS или данные карты по почте.";
  const mails: Mail[] = [];
  if (kind === "submitted") {
    for (const admin of ADMIN_EMAILS) {
      const rows = table([["Код заказа", d.code || "—"], ["Пользователь", d.name || "—"], ["Почта", d.email], ["Телефон", d.phone || "—"],
        ["Тариф", planName(d.plan, "ru")], ["Сумма", money(d.amount)], ["Номер чека", d.receipt_no]]);
      mails.push({
        to: admin, subject: `Новая оплата на проверку: ${money(d.amount)}, ${d.code || "#" + d.id} — ${d.email}`,
        html: layout("Новая заявка на оплату",
          p("Пользователь отправил чек. Проверьте, что перевод с этим кодом пришёл на карту, и подтвердите или отклоните заявку.") + rows,
          { href: APP_URL + "#admin", label: "Открыть админ-панель" }),
        text: textOf([`Новая заявка ${d.code || "#" + d.id}`, `${d.name || ""} ${d.email} ${d.phone || ""}`,
          `${planName(d.plan, "ru")}, ${money(d.amount)}, чек ${d.receipt_no}`, APP_URL + "#admin"]),
      });
    }
    if (d.email) {
      mails.push({
        to: d.email,
        subject: en ? "We received your payment — Qalqan" : "Заявка на оплату получена — Qalqan",
        html: layout(en ? "Payment request received" : "Заявка на оплату получена",
          p(en ? `Thank you! Order ${esc(d.code)} for ${esc(planName(d.plan, "en"))} (${esc(money(d.amount))}) is waiting for review.`
            : `Спасибо! Заказ ${esc(d.code)} — ${esc(planName(d.plan, "ru"))} (${esc(money(d.amount))}) — ждёт проверки.`) +
          p(en ? "An administrator checks that the transfer has arrived, usually within 24 hours. We will email you as soon as Premium is active."
            : "Администратор проверит, что перевод пришёл, — обычно в течение 24 часов. Как только Premium включится, мы пришлём письмо."),
          { href: APP_URL + "#account", label: en ? "Payment status" : "Статус оплаты" }, foot),
        text: en ? `Order ${d.code} received. We will notify you after review.` : `Заказ ${d.code} получен. Сообщим после проверки.`,
      });
    }
  } else if (kind === "reviewed" && d.email) {
    const approved = d.status === "approved";
    mails.push(approved
      ? {
        to: d.email,
        subject: en ? `Payment confirmed — Premium until ${date(d.premium_until, "en")}` : `Оплата подтверждена — Premium до ${date(d.premium_until, "ru")}`,
        html: layout(en ? "Premium is active" : "Premium активирован",
          p(en ? `Your payment for ${esc(planName(d.plan, "en"))} has been confirmed.` : `Оплата: ${esc(planName(d.plan, "ru"))} — подтверждена.`) +
          table([[en ? "Active until" : "Действует до", date(d.premium_until, lang)], [en ? "Amount" : "Сумма", money(d.amount)], [en ? "Order" : "Заказ", d.code || "—"]]) +
          p(en ? "QR scanner, AI assistant, page content analysis and 300 online checks per day are now available."
            : "Теперь доступны QR-сканер, AI-помощник, анализ содержимого страниц и 300 онлайн-проверок в день."),
          { href: APP_URL + "#home", label: en ? "Open Qalqan" : "Открыть Qalqan" }, foot),
        text: en ? `Payment confirmed. Premium until ${date(d.premium_until, "en")}.` : `Оплата подтверждена. Premium до ${date(d.premium_until, "ru")}.`,
      }
      : {
        to: d.email,
        subject: en ? "Payment was not confirmed — Qalqan" : "Оплата не подтверждена — Qalqan",
        html: layout(en ? "Payment was not confirmed" : "Оплата не подтверждена",
          p(en ? `We could not confirm order ${esc(d.code || "#" + d.id)}.` : `Мы не смогли подтвердить заказ ${esc(d.code || "№" + d.id)}.`) +
          (d.admin_note ? table([[en ? "Reason" : "Причина", d.admin_note]]) : "") +
          p(en ? "If you have paid, create a new order and attach the correct receipt, or reply to this email."
            : "Если вы оплатили, создайте новый заказ и прикрепите правильный чек или ответьте на это письмо."),
          { href: APP_URL + "#checkout", label: en ? "Try again" : "Оплатить заново" }, foot),
        text: (en ? "Payment was not confirmed. " : "Оплата не подтверждена. ") + (d.admin_note ? (en ? "Reason: " : "Причина: ") + d.admin_note : ""),
      });
  }
  return mails;
}

function parseFrom(s: string) {
  const m = s.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || "Qalqan", email: m[2] } : { name: "Qalqan", email: s.trim() };
}

async function sendEmail(m: Mail): Promise<{ to: string; ok: boolean; error?: string }> {
  const from = parseFrom(EMAIL_FROM);
  try {
    const r = BREVO_KEY
      ? await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": BREVO_KEY, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: from, to: [{ email: m.to }], subject: m.subject, htmlContent: m.html, textContent: m.text }),
      })
      : await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: `${from.name} <${from.email}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      });
    if (!r.ok) return { to: m.to, ok: false, error: `http_${r.status}: ${(await r.text()).slice(0, 160)}` };
    return { to: m.to, ok: true };
  } catch (e) {
    return { to: m.to, ok: false, error: String(e).slice(0, 160) };
  }
}

// ---------- Telegram ----------
function tgOrder(d: Any): string {
  const lines = [
    "<b>💳 Новая заявка на оплату</b>",
    `Код: <code>${esc(d.code || "#" + d.id)}</code>`,
    `Тариф: ${esc(planName(d.plan, "ru"))}${d.days ? ` (${esc(d.days)} дн.)` : ""}`,
    `Сумма: <b>${esc(money(d.amount))}</b>`,
    `Пользователь: ${esc(d.name || "—")} — ${esc(d.email || "—")}`,
  ];
  if (d.phone) lines.push(`Телефон: ${esc(d.phone)}`);
  lines.push(`Чек №: ${esc(d.receipt_no || "—")}`, "",
    "Проверьте, что перевод с этим кодом пришёл на карту, и подтвердите заявку в админ-панели.");
  return lines.join("\n");
}

async function sendTg(chatId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: "Открыть админ-панель", url: APP_URL + "#admin" }]] },
      }),
    });
    const d = await r.json().catch(() => null) as Any;
    return r.ok && d?.ok ? { ok: true } : { ok: false, error: String(d?.description ?? `http_${r.status}`).slice(0, 160) };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 160) };
  }
}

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

const mask = (email: string) => email.replace(/^(.).*(@.*)$/, "$1***$2");
const KINDS: Record<string, string> = { payment_submitted: "submitted", payment_reviewed: "reviewed" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+/.test(auth)) return json({ error: "auth_required" }, 401);
  let body: Any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const apikey = req.headers.get("apikey") || SUPABASE_ANON_KEY;

  // Проверка Telegram из админ-панели: сообщение в чат текущего админа
  if (body?.event === "tg_test") {
    if (!TG_TOKEN) return json({ ok: false, error: "tg_not_configured" });
    const me = await rpc("fs_admin_my_tg", {}, auth, apikey);
    if (!me.ok) return json({ ok: false, error: me.data?.message ?? "forbidden" }, me.status === 401 ? 401 : 403);
    const chat = me.data?.tg_chat_id;
    if (!chat) return json({ ok: false, error: "tg_no_chat" });
    const r = await sendTg(String(chat), "<b>Qalqan</b>\nУведомления подключены: сюда будут приходить новые заявки на оплату.");
    return json({ ok: r.ok, error: r.error });
  }

  // Поиск chat id: кто недавно написал боту /start (только для админа; токен остаётся на сервере)
  if (body?.event === "tg_find") {
    if (!TG_TOKEN) return json({ ok: false, error: "tg_not_configured" });
    const me = await rpc("fs_admin_my_tg", {}, auth, apikey);
    if (!me.ok) return json({ ok: false, error: me.data?.message ?? "forbidden" }, me.status === 401 ? 401 : 403);
    try {
      const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/getUpdates?limit=100&allowed_updates=%5B%22message%22%5D`);
      const d = await r.json().catch(() => null) as Any;
      if (!r.ok || !d?.ok) return json({ ok: false, error: String(d?.description ?? `http_${r.status}`).slice(0, 160) });
      const seen = new Map<string, Any>();
      for (const u of (Array.isArray(d.result) ? d.result : []).reverse()) {
        const c = u?.message?.chat;
        if (!c || c.type !== "private" || seen.has(String(c.id))) continue;
        seen.set(String(c.id), {
          id: String(c.id),
          name: [c.first_name, c.last_name].filter(Boolean).join(" ").slice(0, 80),
          username: c.username ? String(c.username).slice(0, 64) : null,
        });
      }
      return json({ ok: true, chats: [...seen.values()].slice(0, 10) });
    } catch (e) {
      return json({ ok: false, error: String(e).slice(0, 160) });
    }
  }

  const kind = KINDS[String(body?.event)];
  if (!kind) return json({ error: "bad_event" }, 400);
  if (!EMAIL_ON && !TG_TOKEN) return json({ sent: 0, error: "not_configured" });

  const lang = body?.lang === "en" ? "en" : "ru";
  const paymentId = body?.payment_id == null ? null : String(body.payment_id).slice(0, 64);
  const claim = await rpc("fs_claim_notification", { p_kind: kind, p_payment_id: paymentId }, auth, apikey);
  if (claim.status === 401) return json({ error: "auth_required" }, 401);
  if (!claim.ok) return json({ sent: 0, error: claim.data?.message ?? "claim_failed" }, 400);
  if (!claim.data) return json({ sent: 0, skipped: "already_sent" });
  const d = claim.data;

  let tg = 0;
  if (kind === "submitted" && TG_TOKEN && Array.isArray(d.admin_tg)) {
    const text = tgOrder(d);
    const res = await Promise.all(d.admin_tg.filter(Boolean).map((c: unknown) => sendTg(String(c), text)));
    for (const r of res) if (!r.ok) console.error("telegram failed", r.error);
    tg = res.filter((r) => r.ok).length;
  }
  const results = EMAIL_ON ? await Promise.all(buildMails(kind, d, lang).map(sendEmail)) : [];
  for (const r of results) if (!r.ok) console.error("email failed", mask(r.to), r.error);
  return json({ sent: results.filter((r) => r.ok).length, telegram: tg, results: results.map((r) => ({ to: mask(r.to), ok: r.ok, error: r.error })) });
});
