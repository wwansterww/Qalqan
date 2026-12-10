// Qalqan — Edge Function "check-url": онлайн-проверка ссылки по базам угроз.
//
// Сайт вызывает: supabase.functions.invoke("check-url", { body: { url } })
// Ответ: { checks, quota, url }  — сырые результаты источников; итоговую оценку
// считает js/analyzer.js на сайте (одна логика для браузера и сервера).
//
// Без ключей работают: DNS (Google), Cloudflare Security DNS, Quad9, возраст домена (RDAP),
// перенаправления (раскрытие коротких ссылок) и — для Premium — анализ содержимого страницы.
// Необязательные секреты (Supabase → Edge Functions → Secrets):
//   GOOGLE_SAFE_BROWSING_KEY — https://console.cloud.google.com → включить «Safe Browsing API» → API key
//   VIRUSTOTAL_API_KEY       — https://www.virustotal.com → профиль → API key (бесплатно: 4 запроса/мин)
//   URLHAUS_AUTH_KEY         — https://auth.abuse.ch → Auth-Key
//
// Заблокированному пользователю (бан в админ-панели) функция отвечает 403 { error: "banned" }.
// Лимит (Basic 10 / Premium 300 в день) списывает SQL-функция fs_consume_quota()
// от имени пользователя, поэтому без входа в аккаунт функция не работает.
// Функция без зависимостей: только fetch. Деплой: supabase functions deploy check-url --no-verify-jwt

const env = (k: string): string => Deno.env.get(k) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const GSB_KEY = env("GOOGLE_SAFE_BROWSING_KEY");
const VT_KEY = env("VIRUSTOTAL_API_KEY");
const URLHAUS_KEY = env("URLHAUS_AUTH_KEY");

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36 Qalqan-LinkCheck/2.0";

// deno-lint-ignore no-explicit-any
type Any = any;
type Check = Record<string, unknown> & { status: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fn(ctl.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function safe(fn: () => Promise<Check>): Promise<Check> {
  try {
    return await fn();
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
    return { status: "error", error: timeout ? "timeout" : "unavailable" };
  }
}

/* ---------- Адреса и домены ---------- */
const isIP = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith("[");

// Защита от SSRF: сервер не ходит по внутренним адресам
function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || /\.(localhost|local|internal|lan|home|corp)$/.test(h)) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  if (h.includes(":")) return h === "::1" || h === "::" || /^(fc|fd|fe80|::ffff:)/.test(h);
  return false;
}

const MULTI = new Set(("com.kz org.kz net.kz gov.kz edu.kz co.uk org.uk ac.uk com.ru net.ru org.ru com.ua com.tr com.br " +
  "com.au co.jp co.kr co.in com.cn com.hk com.sg co.nz co.za com.mx co.il com.uz").split(" "));
const HOSTING = ("github.io gitlab.io vercel.app netlify.app pages.dev workers.dev web.app firebaseapp.com herokuapp.com " +
  "glitch.me repl.co replit.app onrender.com surge.sh weebly.com wixsite.com blogspot.com wordpress.com webflow.io " +
  "ngrok.io ngrok-free.app ngrok.app trycloudflare.com 000webhostapp.com azurewebsites.net appspot.com r2.dev " +
  "ipfs.io myshopify.com tilda.ws notion.site s3.amazonaws.com").split(" ");
const hostingSuffix = (h: string) => HOSTING.find((s) => h === s || h.endsWith("." + s)) ?? null;

function registrable(host: string): string {
  const labels = host.toLowerCase().split(".");
  const hosting = hostingSuffix(host);
  if (hosting && host !== hosting) return labels.slice(-(hosting.split(".").length + 1)).join(".");
  if (labels.length <= 2 || isIP(host)) return host;
  return MULTI.has(labels.slice(-2).join(".")) ? labels.slice(-3).join(".") : labels.slice(-2).join(".");
}

function normalizeUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s || s.length > 2048 || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && !u.hostname.startsWith("[")) return null;
    u.username = ""; // логин/пароль из ссылки никуда не отправляем
    u.password = "";
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

/* ---------- DNS: существует ли домен и не заблокирован ли он фильтрами угроз ---------- */
async function doh(base: string, name: string): Promise<Any> {
  return await withTimeout(4000, async (signal) => {
    const r = await fetch(`${base}?name=${encodeURIComponent(name)}&type=A`, { headers: { accept: "application/dns-json" }, signal });
    if (!r.ok) throw new Error("doh " + r.status);
    return await r.json();
  });
}
const aRecords = (d: Any): string[] => (d?.Answer ?? []).filter((a: Any) => a.type === 1).map((a: Any) => String(a.data));

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Quad9 отдаёт JSON только на порту 5053, который часто закрыт, поэтому — обычный DNS-запрос (RFC 8484).
// Нужен только код ответа: 0 = домен найден, 3 = NXDOMAIN.
async function dohRcode(base: string, name: string): Promise<{ Status: number }> {
  const bytes = [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  for (const label of name.split(".")) {
    const b = new TextEncoder().encode(label);
    bytes.push(b.length, ...b);
  }
  bytes.push(0, 0, 1, 0, 1);
  return await withTimeout(4000, async (signal) => {
    const r = await fetch(`${base}?dns=${b64url(new Uint8Array(bytes))}`, { headers: { accept: "application/dns-message" }, signal });
    if (!r.ok) throw new Error("doh " + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    return { Status: buf[3] & 0x0f };
  });
}

async function dnsChecks(host: string): Promise<{ dns: Check; cf: Check; quad9: Check }> {
  if (isIP(host)) return { dns: { status: "skipped" }, cf: { status: "skipped" }, quad9: { status: "skipped" } };
  const [g, cf, q9] = await Promise.allSettled([
    doh("https://dns.google/resolve", host),
    doh("https://security.cloudflare-dns.com/dns-query", host),
    dohRcode("https://dns.quad9.net/dns-query", host),
  ]);
  const dns: Check = g.status !== "fulfilled" ? { status: "error" }
    : g.value.Status === 3 ? { status: "nxdomain" }
    : g.value.Status === 0 ? { status: "ok", ips: aRecords(g.value).slice(0, 4) }
    : { status: "error", error: "rcode_" + g.value.Status };
  let cfCheck: Check = { status: "error" };
  if (cf.status === "fulfilled") {
    const comment = [].concat(cf.value.Comment ?? []).join(" ");
    const blocked = aRecords(cf.value).includes("0.0.0.0") || /censored|blocked|filtered/i.test(comment);
    cfCheck = blocked ? { status: "blocked" } : cf.value.Status === 3 ? { status: "nxdomain" } : { status: "ok" };
  }
  let q9Check: Check = { status: "error" };
  if (q9.status === "fulfilled") {
    // Quad9 «прячет» вредоносные домены: NXDOMAIN, хотя обычный DNS домен находит
    q9Check = q9.value.Status === 3 && dns.status === "ok" ? { status: "blocked" }
      : q9.value.Status === 3 ? { status: "nxdomain" } : { status: "ok" };
  }
  return { dns, cf: cfCheck, quad9: q9Check };
}

/* ---------- Возраст домена (RDAP — современная замена WHOIS) ---------- */
// Справочник IANA: какой RDAP-сервер отвечает за какую доменную зону. Загружается один раз.
let rdapBootstrap: Promise<Map<string, string>> | null = null;
function rdapServers(): Promise<Map<string, string>> {
  rdapBootstrap ??= withTimeout(5000, async (signal) => {
    const r = await fetch("https://data.iana.org/rdap/dns.json", { signal });
    const d = await r.json();
    const map = new Map<string, string>();
    for (const [tlds, urls] of d.services ?? []) for (const t of tlds) map.set(String(t).toLowerCase(), String(urls[0]));
    return map;
  }).catch(() => {
    rdapBootstrap = null;
    return new Map<string, string>();
  });
  return rdapBootstrap;
}

async function rdapAge(domain: string): Promise<Check> {
  const tld = domain.split(".").pop() ?? "";
  const servers = await rdapServers();
  if (servers.size && !servers.has(tld)) return { status: "unavailable" }; // например, .kz и .ru не поддерживают RDAP
  const base = servers.get(tld);
  const url = base ? `${base.replace(/\/?$/, "/")}domain/${encodeURIComponent(domain)}` : `https://rdap.org/domain/${encodeURIComponent(domain)}`;
  return await withTimeout(5000, async (signal) => {
    const r = await fetch(url, { headers: { accept: "application/rdap+json, application/json", "User-Agent": UA }, signal, redirect: "follow" });
    // 404 от реестра зоны: домена нет в реестре; от запасного rdap.org — зона не поддерживается
    if (r.status === 404) return { status: base ? "notfound" : "unavailable" };
    if (!r.ok) return { status: "error", error: "http_" + r.status };
    const d = await r.json();
    const ev = (d.events ?? []).find((e: Any) => e.eventAction === "registration");
    const created = ev?.eventDate ? new Date(ev.eventDate) : null;
    if (!created || isNaN(+created)) return { status: "unavailable" };
    return { status: "ok", created: created.toISOString().slice(0, 10), days: Math.max(0, Math.floor((Date.now() - +created) / 86400000)) };
  });
}

/* ---------- Перенаправления: куда на самом деле ведёт ссылка (bit.ly → ...) ---------- */
async function followRedirects(start: URL): Promise<Check> {
  const chain = [start.href];
  let current = start;
  for (let hop = 0; hop < 6; hop++) {
    if (isPrivateHost(current.hostname)) return { status: "blocked", chain, final_url: current.href, hops: hop };
    let res: Response;
    try {
      res = await withTimeout(5000, (signal) =>
        fetch(current.href, { method: "HEAD", redirect: "manual", signal, headers: { "User-Agent": UA, Accept: "*/*" } }));
      if ([400, 403, 405, 501].includes(res.status)) {
        res = await withTimeout(5000, (signal) =>
          fetch(current.href, { method: "GET", redirect: "manual", signal, headers: { "User-Agent": UA, Accept: "text/html,*/*" } }));
        await res.body?.cancel();
      }
    } catch {
      return { status: hop ? "partial" : "error", chain, final_url: current.href, hops: hop };
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      let next: URL;
      try {
        next = new URL(loc, current);
      } catch {
        break;
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") break;
      next.hash = "";
      chain.push(next.href);
      current = next;
      continue;
    }
    return { status: "ok", chain, final_url: current.href, hops: chain.length - 1, http_status: res.status };
  }
  return { status: "ok", chain, final_url: current.href, hops: chain.length - 1 };
}

/* ---------- Базы угроз (нужны ключи) ---------- */
async function safeBrowsing(urls: string[]): Promise<Check> {
  if (!GSB_KEY) return { status: "nokey" };
  return await withTimeout(5000, async (signal) => {
    const r = await fetch(`https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(GSB_KEY)}`, {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client: { clientId: "qalqan", clientVersion: "2.0" },
        threatInfo: {
          threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
          platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: urls.map((url) => ({ url })),
        },
      }),
    });
    if (!r.ok) return { status: "error", error: "http_" + r.status };
    const d = await r.json();
    const threats = [...new Set((d.matches ?? []).map((m: Any) => String(m.threatType)))];
    return threats.length ? { status: "match", threats } : { status: "clean" };
  });
}

function base64url(s: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const vtStats = (d: Any) => {
  const s = d?.data?.attributes?.last_analysis_stats ?? {};
  return { malicious: s.malicious ?? 0, suspicious: s.suspicious ?? 0, harmless: s.harmless ?? 0, undetected: s.undetected ?? 0 };
};

async function virusTotal(url: string, domain: string): Promise<Check> {
  if (!VT_KEY) return { status: "nokey" };
  return await withTimeout(7000, async (signal) => {
    const headers = { "x-apikey": VT_KEY, accept: "application/json" };
    let r = await fetch(`https://www.virustotal.com/api/v3/urls/${base64url(url)}`, { headers, signal });
    if (r.status === 429) return { status: "ratelimited" };
    if (r.ok) return { status: "ok", scope: "url", ...vtStats(await r.json()) };
    if (r.status !== 404) return { status: "error", error: "http_" + r.status };
    r = await fetch(`https://www.virustotal.com/api/v3/domains/${encodeURIComponent(domain)}`, { headers, signal });
    if (r.status === 429) return { status: "ratelimited" };
    if (r.status === 404) return { status: "notfound" };
    if (!r.ok) return { status: "error", error: "http_" + r.status };
    return { status: "domain", scope: "domain", ...vtStats(await r.json()) };
  });
}

async function urlhaus(url: string, host: string): Promise<Check> {
  if (!URLHAUS_KEY) return { status: "nokey" };
  return await withTimeout(5000, async (signal) => {
    const post = (path: string, body: Record<string, string>) =>
      fetch(`https://urlhaus-api.abuse.ch/v1/${path}/`, {
        method: "POST", signal, body: new URLSearchParams(body),
        headers: { "Auth-Key": URLHAUS_KEY, "Content-Type": "application/x-www-form-urlencoded" },
      });
    let r = await post("url", { url });
    if (!r.ok) return { status: "error", error: "http_" + r.status };
    let d = await r.json();
    if (d.query_status === "ok") return { status: "listed", threat: d.threat ?? "malware_download", url_status: d.url_status ?? "" };
    r = await post("host", { host });
    if (!r.ok) return { status: "clean" };
    d = await r.json();
    if (d.query_status === "ok" && Number(d.url_count) > 0) return { status: "host_listed", url_count: Number(d.url_count) };
    return { status: "clean" };
  });
}

/* ---------- Анализ страницы (Premium): формы пароля/карты, бренд в заголовке, скачивание файла ---------- */
async function readLimited(r: Response, max: number, charset: string): Promise<string> {
  const reader = r.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(size, max));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.min(c.length, buf.length - off));
    buf.set(part, off);
    off += part.length;
    if (off >= buf.length) break;
  }
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder("utf-8");
  }
  return decoder.decode(buf);
}

