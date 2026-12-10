// Qalqan — Edge Function "notify": email-уведомления.
//
// Сайт вызывает после события: supabase.functions.invoke("notify", { body: { event, payment_id, lang } })
//   payment_submitted — новая заявка на оплату → письмо администратору + подтверждение пользователю
//   payment_reviewed  — админ подтвердил/отклонил оплату → письмо пользователю
//   trial_started     — включён пробный Premium → письмо пользователю
// Что и кому отправлять, решает база (fs_claim_notification): письмо уходит один раз,
// чужие заявки и «админские» события обычному пользователю недоступны.
//
// Секреты (Supabase → Edge Functions → Secrets):
//   BREVO_API_KEY  — рекомендуется: бесплатно 300 писем/день, можно слать любым адресатам
//                    после подтверждения адреса отправителя (Brevo → Senders)
//   или RESEND_API_KEY — без своего домена Resend шлёт только на почту владельца аккаунта
//   EMAIL_FROM     — "Qalqan <ваш-подтверждённый@адрес>"
//   ADMIN_EMAIL    — почта администратора (можно несколько через запятую)
//   SITE_URL       — адрес сайта, например https://ayazhan06b-maker.github.io/fraudshield/
// Деплой: supabase functions deploy notify --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const BREVO_KEY = env("BREVO_API_KEY");
const RESEND_KEY = env("RESEND_API_KEY");
const EMAIL_FROM = env("EMAIL_FROM") || (RESEND_KEY ? "Qalqan <onboarding@resend.dev>" : "");
const ADMIN_EMAILS = env("ADMIN_EMAIL").split(",").map((s) => s.trim()).filter(Boolean);
const SITE_URL = (env("SITE_URL") || "https://ayazhan06b-maker.github.io/fraudshield/").replace(/\/?$/, "/");
// Приложение (проверка, аккаунт, оплата, админка) — app.html; SITE_URL — главная страница
const APP_URL = SITE_URL + "app.html";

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
const planName = (p: string, lang: string) =>
  lang === "en" ? (p === "m3" ? "Premium, 3 months" : "Premium, 1 month") : (p === "m3" ? "Premium на 3 месяца" : "Premium на 1 месяц");

