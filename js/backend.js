/* Qalqan — связь с сервером (Supabase) и онлайн-проверки из браузера.
   Режимы: cloud — в config.js указан Supabase; local — сервер не настроен (демо: всё хранится в браузере).
   Важно: всё, что касается денег и лимитов (Premium, оплаты, количество проверок), решает сервер —
   браузер только показывает результат. */
(function () {
  "use strict";
  const CFG = window.FS_CONFIG || {};
  const A = window.FSAnalyzer;
  const SUPABASE_JS = {
    src: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js",
    integrity: "sha384-0w2KAL2YHP6wKOkUDzkCDGgVvfmHnj02DHeQ6XcHOgTfFsGyonKOpShMH1x6nk9o",
  };
  const LIMITS = Object.assign({ free: 10, premium: 300 }, CFG.LIMITS || {});
  const mode = CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY ? "cloud" : "local";
  const HISTORY_KEY = "fs_history_v2";

  let sb = null;
  let online = false;
  let user = null;
  let me = defaultMe();
  let setupProblem = null; // например, не выполнена SQL-миграция
  const listeners = new Set();

  function defaultMe() {
    return {
      is_premium: mode === "local", premium_until: null, trial_used: false, is_admin: false, demo: mode === "local",
      banned: false, ban_reason: null, email_verified: mode === "local", admin_pending: null,
      web_checks_today: 0, daily_limit: LIMITS.free, free_limit: LIMITS.free, premium_limit: LIMITS.premium,
    };
  }
  const emit = (type, data) => listeners.forEach((fn) => { try { fn(type, data); } catch (e) { console.error(e); } });
  const fail = (key, extra) => Object.assign(new Error(key), { key, extra: extra || null });
  // Ссылки из писем (подтверждение почты, сброс пароля) всегда открывают приложение
  const siteUrl = () => new URL("app.html", location.href).href;
  const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(fail("timeout")), ms))]);

  async function fetchTimeout(url, opts, ms) {
    const ctl = new AbortController();
    const id = setTimeout(() => ctl.abort(), ms || 6000);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctl.signal })); } finally { clearTimeout(id); }
  }

  function loadScript(src, integrity) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      if (integrity) s.integrity = integrity; // SRI: если файл на CDN подменят, браузер его не выполнит
      s.crossOrigin = "anonymous";
      s.referrerPolicy = "no-referrer";
      s.onload = resolve;
      s.onerror = () => reject(new Error("load " + src));
      document.head.appendChild(s);
    });
  }

  /* ---------- Запуск и вход ---------- */
  async function init() {
    if (mode === "local") { emit("ready"); return; }
    try {
      if (!(window.supabase && window.supabase.createClient)) await timeout(loadScript(SUPABASE_JS.src, SUPABASE_JS.integrity), 15000);
      sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      online = true;
    } catch (e) {
      console.warn("Qalqan: supabase-js не загрузился", e);
      emit("offline");
      emit("ready");
      return;
    }
    try {
      const { data } = await sb.auth.getSession();
      await setSession(data && data.session);
    } catch (e) { console.warn("getSession", e); }
    sb.auth.onAuthStateChange((event, session) => {
      // Внутри обработчика нельзя ждать другие вызовы Supabase — откладываем
      setTimeout(() => {
        if (event === "PASSWORD_RECOVERY") emit("recovery");
        setSession(session, event === "USER_UPDATED");
      }, 0);
    });
    emit("ready");
  }

  async function setSession(session, force) {
    const u = session && session.user;
    const changed = (u ? u.id : null) !== (user ? user.id : null);
    if (!changed && !force) return;
    const meta = (u && u.user_metadata) || {};
    user = u ? { id: u.id, email: u.email || "", name: String(meta.name || ""), phone: String(meta.phone || "") } : null;
    me = defaultMe();
    if (user) await refreshMe();
    emit("auth", user);
    emit("me", me);
  }

  async function refreshMe() {
    if (!sb || !user) { me = defaultMe(); emit("me", me); return me; }
    const { data, error } = await sb.rpc("fs_me");
    if (!error && data) {
      me = Object.assign(defaultMe(), data);
      setupProblem = null;
    } else {
      console.warn("fs_me", error);
      if (error && (error.code === "PGRST202" || /fs_me/.test(error.message || ""))) setupProblem = "migration";
      // Запасной вариант для базы без миграции: читаем дату Premium из профиля
      try {
        const p = await sb.from("profiles").select("premium_until").eq("id", user.id).maybeSingle();
        const until = p.data && p.data.premium_until;
        me = Object.assign(defaultMe(), { premium_until: until || null, is_premium: !!until && new Date(until) > new Date() });
      } catch (e) { me = defaultMe(); }
    }
    emit("me", me);
    return me;
  }

  function authError(error) {
    const code = (error && (error.code || error.error_code)) || "";
    const msg = String((error && error.message) || "").toLowerCase();
    if (msg.includes("email_signup_disabled") || msg.includes("database error saving new user")) return fail("err.signup_closed");
    if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered")) return fail("err.exists");
    if (code === "invalid_credentials" || msg.includes("invalid login")) return fail("err.invalid_login");
    if (code === "email_not_confirmed" || msg.includes("not confirmed")) return fail("err.not_confirmed");
    if (code === "same_password" || msg.includes("different from the old")) return fail("err.same_pass");
    if (code === "weak_password" || msg.includes("weak") || msg.includes("password should")) return fail("err.pass_weak");
    if (code.includes("rate_limit") || msg.includes("rate limit") || msg.includes("too many") || (error && error.status === 429)) return fail("err.rate");
    if (msg.includes("failed to fetch") || msg.includes("network")) return fail("err.network");
    return fail("err.generic", { msg: (error && error.message) || "unknown" });
  }
  const needServer = () => { if (!sb) throw fail(mode === "local" ? "acc.server_off" : "err.server"); };

  async function signUp({ email, password, name, phone }) {
    needServer();
    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name, phone }, emailRedirectTo: siteUrl() } });
    if (error) throw authError(error);
    // Supabase не раскрывает, занята ли почта: для существующего адреса приходит пользователь без identities
    if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw fail("err.exists");
    return { needsConfirm: !(data && data.session) };
  }
  async function signIn(email, password) {
    needServer();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw authError(error);
  }
  // Публичные настройки входа Supabase: включён ли Google, нужно ли подтверждать почту
  let authCfg = null;
  async function authSettings() {
    if (authCfg) return authCfg;
    if (mode !== "cloud") return {};
    try {
      const base = String(CFG.SUPABASE_URL).replace(/\/+$/, "");
      const r = await fetchTimeout(base + "/auth/v1/settings", { headers: { apikey: CFG.SUPABASE_ANON_KEY } }, 6000);
      authCfg = r.ok ? await r.json() : {};
    } catch (e) { authCfg = {}; }
    return authCfg;
  }
  const googleEnabled = async () => !!((await authSettings()).external || {}).google;

  // Вход через Google: Google сам подтверждает, что почта существует. После входа вернёмся на нужную страницу.
  async function signInWithGoogle(next) {
    needServer();
    if (!(await googleEnabled())) throw fail("err.google");
    try { if (next) sessionStorage.setItem("fs_after_login", next); } catch (e) { /* без sessionStorage — просто на главную */ }
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: siteUrl(), queryParams: { prompt: "select_account" } } });
    if (error) {
      const m = String(error.message || "").toLowerCase();
      throw m.includes("provider") && (m.includes("not enabled") || m.includes("unsupported")) ? fail("err.google") : authError(error);
    }
  }
  async function resendConfirm(email) {
    needServer();
    const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: siteUrl() } });
    if (error) throw authError(error);
  }
  async function signOut() {
    if (sb) await sb.auth.signOut().catch(() => {});
    await setSession(null);
  }
  async function resetPassword(email) {
    needServer();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: siteUrl() });
    if (error) throw authError(error);
  }
  async function updatePassword(password) {
    needServer();
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw authError(error);
  }

  /* Проверка пароля по базе утечек Have I Been Pwned (k-анонимность: уходят только 5 символов SHA-1) */
  async function pwnedCount(password) {
    try {
      const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
      const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const r = await fetchTimeout("https://api.pwnedpasswords.com/range/" + hex.slice(0, 5), { headers: { "Add-Padding": "true" } }, 5000);
      if (!r.ok) return null;
      const suffix = hex.slice(5);
      for (const line of (await r.text()).split("\n")) {
        const [s, c] = line.trim().split(":");
        if (s === suffix) return parseInt(c, 10) || 0;
      }
      return 0;
    } catch (e) { return null; } // сервис недоступен — не мешаем регистрации
  }

  /* ---------- Онлайн-проверки из браузера (без ключей) ---------- */
  async function dohJson(base, name) {
    const r = await fetchTimeout(base + "?name=" + encodeURIComponent(name) + "&type=A", { headers: { accept: "application/dns-json" } }, 5000);
    if (!r.ok) throw new Error("doh " + r.status);
    return r.json();
  }
  const aRecords = (d) => ((d && d.Answer) || []).filter((a) => a.type === 1).map((a) => String(a.data));

  // Реестр IANA: у каких доменных зон есть RDAP и где их сервер (браузер кэширует его на сутки).
  // У .kz и .ru RDAP нет — для них запрос не отправляем вовсе.
  let rdapBoot = null;
  function rdapBootstrap() {
    if (!rdapBoot) {
      rdapBoot = fetchTimeout("https://data.iana.org/rdap/dns.json", {}, 7000)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((j) => { if (!j || !Array.isArray(j.services)) { rdapBoot = null; return null; } return j; });
    }
    return rdapBoot;
  }

  async function rdapAge(domain) {
    try {
      let url = "https://rdap.org/domain/" + encodeURIComponent(domain);
      const boot = await rdapBootstrap();
      if (boot) {
        const tld = domain.split(".").pop();
        const svc = boot.services.find((x) => Array.isArray(x[0]) && x[0].includes(tld));
        const server = svc && Array.isArray(svc[1]) ? svc[1].find((u) => /^https:\/\//.test(u)) : null;
        if (!server) return { status: "unavailable" };
        url = server.replace(/\/?$/, "/") + "domain/" + encodeURIComponent(domain);
      }
      const r = await fetchTimeout(url, { headers: { accept: "application/rdap+json, application/json" } }, 7000);
      if (r.status === 404) return { status: boot ? "notfound" : "unavailable" };
      if (!r.ok) return { status: "error" };
      const d = await r.json();
      const ev = (d.events || []).find((e) => e.eventAction === "registration");
      const created = ev && ev.eventDate ? new Date(ev.eventDate) : null;
      if (!created || isNaN(+created)) return { status: "unavailable" };
      return { status: "ok", created: created.toISOString().slice(0, 10), days: Math.max(0, Math.floor((Date.now() - +created) / 86400000)) };
    } catch (e) { return { status: "error" }; }
  }

  async function browserChecks(url) {
    const local = A.analyzeURL(url);
    const serverOnly = { status: "server_only" };
    const base = { redirects: serverOnly, gsb: serverOnly, vt: serverOnly, urlhaus: serverOnly, content: serverOnly };
    if (!local.ok || !local.host) return base;
    if (local.isIP) return Object.assign(base, { dns: { status: "skipped" }, cf: { status: "skipped" }, quad9: { status: "skipped" }, rdap: { status: "skipped" } });
    const host = local.host;
    // Quad9 из браузера отвечает нестабильно (CORS) — его проверяет только сервер
    const google = dohJson("https://dns.google/resolve", host);
    // Если сам домен не существует (NXDOMAIN), в реестре его тоже нет — RDAP не запрашиваем
    const age = A.hostingSuffix(host) ? Promise.resolve({ status: "skipped" })
      : google.then((d) => (host === local.domain && d && d.Status === 3 ? { status: "skipped" } : rdapAge(local.domain)), () => rdapAge(local.domain));
    const [g, cf, rdap] = await Promise.allSettled([
      google,
      dohJson("https://security.cloudflare-dns.com/dns-query", host),
      age,
    ]);
    const dns = g.status !== "fulfilled" ? { status: "error" }
      : g.value.Status === 3 ? { status: "nxdomain" } : g.value.Status === 0 ? { status: "ok", ips: aRecords(g.value).slice(0, 4) } : { status: "error" };
    let cfc = { status: "error" };
    if (cf.status === "fulfilled") {
      const comment = [].concat(cf.value.Comment || []).join(" ");
      cfc = aRecords(cf.value).includes("0.0.0.0") || /censored|blocked|filtered/i.test(comment) ? { status: "blocked" }
        : cf.value.Status === 3 ? { status: "nxdomain" } : { status: "ok" };
    }
    return Object.assign(base, { dns, cf: cfc, quad9: serverOnly, rdap: rdap.status === "fulfilled" ? rdap.value : { status: "error" } });
  }

  function applyQuota(q) {
    if (!q) return;
    me = Object.assign({}, me, { web_checks_today: q.used, daily_limit: q.limit });
    emit("me", me);
  }

  // Код ошибки из ответа Edge Function (например, { error: "banned" } со статусом 403)
  async function fnErrorCode(error) {
    try {
      const res = error && error.context;
      if (res && typeof res.json === "function") { const d = await res.clone().json(); return d && d.error ? String(d.error) : ""; }
    } catch (e) { /* ответ не JSON */ }
    return "";
  }

  /* Полная проверка через сервер (если вошли), иначе — из браузера */
  async function checkOnline(url) {
    if (sb && user) {
      try {
        const { data, error } = await timeout(sb.functions.invoke("check-url", { body: { url } }), 30000);
        if (!error && data && data.checks) { applyQuota(data.quota); return { source: "server", checks: data.checks, quota: data.quota }; }
        if (!error && data && data.limited) {
          applyQuota(data.quota);
          return { source: "browser", limited: true, quota: data.quota, checks: await browserChecks(url) };
        }
        if (error && (await fnErrorCode(error)) === "banned") {
          me = Object.assign({}, me, { banned: true, is_premium: false });
          emit("me", me);
          return { source: "browser", banned: true, checks: await browserChecks(url) };
        }
        console.warn("check-url", error || data);
      } catch (e) { console.warn("check-url", e); }
      return { source: "browser", serverDown: true, checks: await browserChecks(url) };
    }
    return { source: "browser", checks: await browserChecks(url) };
  }

  /* ---------- История проверок ---------- */
  function readLocal() {
    try { const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function writeLocal(list) {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 300))); } catch (e) { /* хранилище переполнено */ }
  }
  const cut = (s, n) => (s == null ? null : String(s).slice(0, n));

  async function saveCheck(entry) {
    const row = {
      kind: entry.kind, url: cut(entry.url, 2048), final_url: cut(entry.final_url, 2048), domain: cut(entry.domain, 255),
      score: Math.max(0, Math.min(100, Math.round(entry.score || 0))), verdict: entry.verdict,
      reasons: (entry.reasons || []).slice(0, 40).map((c) => String(c).slice(0, 40)), details: entry.details || null,
    };
    if (sb && user) {
      const { error } = await sb.from("link_checks").insert(row);
      if (!error) { emit("history"); return; }
      console.warn("link_checks insert", error);
    }
    const list = readLocal();
    list.unshift(Object.assign({ id: "l" + Date.now() + Math.random().toString(36).slice(2, 6), created_at: new Date().toISOString() }, row));
    writeLocal(list);
    emit("history");
  }

  async function listChecks(limit) {
    if (sb && user) {
      const { data, error } = await sb.from("link_checks").select("id,created_at,kind,url,final_url,domain,score,verdict,reasons")
        .order("created_at", { ascending: false }).limit(limit || 100);
      if (!error) return { source: "cloud", items: data || [] };
      console.warn("link_checks select", error);
    }
    return { source: "local", items: readLocal().slice(0, limit || 100) };
  }

  async function clearChecks() {
    if (sb && user) {
      const { error } = await sb.from("link_checks").delete().eq("user_id", user.id);
      if (error) throw fail("common.error");
    } else writeLocal([]);
    emit("history");
  }

  function localStats() {
    const list = readLocal();
    const count = (f) => list.filter(f).length;
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString("en-CA");
      days.push({ day: key, n: count((x) => new Date(x.created_at).toLocaleDateString("en-CA") === key) });
    }
    return {
      total: list.length, safe: count((x) => x.verdict === "safe"), warning: count((x) => x.verdict === "warning"),
      danger: count((x) => x.verdict === "danger"), links: count((x) => x.kind === "link" || x.kind === "chat"),
      sms: count((x) => x.kind === "sms"), qr: count((x) => x.kind === "qr"), days,
    };
  }
  async function myStats() {
    if (sb && user) {
      const { data, error } = await sb.rpc("fs_my_stats");
      if (!error && data) return data;
      console.warn("fs_my_stats", error);
    }
    return localStats();
  }
  async function publicStats() {
    if (!sb) return null;
    const { data, error } = await sb.rpc("fs_public_stats");
    return error ? null : data;
  }

  /* ---------- Ошибки сервера → понятные тексты ---------- */
  function rpcError(error) {
    const m = String((error && error.message) || "");
    if (error && error.code === "23505") return fail("co.err_dup");
    if (m.includes("duplicate_receipt")) return fail("co.err_dup");
    for (const [k, key] of [["trial_disabled", "trial.disabled"], ["trial_used", "trial.used"], ["already_premium", "trial.already"],
      ["too_many_pending", "co.err_many"], ["bad_receipt_path", "co.err_upload"], ["bad_receipt", "co.err_receipt"],
      ["order_expired", "co.err_expired"], ["order_closed", "co.err_closed"], ["order_not_found", "co.err_closed"],
      ["bad_plan", "co.err_plan"], ["email_not_verified", "err.not_verified"], ["banned", "err.banned"],
      ["cannot_target_self", "ad.err_self"], ["target_is_admin", "ad.err_admin_target"], ["last_admin", "ad.err_last_admin"],
      ["target_banned", "ad.err_banned_target"], ["bad_chat_id", "ad.err_chat"], ["forbidden", "ad.forbidden"],
      ["permission denied", "ad.forbidden"], ["user_not_found", "ad.err_not_found"], ["not_authenticated", "co.login"]]) if (m.includes(k)) return fail(key);
    if (/failed to fetch|network/i.test(m)) return fail("err.network");
    return fail("err.generic", { msg: m || "unknown" });
  }

  async function notify(event, paymentId) {
    if (!sb || !user) return null;
    try {
      const lang = (window.FSI18n && window.FSI18n.lang) || "ru";
      const { data, error } = await timeout(sb.functions.invoke("notify", { body: { event, payment_id: paymentId == null ? null : String(paymentId), lang } }), 20000);
      if (error) { console.warn("notify", error); return null; }
      return data;
    } catch (e) { console.warn("notify", e); return null; }
  }

  /* ---------- Тарифы и заказы ---------- */
  // Цены по умолчанию — только для показа, если база недоступна; сумму заказа всегда считает сервер
  const DEFAULT_PLANS = [
    { code: "w1", amount: 200, days: 7, active: true, sort: 1 },
    { code: "m1", amount: 500, days: 30, active: true, sort: 2 },
    { code: "y1", amount: 3000, days: 365, active: true, sort: 3 },
  ];
  let plansCache = null;
  async function plans(force) {
    if (plansCache && !force) return plansCache;
    if (sb) {
      try {
        const { data, error } = await sb.from("plans").select("code,amount,days,active,sort").order("sort");
        if (!error && Array.isArray(data) && data.length) { plansCache = data; return plansCache; }
        if (error) console.warn("plans", error);
      } catch (e) { console.warn("plans", e); }
    }
    return DEFAULT_PLANS;
  }

  async function createOrder(plan) {
    needServer();
    if (!user) throw fail("co.login");
    const { data, error } = await sb.rpc("fs_create_order", { p_plan: plan });
    if (error) throw rpcError(error);
    return data;
  }

  const RECEIPT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf" };
  const receiptOk = (file) => !!file && !!RECEIPT_TYPES[file.type] && file.size > 0 && file.size <= 5 * 1024 * 1024;

  // Чек по заказу: файл в закрытое хранилище receipts/<user_id>/…, затем заявка уходит админу
  async function submitReceipt({ order, receipt, file }) {
    needServer();
    if (!user) throw fail("co.login");
    if (!receiptOk(file)) throw fail("co.err_file");
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
    const path = user.id + "/" + Date.now() + "-" + rand + "." + RECEIPT_TYPES[file.type];
    const up = await sb.storage.from("receipts").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "3600" });
    if (up.error) { console.warn("receipt upload", up.error); throw fail("co.err_upload"); }
    const { data, error } = await sb.rpc("fs_submit_receipt", { p_order: String(order), p_receipt: receipt, p_receipt_path: path });
    if (error) throw rpcError(error);
    const res = await notify("payment_submitted", data && data.id);
    return Object.assign({}, data, { notified: !!(res && (res.sent || res.telegram)) });
  }

  async function cancelOrder(order) {
    needServer();
    const { data, error } = await sb.rpc("fs_cancel_order", { p_order: String(order) });
    if (error) throw rpcError(error);
    return data;
  }

  async function myPayments() {
    if (!sb || !user) return [];
    const { data, error } = await sb.from("payments").select("*").order("created_at", { ascending: false }).limit(20);
    if (error) { console.warn("payments", error); return []; }
    return data || [];
  }

  /* ---------- AI-помощник ---------- */
  async function chat(body) {
    if (!sb || !user) throw fail("no_server");
    const { data, error } = await timeout(sb.functions.invoke("chat", { body }), 45000);
    if (error || !data || !data.answer) {
      let detail = "";
      try {
        const res = error && error.context;
        if (res && typeof res.json === "function") {
          const d = await res.clone().json();
          detail = String((d && (d.detail || d.error)) || "");
        }
      } catch (e) { /* ответ не JSON */ }
      throw fail("ai_unavailable", { detail: detail.slice(0, 300) });
    }
    return data.answer;
  }

  /* ---------- Администратор (все проверки прав — в базе) ---------- */
  const admin = {
    async stats() {
      const { data, error } = await sb.rpc("fs_admin_stats");
      if (error) throw rpcError(error);
      return data;
    },
    async payments(status) {
      const { data, error } = await sb.rpc("fs_admin_payments", { p_status: status || null, p_limit: 200 });
      if (error) throw rpcError(error);
      return data || [];
    },
    async review(id, approve, note) {
      const { data, error } = await sb.rpc("fs_admin_review", { p_id: String(id), p_approve: !!approve, p_note: note || null });
      if (error) throw rpcError(error);
      const res = await notify("payment_reviewed", id);
      return Object.assign({}, data, { mailed: !!(res && res.sent) });
    },
    async grant(email, days) {
      const { data, error } = await sb.rpc("fs_admin_grant", { p_email: email, p_days: days });
      if (error) throw rpcError(error);
      return data;
    },
    async users(query, filter, offset) {
      const { data, error } = await sb.rpc("fs_admin_users", { p_query: query || null, p_filter: filter || "all", p_limit: 50, p_offset: offset || 0 });
      if (error) throw rpcError(error);
      return data || { total: 0, items: [] };
    },
    async setPremium(userId, days) {
      const { data, error } = await sb.rpc("fs_admin_set_premium", { p_user: userId, p_days: days });
      if (error) throw rpcError(error);
      return data;
    },
    async setAdmin(userId, on) {
      const { data, error } = await sb.rpc("fs_admin_set_admin", { p_user: userId, p_on: !!on });
      if (error) throw rpcError(error);
      return data;
    },
    // Бан, разбан и удаление идут через Edge Function "admin": ей нужен служебный ключ для Supabase Auth
    async userAction(action, userId, reason) {
      const { data, error } = await timeout(sb.functions.invoke("admin", { body: { action, user_id: userId, reason: reason || null } }), 30000);
      if (error) {
        const code = await fnErrorCode(error);
        throw code ? rpcError({ message: code }) : fail("err.server");
      }
      return data;
    },
    async log() {
      const { data, error } = await sb.rpc("fs_admin_log", { p_limit: 150 });
      if (error) throw rpcError(error);
      return data || [];
    },
    async setPlan(code, amount, days, active) {
      const { data, error } = await sb.rpc("fs_admin_set_plan", { p_code: code, p_amount: amount, p_days: days, p_active: !!active });
      if (error) throw rpcError(error);
      plansCache = null;
      return data;
    },
    async myTg() {
      const { data, error } = await sb.rpc("fs_admin_my_tg");
      if (error) throw rpcError(error);
      return (data && data.tg_chat_id) || "";
    },
    async setTg(chatId) {
      const { data, error } = await sb.rpc("fs_admin_set_tg", { p_chat_id: chatId || null });
      if (error) throw rpcError(error);
      return data;
    },
    async tgFind() {
      const { data, error } = await timeout(sb.functions.invoke("notify", { body: { event: "tg_find" } }), 20000);
      if (error) return { ok: false, error: (await fnErrorCode(error)) || "server" };
      return data || { ok: false };
    },
    async tgTest() {
      const { data, error } = await timeout(sb.functions.invoke("notify", { body: { event: "tg_test" } }), 20000);
      if (error) return { ok: false, error: (await fnErrorCode(error)) || "server" };
      return data || { ok: false };
    },
    async receiptUrl(path) {
      const { data, error } = await sb.storage.from("receipts").createSignedUrl(path, 120);
      if (error || !data) throw fail("common.error");
      return data.signedUrl;
    },
  };

  window.FSBackend = {
    init, mode, LIMITS, receiptOk,
    get online() { return online; }, get user() { return user; }, get me() { return me; }, get setupProblem() { return setupProblem; },
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    signUp, signIn, signInWithGoogle, googleEnabled, resendConfirm, signOut, resetPassword, updatePassword, pwnedCount, refreshMe,
    checkOnline, browserChecks, saveCheck, listChecks, clearChecks, myStats, publicStats,
    plans, createOrder, submitReceipt, cancelOrder, myPayments, notify, chat, admin,
  };
})();