async function pageContent(url: string): Promise<Check> {
  if (isPrivateHost(new URL(url).hostname)) return { status: "skipped" };
  return await withTimeout(8000, async (signal) => {
    const r = await fetch(url, {
      redirect: "follow", signal,
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "ru,kk;q=0.9,en;q=0.8" },
    });
    const finalUrl = r.url || url;
    if (isPrivateHost(new URL(finalUrl).hostname)) {
      await r.body?.cancel();
      return { status: "skipped" };
    }
    const ct = (r.headers.get("content-type") ?? "").toLowerCase();
    const cd = (r.headers.get("content-disposition") ?? "").toLowerCase();
    const download = cd.includes("attachment") || /android\.package-archive|octet-stream|x-msdownload|x-msdos-program|java-archive/.test(ct);
    if (download || !ct.includes("html")) {
      await r.body?.cancel();
      return { status: "ok", url: finalUrl, http_status: r.status, content_type: ct.split(";")[0], download, html: false };
    }
    const charset = /charset=([\w-]+)/i.exec(ct)?.[1] ?? "utf-8";
    const html = await readLimited(r, 400_000, charset);
    const title = (html.match(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const password = /<input[^>]+type\s*=\s*["']?password/i.test(html);
    const card = /autocomplete\s*=\s*["']?cc-(number|csc|exp)/i.test(html) ||
      /<input[^>]+(name|id|placeholder)\s*=\s*["'][^"']*(card.?number|cardnum|cc-?num|cvv|cvc|номер карты|срок действия)/i.test(html);
    const otp = /autocomplete\s*=\s*["']?one-time-code/i.test(html) ||
      /<input[^>]+(name|id|placeholder)\s*=\s*["'][^"']*(otp|sms.?code|код из смс|смс.?код)/i.test(html);
    const metaRefresh = /<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]+url=/i.test(html);
    let externalForm = "";
    const pageDomain = registrable(new URL(finalUrl).hostname);
    for (const m of html.matchAll(/<form[^>]+action\s*=\s*["']([^"']+)["']/gi)) {
      try {
        const a = new URL(m[1], finalUrl);
        if ((a.protocol === "http:" || a.protocol === "https:") && registrable(a.hostname) !== pageDomain) {
          externalForm = a.hostname;
          break;
        }
      } catch { /* битый адрес формы — пропускаем */ }
    }
    const text = html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim().slice(0, 1500);
    return { status: "ok", url: finalUrl, http_status: r.status, content_type: "text/html", html: true, download: false,
      title, password, card, otp, meta_refresh: metaRefresh, external_form: externalForm, text };
  });
}

/* ---------- Все проверки ---------- */
async function runChecks(u: URL, premium: boolean) {
  const redirects = await safe(() => followRedirects(u));
  let final = u;
  if (typeof redirects.final_url === "string") {
    try {
      final = new URL(redirects.final_url);
    } catch { /* остаёмся на исходном адресе */ }
  }
  const host = final.hostname.toLowerCase();
  const domain = registrable(host);
  const urls = [...new Set([u.href, final.href])];
  const [dns, rdap, gsb, vt, uh, content] = await Promise.all([
    dnsChecks(host),
    isIP(host) || hostingSuffix(host) ? Promise.resolve<Check>({ status: "skipped" }) : safe(() => rdapAge(domain)),
    safe(() => safeBrowsing(urls)),
    safe(() => virusTotal(final.href, domain)),
    safe(() => urlhaus(final.href, host)),
    premium ? safe(() => pageContent(final.href)) : Promise.resolve<Check>({ status: "premium" }),
  ]);
  return { ...dns, rdap, redirects, gsb, vt, urlhaus: uh, content, checked_host: host };
}

async function rpc(fn: string, args: Record<string, unknown>, auth: string, apikey: string) {
  try {
    const r = await withTimeout(6000, (signal) =>
      fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST", signal, body: JSON.stringify(args),
        headers: { "Content-Type": "application/json", apikey, Authorization: auth },
      }));
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) as Any };
  } catch {
    return { ok: false, status: 0, data: null as Any };
  }
}

// Кэш на время жизни экземпляра функции: одинаковые ссылки не проверяем повторно 10 минут
const CACHE = new Map<string, { t: number; v: unknown }>();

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
  const u = normalizeUrl(body?.url);
  if (!u) return json({ error: "bad_url" }, 400);

  const q = await rpc("fs_consume_quota", {}, auth, req.headers.get("apikey") || SUPABASE_ANON_KEY);
  if (q.status === 401 || q.status === 403) return json({ error: "auth_required" }, 401);
  if (!q.ok || !q.data) return json({ error: "quota_unavailable", detail: q.data?.message ?? null }, 502);
  const quota = q.data;
  if (quota.banned) return json({ error: "banned" }, 403);
  if (!quota.allowed) return json({ limited: true, quota, url: u.href });

  const key = u.href + "|" + (quota.premium ? 1 : 0);
  const cached = CACHE.get(key);
  let checks: unknown;
  if (cached && Date.now() - cached.t < 10 * 60_000) {
    checks = cached.v;
  } else {
    checks = await runChecks(u, !!quota.premium);
    CACHE.set(key, { t: Date.now(), v: checks });
    if (CACHE.size > 300) CACHE.delete(CACHE.keys().next().value as string);
  }
  return json({ checks, quota, url: u.href });
});