function layout(title: string, rows: string, button?: { href: string; label: string }, footer = "") {
  const btn = button
    ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="background:#1f7a5f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(button.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f2f7f5;font-family:Arial,sans-serif;color:#12302a">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#0e2c23;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0;font-size:18px;font-weight:bold">🛡 Qalqan</div>
<div style="background:#fff;padding:22px;border-radius:0 0 14px 14px">
<h2 style="margin:0 0 14px;font-size:20px">${esc(title)}</h2>${rows}${btn}
<p style="color:#718096;font-size:12px;margin-top:22px">${footer}</p></div></div></body></html>`;
}
const p = (s: string) => `<p style="line-height:1.5;margin:0 0 10px">${s}</p>`;
const table = (pairs: [string, unknown][]) =>
  `<table style="border-collapse:collapse;width:100%;margin:8px 0 4px">${pairs.map(([k, v]) =>
    `<tr><td style="padding:6px 0;color:#65738a;width:40%">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`).join("")}</table>`;
const textOf = (lines: string[]) => lines.filter(Boolean).join("\n");

function buildMails(kind: string, d: Any, lang: string): Mail[] {
  const en = lang === "en";
  const foot = en ? "Qalqan never asks for passwords, SMS codes or card details by email."
    : "Qalqan никогда не просит пароли, коды из SMS или данные карты по почте.";
  const mails: Mail[] = [];
  if (kind === "submitted") {
    for (const admin of ADMIN_EMAILS) {
      const rows = table([["Пользователь", d.name || "—"], ["Почта", d.email], ["Телефон", d.phone || "—"], ["Тариф", planName(d.plan, "ru")],
        ["Сумма", money(d.amount)], ["Номер чека", d.receipt_no], ["Заявка", "#" + d.id]]);
      mails.push({
        to: admin, subject: `💳 Новая оплата на проверку: ${money(d.amount)} — ${d.email}`,
        html: layout("Новая заявка на оплату", p("Пользователь отправил чек. Проверьте поступление денег и подтвердите или отклоните заявку.") + rows,
          { href: APP_URL + "#admin", label: "Открыть админ-панель" }),
        text: textOf([`Новая заявка #${d.id}`, `${d.name || ""} ${d.email} ${d.phone || ""}`, `${planName(d.plan, "ru")}, ${money(d.amount)}, чек ${d.receipt_no}`, APP_URL + "#admin"]),
      });
    }
    if (d.email) {
      mails.push({
        to: d.email,
        subject: en ? "We received your payment request — Qalqan" : "Заявка на оплату получена — Qalqan",
        html: layout(en ? "Payment request received" : "Заявка на оплату получена",
          p(en ? `Thank you! Your request #${esc(d.id)} for ${esc(planName(d.plan, "en"))} (${esc(money(d.amount))}) is waiting for review.`
            : `Спасибо! Заявка №${esc(d.id)} на ${esc(planName(d.plan, "ru"))} (${esc(money(d.amount))}) ждёт проверки.`) +
          p(en ? "An administrator checks the receipt, usually within 24 hours. We will email you as soon as Premium is active."
            : "Администратор проверит чек — обычно в течение 24 часов. Как только Premium включится, мы пришлём письмо."),
          { href: APP_URL + "#account", label: en ? "Payment status" : "Статус оплаты" }, foot),
        text: en ? `Request #${d.id} received. We will notify you after review.` : `Заявка №${d.id} получена. Сообщим после проверки.`,
      });
    }
  } else if (kind === "reviewed" && d.email) {
    const approved = d.status === "approved";
    mails.push(approved
      ? {
        to: d.email,
        subject: en ? `✅ Payment confirmed — Premium until ${date(d.premium_until, "en")}` : `✅ Оплата подтверждена — Premium до ${date(d.premium_until, "ru")}`,
        html: layout(en ? "Premium is active" : "Premium активирован",
          p(en ? `Your payment for ${esc(planName(d.plan, "en"))} has been confirmed.` : `Оплата ${esc(planName(d.plan, "ru"))} подтверждена.`) +
          table([[en ? "Active until" : "Действует до", date(d.premium_until, lang)], [en ? "Amount" : "Сумма", money(d.amount)]]) +
          p(en ? "QR scanner, AI assistant, page content analysis and 300 online checks per day are now available."
            : "Теперь доступны QR-сканер, AI-помощник, анализ содержимого страниц и 300 онлайн-проверок в день."),
          { href: APP_URL + "#home", label: en ? "Open Qalqan" : "Открыть Qalqan" }, foot),
        text: en ? `Payment confirmed. Premium until ${date(d.premium_until, "en")}.` : `Оплата подтверждена. Premium до ${date(d.premium_until, "ru")}.`,
      }
      : {
        to: d.email,
        subject: en ? "❌ Payment was not confirmed — Qalqan" : "❌ Оплата не подтверждена — Qalqan",
        html: layout(en ? "Payment was not confirmed" : "Оплата не подтверждена",
          p(en ? `We could not confirm request #${esc(d.id)}.` : `Мы не смогли подтвердить заявку №${esc(d.id)}.`) +
          (d.admin_note ? table([[en ? "Reason" : "Причина", d.admin_note]]) : "") +
          p(en ? "If you have paid, please submit the request again with the correct receipt or reply to this email."
            : "Если вы оплатили, отправьте заявку ещё раз с правильным чеком или ответьте на это письмо."),
          { href: APP_URL + "#checkout", label: en ? "Try again" : "Отправить заново" }, foot),
        text: (en ? "Payment was not confirmed. " : "Оплата не подтверждена. ") + (d.admin_note ? (en ? "Reason: " : "Причина: ") + d.admin_note : ""),
      });
  } else if (kind === "trial" && d.email) {
    mails.push({
      to: d.email,
      subject: en ? `⭐ Free Premium trial is active until ${date(d.premium_until, "en")}` : `⭐ Пробный Premium активен до ${date(d.premium_until, "ru")}`,
      html: layout(en ? "Your free trial has started" : "Пробный период начался",
        p(en ? "For 3 days you can use everything in Premium:" : "3 дня вам доступно всё из Premium:") +
        p(en ? "• QR scanner (camera and photos)<br>• AI assistant<br>• page content analysis<br>• 300 online checks per day"
          : "• QR-сканер (камера и фото)<br>• AI-помощник<br>• анализ содержимого страниц<br>• 300 онлайн-проверок в день"),
        { href: APP_URL + "#home", label: en ? "Open Qalqan" : "Открыть Qalqan" }, foot),
      text: en ? `Premium trial active until ${date(d.premium_until, "en")}.` : `Пробный Premium до ${date(d.premium_until, "ru")}.`,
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
const KINDS: Record<string, string> = { payment_submitted: "submitted", payment_reviewed: "reviewed", trial_started: "trial" };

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
  const kind = KINDS[String(body?.event)];
  if (!kind) return json({ error: "bad_event" }, 400);
  if ((!BREVO_KEY && !RESEND_KEY) || !EMAIL_FROM) return json({ sent: 0, error: "email_not_configured" });

  const lang = body?.lang === "en" ? "en" : "ru";
  const paymentId = body?.payment_id == null ? null : String(body.payment_id).slice(0, 64);
  const claim = await rpc("fs_claim_notification", { p_kind: kind, p_payment_id: paymentId },
    auth, req.headers.get("apikey") || SUPABASE_ANON_KEY);
  if (claim.status === 401) return json({ error: "auth_required" }, 401);
  if (!claim.ok) return json({ sent: 0, error: claim.data?.message ?? "claim_failed" }, 400);
  if (!claim.data) return json({ sent: 0, skipped: "already_sent" });

  const results = await Promise.all(buildMails(kind, claim.data, lang).map(sendEmail));
  for (const r of results) if (!r.ok) console.error("email failed", mask(r.to), r.error);
  return json({ sent: results.filter((r) => r.ok).length, results: results.map((r) => ({ to: mask(r.to), ok: r.ok, error: r.error })) });
});
