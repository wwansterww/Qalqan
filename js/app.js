/* Qalqan — интерфейс: навигация, проверка ссылок и SMS, история, тарифы, оплата, аккаунт.
   Без встроенных обработчиков (onclick) — всё через data-action, чтобы работала строгая политика CSP. */
(function () {
  "use strict";
  const A = window.FSAnalyzer, B = window.FSBackend, I = window.FSI18n;
  const { t, th, esc } = I;
  const CFG = window.FS_CONFIG || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const PAGES = ["home", "qr", "history", "pricing", "checkout", "account", "assistant", "admin", "about"];
  const TITLES = { checkout: "co.title", admin: "ad.title" };
  const ONLINE_MAX = 3; // в SMS онлайн проверяем первые 3 ссылки
  const actions = {}, forms = {}, hooks = {}, pageListeners = [];
  let current = null, ready = false, offline = false, afterLogin = null, recovery = false;

  /* ---------- Тарифы: цены берутся из базы (их меняет админ), здесь — только показ ---------- */
  const PLAN_ORDER = ["w1", "m1", "y1"];
  const FALLBACK_PLANS = [{ code: "w1", amount: 200, days: 7 }, { code: "m1", amount: 500, days: 30 }, { code: "y1", amount: 3000, days: 365 }];
  let planList = null;
  const planOf = (code) => (planList || FALLBACK_PLANS).find((x) => x.code === code);
  const money = (n) => I.fmtMoney(n);
  async function loadPlans(force) {
    const list = await B.plans(force);
    planList = (list || []).filter((x) => x.active !== false && PLAN_ORDER.includes(x.code));
    if (!planList.length) planList = FALLBACK_PLANS.slice();
    return planList;
  }
  const perDay = (x) => money(Math.max(1, Math.round(x.amount / x.days)));
  const daysText = (n) => n + " " + I.plural(n, I.lang === "en" ? ["day", "days"] : ["день", "дня", "дней"]);
  const planName = (code) => t("pay.plan_" + (["w1", "m1", "y1", "m3"].includes(code) ? code : "m1"));
  // Выгода годового тарифа относительно 12 месяцев по месячной цене
  function yearSave() {
    const mo = planOf("m1"), yr = planOf("y1");
    if (!mo || !yr) return 0;
    const full = mo.amount * 12;
    return full > yr.amount ? Math.round((1 - yr.amount / full) * 100) : 0;
  }

  /* ---------- Мелкие помощники ---------- */
  let toastTimer = null;
  function toast(msg, kind) {
    const el = $("#toast");
    el.textContent = msg;
    el.className = "toast" + (kind ? " " + kind : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }
  // Ширину/высоту полосок задаём из JS: встроенные style="" запрещены политикой CSP
  function sizes(root) {
    $$("[data-w]", root).forEach((el) => { el.style.width = Math.max(0, Math.min(100, +el.dataset.w || 0)) + "%"; });
    $$("[data-h]", root).forEach((el) => { el.style.height = Math.max(0, Math.min(100, +el.dataset.h || 0)) + "%"; });
  }
  function html(el, markup) { el.innerHTML = markup; sizes(el); }
  const errText = (e) => (e && e.key && I.has(e.key) ? t(e.key, e.extra || undefined) : t("common.error"));
  const notice = (kind, text) => `<div class="notice ${kind}">${text}</div>`;
  const spinner = (text) => `<div class="pending"><span class="spinner" aria-hidden="true"></span>${text}</div>`;
  const short = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));
  // Иконки (Tabler Icons, MIT): контурные SVG вместо эмодзи — одинаково выглядят на всех устройствах
  const IC = {
    "check": '<path d="M5 12l5 5l10 -10"/>',
    "shield-check": '<path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06"/><path d="M15 19l2 2l4 -4"/>',
    "shield-x": '<path d="M13.252 20.601c-.408 .155 -.826 .288 -1.252 .399a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.19 7.357"/><path d="M22 22l-5 -5"/><path d="M17 22l5 -5"/>',
    "alert": '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0"/><path d="M12 16h.01"/>',
    "info": '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/>',
    "star": '<path d="M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873l-6.158 -3.245"/>',
    "lock": '<path d="M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6"/><path d="M11 16a1 1 0 1 0 2 0a1 1 0 0 0 -2 0"/><path d="M8 11v-4a4 4 0 1 1 8 0v4"/>',
    "sparkles": '<path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6"/>',
    "copy": '<path d="M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666"/><path d="M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1"/>',
    "eye": '<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6"/>',
    "tool": '<path d="M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5"/>',
    "search": '<path d="M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0"/><path d="M21 21l-6 -6"/>',
    "clipboard": '<path d="M9 5h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2h-2"/><path d="M9 5a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2"/>',
    "camera": '<path d="M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2"/><path d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
    "photo": '<path d="M15 8h.01"/><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12"/><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"/>',
    "receipt": '<path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2l-3 2m4 -14h6m-6 4h6m-2 4h2"/>',
    "x": '<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>',
    "mail": '<path d="M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10"/><path d="M3 7l9 6l9 -6"/>',
    "link": '<path d="M9 15l6 -6"/><path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464"/><path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"/>',
    "message": '<path d="M8 9h8"/><path d="M8 13h6"/><path d="M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12"/>',
    "qrcode": '<path d="M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"/><path d="M7 17l0 .01"/><path d="M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"/><path d="M7 7l0 .01"/><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"/><path d="M17 7l0 .01"/><path d="M14 14l3 0"/><path d="M20 14l0 .01"/><path d="M14 14l0 3"/><path d="M14 20l3 0"/><path d="M17 17l3 0"/><path d="M20 17l0 3"/>',
    "download": '<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2"/><path d="M7 11l5 5l5 -5"/><path d="M12 4l0 12"/>',
    "refresh": '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
    "clock": '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 7v5l3 3"/>',
    "arrow-right": '<path d="M5 12l14 0"/><path d="M13 18l6 -6"/><path d="M13 6l6 6"/>',
    "ban": '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M5.7 5.7l12.6 12.6"/>',
    "trash": '<path d="M4 7l16 0"/><path d="M10 11l0 6"/><path d="M14 11l0 6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"/><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"/>',
    "user": '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/><path d="M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/>',
    "users": '<path d="M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/>',
    "plus": '<path d="M12 5l0 14"/><path d="M5 12l14 0"/>',
    "settings": '<path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
    "bell": '<path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/>',
    "send": '<path d="M10 14l11 -11"/><path d="M21 3l-6.5 18a.55 .55 0 0 1 -1 0l-3.5 -7l-7 -3.5a.55 .55 0 0 1 0 -1l18 -6.5"/>',
    "credit-card": '<path d="M3 8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3l0 -8"/><path d="M3 10l18 0"/><path d="M7 15l.01 0"/><path d="M11 15l2 0"/>',
    "chart-bar": '<path d="M3 13a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -6"/><path d="M15 9a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -10"/><path d="M9 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -14"/><path d="M4 20h14"/>',
    "shield": '<path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3"/>',
    "history": '<path d="M12 8l0 4l2 2"/><path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5"/>',
    "external-link": '<path d="M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6"/><path d="M11 13l9 -9"/><path d="M15 4h5v5"/>',
    "minus": '<path d="M5 12l14 0"/>',
  };
  const icon = (name, cls) => `<svg class="ic${cls ? " " + cls : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${IC[name] || ""}</svg>`;
  window.FSIcon = icon;
  const VICON = { safe: icon("shield-check"), warning: icon("alert"), danger: icon("shield-x") };

  async function copyText(text, okKey) {
    try { await navigator.clipboard.writeText(text); toast(t(okKey), "safe"); } catch (e) { toast(t("common.copy_fail"), "warning"); }
  }

  /* ---------- Навигация (#страница?параметры) ---------- */
  function parseHash() {
    const h = location.hash.slice(1);
    if (/(^|&)(access_token|refresh_token|error|error_code|error_description)=/.test(h)) return { page: "account", auth: new URLSearchParams(h) };
    const [page, q] = h.split("?");
    return { page: PAGES.includes(page) ? page : "home", params: new URLSearchParams(q || "") };
  }
  function route() {
    const r = parseHash();
    if (r.auth && r.auth.get("error_description")) {
      toast(r.auth.get("error_description").replace(/\+/g, " "), "danger");
      history.replaceState(null, "", location.pathname + location.search + "#account");
    }
    show(r.page, r.params || new URLSearchParams());
  }
  function go(page, params) {
    const h = "#" + page + (params ? "?" + new URLSearchParams(params).toString() : "");
    if (location.hash === h) route(); else location.hash = h;
  }
  function show(page, params) {
    const changed = page !== current;
    current = page;
    $$(".page").forEach((s) => s.classList.toggle("active", s.id === page));
    $$(".nav a").forEach((a) => {
      const on = a.getAttribute("href") === "#" + page;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.title = "Qalqan — " + t(TITLES[page] || "nav." + page);
    // на узком экране меню прокручивается — показываем активную вкладку
    const nav = $(".nav"), act = $(".nav a.active");
    if (nav && act && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: Math.max(0, act.offsetLeft - (nav.clientWidth - act.offsetWidth) / 2), behavior: ready ? "smooth" : "auto" });
    pageListeners.forEach((fn) => fn(page));
    if (hooks[page]) hooks[page](params || new URLSearchParams());
    if (changed && ready) {
      window.scrollTo(0, 0);
      const h1 = $("#" + page + " h1");
      if (h1) h1.focus({ preventScroll: true });
    }
  }
  const rerender = () => { if (current && hooks[current]) hooks[current](parseHash().params || new URLSearchParams()); };

  /* ---------- Шапка, баннеры, замки Premium ---------- */
  function updateChrome() {
    const me = B.me, user = B.user;
    const acc = $("#accountBtn");
    acc.textContent = user ? (user.name || user.email) : t("top.login");
    acc.title = user ? user.email : "";
    acc.setAttribute("href", user || B.mode === "local" ? "#account" : "login.html" + (current && current !== "account" ? "?next=" + current : ""));
    const badge = $("#proBadge");
    badge.hidden = !me.is_premium;
    badge.textContent = me.demo ? "DEMO" : "PRO";
    $("#navAdmin").hidden = !me.is_admin;
    const nBadge = $("#navAdminBadge");
    if (nBadge) { const n = me.is_admin ? Number(me.admin_pending) || 0 : 0; nBadge.hidden = !n; nBadge.textContent = n > 99 ? "99+" : String(n); }
    $$(".nav .star").forEach((s) => { s.hidden = !!me.is_premium; });
    const banner = $("#banner");
    const banned = !!(user && me.banned);
    banner.hidden = !(B.mode === "local" || offline || banned);
    banner.classList.toggle("danger", banned);
    banner.textContent = banned ? t("banner.banned") + (me.ban_reason ? " " + t("acc.ban_reason", { reason: me.ban_reason }) : "")
      : B.mode === "local" ? t("banner.demo") : t("banner.offline");
    $("#premiumPromo").hidden = !!me.is_premium;
    $("#promoText").textContent = t("promo.text", { premium: me.premium_limit, price: money((planOf("w1") || FALLBACK_PLANS[0]).amount) });
    updateQuotaLine();
  }

  function updateQuotaLine() {
    const el = $("#quotaLine"), me = B.me;
    if (B.mode === "local") { el.textContent = t("quota.demo"); return; }
    if (!B.user) { html(el, th("quota.guest", { free: me.free_limit }) + ` <a href="login.html?next=home">${th("top.login")}</a>`); return; }
    const left = Math.max(0, me.daily_limit - me.web_checks_today);
    html(el, th("quota.line", { used: me.web_checks_today, limit: me.daily_limit }) + " · " + th("quota.left", { n: left }) +
      (me.is_premium ? "" : ` · <a href="#pricing">Premium: ${esc(me.premium_limit)}</a>`));
  }

  // Карточка «Функция Premium» поверх раздела
  function lockCard(textKey) {
    const user = B.user, me = B.me;
    let buttons = "";
    if (!user) buttons = `<a class="btn btn-gold" href="#account?next=pricing">${th("lock.login")}</a><a class="btn btn-secondary" href="#pricing">${th("lock.plans")}</a>`;
    else if (me.banned) buttons = notice("danger", th("co.banned"));
    else buttons = `<a class="btn btn-gold" href="#pricing">${icon("star")}${th("lock.trial")}</a>`;
    return `<div class="lock-card"><div class="big" aria-hidden="true">${icon("lock")}</div><h3>${th("lock.title")}</h3><p>${th(textKey)}</p><div class="row">${buttons}</div></div>`;
  }

  async function loadGlobal() {
    const el = $("#globalLine");
    const s = await B.publicStats().catch(() => null);
    if (!s) { el.hidden = true; return; }
    el.hidden = false;
    html(el, icon("shield-check") + th("hist.global", { n: I.fmtNum(s.checks_total), d: I.fmtNum(s.danger_total), u: I.fmtNum(s.users) }));
  }
  let globalTimer = null;
  const refreshGlobal = () => { clearTimeout(globalTimer); globalTimer = setTimeout(loadGlobal, 1500); };

  /* ---------- Отображение результата проверки ---------- */
  function reasonParams(r) {
    const p = Object.assign({}, r.params || {});
    if (p.days != null) p.age = I.fmtAge(p.days);
    if (p.years != null) p.age = I.fmtAge(p.years * 365);
    return p;
  }
  function reasonKey(r) {
    if (r.code === "shortener" && r.params && r.params.resolved) return "r.shortener_resolved";
    return I.has("r." + r.code) ? "r." + r.code : "r.unknown";
  }
  const reasonHtml = (r) => th(reasonKey(r), Object.assign({ code: r.code }, reasonParams(r)));
  const reasonPlain = (r) => t(reasonKey(r), Object.assign({ code: r.code }, reasonParams(r))).replace(/<\/?b>/g, "");
  const reasonIcon = (r) => `<i class="dot ${r.hard || r.w >= 50 ? "dot-bad" : r.w >= 15 ? "dot-warn" : r.w > 0 ? "dot-mild" : r.w < 0 || r.code === "trusted" ? "dot-ok" : "dot-info"}"></i>`;
  const sortReasons = (list) => list.slice().sort((a, b) => (b.hard ? 1 : 0) - (a.hard ? 1 : 0) || b.w - a.w);

  function reasonsList(reasons) {
    if (!reasons.length) return `<p class="muted small">${th("result.no_reasons")}</p>`;
    return `<ul class="reasons">${sortReasons(reasons).map((r) => {
      const w = r.w > 0 ? "+" + r.w : r.w < 0 ? "−" + Math.abs(r.w) : "";
      const tags = (r.web ? ` <span class="tag">${th("tag.online")}</span>` : "") + (r.via ? ` <span class="tag">${th("tag.final")}</span>` : "");
      return `<li><span aria-hidden="true">${reasonIcon(r)}</span><span>${reasonHtml(r)}${tags}</span><span class="w">${w}</span></li>`;
    }).join("")}</ul>`;
  }

  function sourcesTable(checks, local, online) {
    const c = checks || {};
    const row = (key, cls, text) => `<tr><td>${th("src." + key)}</td><td class="${cls}">${text}</td></tr>`;
    // Почему источник не проверялся из браузера: не вошли / лимит исчерпан / сервер недоступен
    const serverOnly = online && online.limited ? "st.limit" : online && online.serverDown ? "st.server_down" : "st.server_only";
    const na = (st) => th({ nokey: "st.nokey", server_only: serverOnly, skipped: "st.skipped", unavailable: "st.age_na", notfound: "st.rdap_notfound" }[st] || "st.error");
    const out = [];
    const d = c.dns || {};
    out.push(d.status === "ok" ? row("dns", "st-ok", th("st.exists")) : d.status === "nxdomain" ? row("dns", "st-warn", th("st.nxdomain")) : row("dns", "st-na", na(d.status)));
    for (const k of ["cf", "quad9"]) {
      const x = c[k] || {};
      out.push(x.status === "ok" ? row(k, "st-ok", th("st.clean")) : x.status === "blocked" ? row(k, "st-bad", th("st.blocked"))
        : x.status === "nxdomain" ? row(k, "st-na", th("st.nxdomain")) : row(k, "st-na", na(x.status)));
    }
    const r = c.rdap || {};
    if (r.status === "ok") out.push(row("rdap", r.days < 30 ? "st-bad" : r.days < 180 ? "st-warn" : "st-ok", th("st.age", { date: I.fmtDate(r.created), age: I.fmtAge(r.days) })));
    else out.push(row("rdap", "st-na", na(r.status)));
    const rd = c.redirects || {};
    if (rd.status === "ok" || rd.status === "partial") {
      const fh = A.safeHost(rd.final_url || "");
      if (!rd.hops) out.push(row("redirects", "st-ok", th("st.redir_none")));
      else {
        const other = local && fh && A.registrableDomain(fh) !== local.domain;
        out.push(row("redirects", other ? "st-warn" : "st-ok", th("st.redir_to", { host: A.toUnicodeHost(fh), n: rd.hops })));
      }
    } else out.push(row("redirects", "st-na", rd.status === "blocked" ? th("st.redir_blocked") : na(rd.status)));
    const g = c.gsb || {};
    out.push(g.status === "match" ? row("gsb", "st-bad", th("st.gsb_match", { threats: (g.threats || []).join(", ") }))
      : g.status === "clean" ? row("gsb", "st-ok", th("st.clean")) : row("gsb", "st-na", na(g.status)));
    const v = c.vt || {};
    if (v.status === "ok" || v.status === "domain") {
      const m = v.malicious || 0, s = v.suspicious || 0;
      const total = m + s + (v.harmless || 0) + (v.undetected || 0);
      out.push(m >= 3 ? row("vt", "st-bad", th("st.vt", { n: m, total })) : m >= 1 || s >= 2 ? row("vt", "st-warn", th("st.vt", { n: m || s, total }))
        : row("vt", "st-ok", th("st.vt_clean", { total })));
    } else out.push(row("vt", "st-na", v.status === "notfound" ? th("st.vt_notfound") : v.status === "ratelimited" ? th("st.ratelimited") : na(v.status)));
    const u = c.urlhaus || {};
    out.push(u.status === "listed" ? row("urlhaus", "st-bad", th("st.uh_listed", { threat: u.threat || "malware" }))
      : u.status === "host_listed" ? row("urlhaus", "st-warn", th("st.uh_host", { n: u.url_count || 1 }))
      : u.status === "clean" ? row("urlhaus", "st-ok", th("st.clean")) : row("urlhaus", "st-na", na(u.status)));
    const ct = c.content || {};
    if (ct.status === "ok") {
      const found = [];
      if (ct.password) found.push(t("content.password"));
      if (ct.card) found.push(t("content.card"));
      if (ct.otp) found.push(t("content.otp"));
      if (ct.download) found.push(t("content.download"));
      if (ct.external_form) found.push(t("content.external_form", { host: ct.external_form }));
      let text = found.length ? th("st.content_found", { list: found.join(", ") }) : th("st.content_none");
      if (ct.title) text += `<br><span class="muted small">${th("content.title", { title: short(ct.title, 80) })}</span>`;
      out.push(row("content", found.length ? "st-warn" : "st-ok", text));
    } else out.push(row("content", "st-na", ct.status === "premium" ? `${th("st.premium")} · <a href="#pricing">${th("nav.pricing")}</a>` : na(ct.status)));
    return `<table class="src-table"><tbody>${out.join("")}</tbody></table>`;
  }

  function quotaNotice(online) {
    const me = B.me;
    if (B.mode === "local") return notice("", th("quota.demo"));
    if (!online) return "";
    if (online.banned) return notice("danger", th("banner.banned"));
    if (online.limited) {
      return me.is_premium ? notice("warning", th("quota.limited_premium", { limit: me.daily_limit }))
        : notice("warning", th("quota.limited", { limit: me.daily_limit, premium: me.premium_limit }) + `<br><a class="btn btn-gold btn-sm" href="#pricing">Premium</a>`);
    }
    if (online.serverDown) return notice("warning", th("quota.server_down"));
    if (online.source === "server") return notice("", th("quota.line", { used: me.web_checks_today, limit: me.daily_limit }) + " · " + th("quota.left", { n: Math.max(0, me.daily_limit - me.web_checks_today) }));
    if (!B.user) return notice("", th("quota.guest", { free: me.free_limit }) + `<br><a class="btn btn-primary btn-sm" href="#account?next=home">${th("top.login")}</a>`);
    return "";
  }

  const advice = (verdict) => `<div class="box advice"><h4>${th("result.advice")}</h4><ul>${I.list("adv." + verdict).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
  const resultActions = () => `<div class="row"><button class="btn btn-secondary btn-sm" type="button" data-action="ask-ai">${icon("sparkles")}${th("result.ask_ai")}</button>` +
    `<button class="btn btn-ghost btn-sm" type="button" data-action="copy-report">${icon("copy")}${th("result.copy")}</button></div>` +
    `<p class="muted small">${th("result.disclaimer")}</p>`;

  // Кольцо риска 0–100: длина дуги задаётся атрибутом SVG (встроенные style="" запрещены CSP)
  const GAUGE_C = 2 * Math.PI * 52;
  function gauge(score) {
    const v = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    return `<div class="score" role="img" aria-label="${esc(t("score"))}: ${v}/100">` +
      `<svg class="gauge" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="g-track" cx="60" cy="60" r="52"/>` +
      (v > 0 ? `<circle class="g-val" cx="60" cy="60" r="52" stroke-dasharray="${((v / 100) * GAUGE_C).toFixed(1)} ${GAUGE_C.toFixed(1)}"/>` : "") + `</svg>` +
      `<span class="g-num" aria-hidden="true"><b>${v}</b><small>/100</small></span><span class="g-lab" aria-hidden="true">${th("score")}</span></div>`;
  }

  function verdictHead(prefix, verdict, score, extra, pending) {
    return `<div class="verdict v-${verdict}"><div class="verdict-head"><span class="verdict-icon" aria-hidden="true">${VICON[verdict]}</span>` +
      `<div><div class="verdict-title">${th(prefix + verdict)}</div><div class="verdict-sub">${th(prefix + verdict + ".sub")}</div></div>` +
      `${gauge(score)}</div>${extra || ""}` +
      (pending ? spinner(th("result.pending")) : "") + `</div>`;
  }

  function domainLine(fin) {
    let s = `${th("result.domain")}: <b>${esc(fin.hostUnicode || fin.host)}</b>`;
    if (fin.hostUnicode && fin.hostUnicode !== fin.host) s += ` <span class="muted">(${esc(fin.host)})</span>`;
    if (fin.finalAnalysis) s += ` → ${th("result.final")}: <b>${esc(fin.finalAnalysis.hostUnicode)}</b>`;
    return `<div class="verdict-domain">${s}</div>`;
  }

  function renderLink(box, s) {
    const f = s.fin;
    const note = s.online ? `<span class="muted">${th(s.online.source === "server" ? "result.online_note_server" : "result.online_note_browser")}</span>` : "";
    html(box,
      verdictHead("v.", f.verdict, f.score, f.host ? domainLine(f) : "", s.pending) +
      `<div class="grid-2"><div class="box"><h4>${th("result.reasons")}</h4>${reasonsList(f.reasons)}</div>` +
      (f.host ? `<div class="box"><h4>${th("result.online")} ${note}</h4>${s.online ? sourcesTable(s.online.checks, s.local, s.online) : spinner(th("result.pending"))}</div>` : "") +
      `</div>` + (s.pending ? "" : quotaNotice(s.online)) + advice(f.verdict) + resultActions());
  }

  // Для показа расширяем найденный фрагмент до целых слов: «заблокир» → «заблокирована»
  function wholeWords(text, flags) {
    const isW = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
    return flags.map((f) => Object.assign({}, f, { matches: f.matches.map((x) => {
      let a = x.index, b = x.index + x.length;
      while (a > 0 && isW(text[a - 1]) && isW(text[a])) a--;
      while (b < text.length && isW(text[b]) && isW(text[b - 1])) b++;
      return { index: a, length: b - a, text: text.slice(a, b) };
    }) }));
  }

  function renderMessage(box, s) {
    const m = s.msg;
    const shownFlags = wholeWords(m.text, m.flags);
    const parts = A.highlight(m.text, m.links, shownFlags).map((p) => {
      if (p.kind === "link") { const v = s.finals[p.ref] ? s.finals[p.ref].verdict : "warning"; return `<span class="lnk l-${v}">${esc(p.text)}</span>`; }
      if (p.kind === "flag") return `<mark title="${esc(t("f." + p.ref))}">${esc(p.text)}</mark>`;
      return esc(p.text);
    }).join("");
    const flags = m.flags.length ? `<ul class="reasons">${shownFlags.map((f) => {
      const quotes = f.matches.slice(0, 3).map((x) => "«" + esc(short(x.text.trim(), 40)) + "»").join(", ");
      return `<li><span aria-hidden="true"><i class="dot dot-warn"></i></span><span>${th("f." + f.code)}<br><span class="muted small">${quotes}</span></span><span class="w">+${f.w}</span></li>`;
    }).join("")}</ul>` : `<p class="muted small">${th("msg.no_flags")}</p>`;
    const links = m.links.length ? m.links.map((l, i) => {
      const f = s.finals[i], pending = s.pending.has(i), online = s.onlines[i];
      return `<div class="link-card"><div class="link-card-head"><span class="badge b-${pending ? "pending" : f.verdict}">${th(pending ? "b.pending" : "b." + f.verdict)}</span>` +
        `<b>${esc(f.hostUnicode || f.host || l.raw)}</b><span class="muted small">${f.score}/100</span></div>` +
        `<div class="muted small mono">${esc(short(l.raw, 90))}</div>` +
        `<details><summary>${th("msg.details")}</summary>${reasonsList(f.reasons)}${online ? sourcesTable(online.checks, l.analysis, online) : ""}</details></div>`;
    }).join("") + (m.links.length > ONLINE_MAX ? `<p class="muted small">${th("msg.more_links", { n: ONLINE_MAX })}</p>` : "")
      : `<p class="muted small">${th("msg.no_links")}</p>`;
    const first = s.onlines.find(Boolean);
    html(box,
      verdictHead("m.", s.verdict, s.score, "", s.pending.size > 0) +
      `<div class="box"><h4>${th("msg.text")}</h4><div class="msg-text">${parts}</div></div>` +
      `<div class="grid-2"><div class="box"><h4>${th("msg.flags")}</h4>${flags}</div>` +
      `<div class="box"><h4>${th("msg.links", { n: m.links.length })}</h4>${links}</div></div>` +
      (s.pending.size || !first ? "" : quotaNotice(first)) + advice(s.verdict) + resultActions());
  }

  function renderState(box) {
    const s = box.fsState;
    if (!s) return;
    if (s.type === "link") renderLink(box, s);
    else if (s.type === "msg") renderMessage(box, s);
  }

  /* ---------- Проверка ---------- */
  let seq = 0;
  // headless: true — проверить без вывода на страницу (для помощника)
  async function runCheck(text, opts) {
    opts = opts || {};
    const box = opts.headless ? null : opts.container || $("#result");
    let input = String(text || "").trim();
    if (!input) { if (box) { box.fsState = null; html(box, notice("", th("check.empty"))); } return null; }
    if (input.length > 5000) { if (box) toast(t("check.too_long"), "warning"); input = input.slice(0, 5000); }
    const my = ++seq;
    if (box) box.dataset.seq = String(my);
    const stale = () => !!box && box.dataset.seq !== String(my);
    if (A.isSingleLink(input)) return checkLink(input, box, opts.kind || "link", stale);
    return checkMessage(input, box, opts.kind === "qr" || opts.kind === "chat" ? opts.kind : "sms", stale);
  }

  async function checkLink(input, box, kind, stale) {
    const local = A.analyzeURL(input);
    if (!local.ok) {
      if (box) {
        box.fsState = null;
        html(box, notice("warning", local.error === "not_web" ? th("check.not_web", { scheme: local.scheme }) : th("check.invalid")));
      }
      return { type: "invalid", error: local.error, scheme: local.scheme || "" };
    }
    const s = { type: "link", input, local, fin: local, online: null, pending: !!local.host };
    if (box) { box.fsState = s; renderLink(box, s); }
    if (local.host) {
      const online = await B.checkOnline(local.url);
      if (stale()) return null;
      s.online = online;
      s.fin = A.finalize(local, online.checks);
      s.pending = false;
      if (box) renderLink(box, s);
    }
    const f = s.fin;
    B.saveCheck({
      kind, url: local.url, final_url: f.finalUrl, domain: f.finalAnalysis ? f.finalAnalysis.domain : local.domain || local.scheme,
      score: f.score, verdict: f.verdict, reasons: f.reasons.map((r) => r.code), details: { source: s.online ? s.online.source : "local" },
    }).then(refreshGlobal).catch((e) => console.warn(e));
    return s;
  }

  async function checkMessage(input, box, kind, stale) {
    const msg = A.analyzeMessage(input);
    const s = { type: "msg", input, msg, finals: msg.links.map((l) => l.analysis), onlines: [], pending: new Set(), score: msg.score, verdict: msg.verdict };
    const targets = msg.links.slice(0, ONLINE_MAX).map((l, i) => ({ l, i })).filter((x) => x.l.analysis.host);
    targets.forEach((x) => s.pending.add(x.i));
    if (box) { box.fsState = s; renderMessage(box, s); }
    await Promise.all(targets.map(async ({ l, i }) => {
      const online = await B.checkOnline(l.analysis.url);
      if (stale()) return;
      s.onlines[i] = online;
      s.finals[i] = A.finalize(l.analysis, online.checks);
      s.pending.delete(i);
      s.score = A.combineMessage(msg.textScore, s.finals.map((f) => f.score));
      s.verdict = A.verdictOf(s.score);
      if (box) renderMessage(box, s);
    }));
    if (stale()) return null;
    const worst = s.finals.slice().sort((a, b) => b.score - a.score)[0];
    B.saveCheck({
      kind, url: worst ? worst.url : null, final_url: worst ? worst.finalUrl : null, domain: worst ? (worst.finalAnalysis ? worst.finalAnalysis.domain : worst.domain) : null,
      score: s.score, verdict: s.verdict,
      reasons: msg.flags.map((f) => "msg_" + f.code).concat(worst ? worst.reasons.map((r) => r.code) : []),
      details: { links: msg.links.length, flags: msg.flags.map((f) => f.code), text_score: msg.textScore }, // текст SMS не сохраняем
    }).then(refreshGlobal).catch((e) => console.warn(e));
    return s;
  }

  // Короткое текстовое описание результата — для отчёта и для AI-помощника
  function summary(s) {
    if (!s || (s.type !== "link" && s.type !== "msg")) return "";
    const lines = [];
    if (s.type === "link") {
      const f = s.fin;
      lines.push("Qalqan: " + t("v." + f.verdict) + " (" + f.score + "/100)", f.url || s.input);
      if (f.finalUrl && f.finalAnalysis) lines.push(t("result.final") + ": " + f.finalUrl);
      sortReasons(f.reasons).forEach((r) => lines.push("- " + reasonPlain(r)));
    } else {
      lines.push("Qalqan: " + t("m." + s.verdict) + " (" + s.score + "/100)");
      s.msg.flags.forEach((f) => lines.push("- " + t("f." + f.code)));
      s.msg.links.forEach((l, i) => {
        const f = s.finals[i];
        lines.push("* " + l.raw + " — " + t("b." + f.verdict) + " (" + f.score + "/100)");
        sortReasons(f.reasons).slice(0, 4).forEach((r) => lines.push("  - " + reasonPlain(r)));
      });
    }
    return lines.join("\n");
  }

  /* ---------- История ---------- */
  async function renderHistory() {
    const body = $("#historyBody");
    if (!body.innerHTML) html(body, spinner(th("common.loading")));
    const [stats, list, pub] = await Promise.all([B.myStats(), B.listChecks(100), B.publicStats().catch(() => null)]);
    if (current !== "history") return;
    const me = B.me;
    const days = stats.days || [];
    const max = Math.max(1, ...days.map((d) => d.n || 0));
    const bars = days.map((d) => {
      const date = new Date(String(d.day) + "T12:00:00");
      const label = isNaN(+date) ? "" : date.toLocaleDateString(I.lang === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "numeric" });
      return `<div class="bar"><b>${d.n || 0}</b><i data-h="${Math.round(((d.n || 0) / max) * 75)}"></i><span>${esc(label)}</span></div>`;
    }).join("");
    let quota;
    if (B.mode === "local") quota = `<p class="muted">${th("quota.demo")}</p>`;
    else if (!B.user) quota = `<p class="muted">${th("quota.guest", { free: me.free_limit })}</p><a class="btn btn-primary btn-sm" href="#account?next=history">${th("top.login")}</a>`;
    else {
      const pct = Math.round((me.web_checks_today / Math.max(1, me.daily_limit)) * 100);
      quota = `<div class="progress${pct >= 100 ? " full" : ""}"><i data-w="${pct}"></i></div>` +
        `<p>${th("quota.line", { used: me.web_checks_today, limit: me.daily_limit })} · ${th("quota.left", { n: Math.max(0, me.daily_limit - me.web_checks_today) })}</p>` +
        `<p class="muted small">${th("quota.reset")}</p>` + (me.is_premium ? "" : `<a class="btn btn-gold btn-sm" href="#pricing">Premium — ${esc(me.premium_limit)}</a>`);
    }
    const kinds = `<p class="muted small">${th("kind.link")}: ${stats.links || 0} · ${th("kind.sms")}: ${stats.sms || 0} · ${th("kind.qr")}: ${stats.qr || 0}</p>`;
    const items = list.items || [];
    const rows = items.map((x) => {
      const target = x.url || x.domain || "—";
      const again = x.url ? `<button class="btn btn-ghost btn-sm" type="button" data-action="recheck" data-arg="${esc(x.url)}" title="${esc(t("hist.recheck"))}" aria-label="${esc(t("hist.recheck"))}">${icon("refresh")}</button>` : "";
      return `<tr><td>${esc(I.fmtDateTime(x.created_at))}</td><td>${th("kind." + (x.kind || "link"))}</td><td class="wrap mono small">${esc(short(target, 90))}</td>` +
        `<td><span class="badge b-${esc(x.verdict)}">${th("b." + x.verdict)}</span></td><td>${Number(x.score) || 0}</td><td>${again}</td></tr>`;
    }).join("");
    html(body,
      `<div class="stats-grid"><div class="stat">${th("stat.total")}<strong>${I.fmtNum(stats.total)}</strong></div>` +
      `<div class="stat s-safe">${th("stat.safe")}<strong>${I.fmtNum(stats.safe)}</strong></div>` +
      `<div class="stat s-warning">${th("stat.warning")}<strong>${I.fmtNum(stats.warning)}</strong></div>` +
      `<div class="stat s-danger">${th("stat.danger")}<strong>${I.fmtNum(stats.danger)}</strong></div></div>` +
      `<div class="grid-2"><div class="card"><h3>${th("hist.week")}</h3><div class="bars">${bars}</div>${kinds}</div>` +
      `<div class="card"><h3>${th("quota.title")}</h3>${quota}</div></div>` +
      (pub ? `<p class="global">${icon("shield-check")}${th("hist.global", { n: I.fmtNum(pub.checks_total), d: I.fmtNum(pub.danger_total), u: I.fmtNum(pub.users) })}</p>` : "") +
      `<div class="card"><div class="row between"><h3>${th("hist.recent")}</h3><div class="row">` +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="export-csv"${items.length ? "" : " disabled"}>${icon("download")}${th("hist.export")}</button>` +
      `<button class="btn btn-danger btn-sm" type="button" data-action="clear-history"${items.length ? "" : " disabled"}>${th("hist.clear")}</button></div></div>` +
      (items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>${th("col.date")}</th><th>${th("col.type")}</th><th>${th("col.target")}</th>` +
        `<th>${th("col.verdict")}</th><th>${th("col.score")}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="muted">${th("hist.empty")}</p>`) +
      `<p class="muted small">${th(list.source === "cloud" ? "hist.cloud_note" : "hist.local_note")}</p></div>`);
    body.fsItems = items;
  }

  function exportCsv() {
    const items = $("#historyBody").fsItems || [];
    // Защита от CSV-инъекций: ячейки, начинающиеся с = + - @, Excel считает формулами
    const cell = (v) => { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ["date", "type", "url", "final_url", "domain", "verdict", "score"];
    const lines = [head.join(",")].concat(items.map((x) => [x.created_at, x.kind, x.url, x.final_url, x.domain, x.verdict, x.score].map(cell).join(",")));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "qalqan-history.csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- Тарифы ---------- */
  let pricingPeriod = "m1";
  async function renderPricing() {
    const body = $("#pricingBody");
    if (!planList) { if (!body.innerHTML) html(body, spinner(th("common.loading"))); await loadPlans(); }
    if (current !== "pricing") return;
    const me = B.me, user = B.user;
    if (!planOf(pricingPeriod)) pricingPeriod = (planOf("m1") || planList[0]).code;
    const sel = planOf(pricingPeriod);
    const li = (key, p, no) => `<li${no ? ' class="no"' : ""}>${th(key, p)}</li>`;
    let basicBtn = "";
    if (B.mode === "cloud" && !user) basicBtn = `<a class="btn btn-secondary btn-block" href="#account?next=pricing">${th("btn.register")}</a>`;
    else if (!me.is_premium) basicBtn = `<button class="btn btn-ghost btn-block" type="button" disabled>${th("btn.current")}</button>`;
    const save = yearSave();
    const seg = PLAN_ORDER.filter(planOf).map((c) =>
      `<button type="button" data-action="period" data-arg="${c}" class="${c === pricingPeriod ? "on" : ""}" aria-pressed="${c === pricingPeriod}">` +
      `${th("plan.p_" + c)}${c === "y1" && save ? ` <em>−${save}%</em>` : ""}</button>`).join("");
    let proBtn;
    if (me.demo) proBtn = `<button class="btn btn-ghost btn-block" type="button" disabled>${th("btn.current")}</button>`;
    else if (!user) proBtn = `<a class="btn btn-gold btn-block" href="#account?next=pricing">${icon("star")}${th("btn.buy3")}</a>`;
    else if (me.banned) proBtn = notice("danger", th("co.banned"));
    else proBtn = (me.is_premium ? notice("safe", th("plan.active_until", { date: I.fmtDate(me.premium_until) })) : "") +
      `<a class="btn btn-primary btn-block" href="#checkout?plan=${esc(sel.code)}">` +
      (me.is_premium ? `${th("btn.extend")} — ${esc(money(sel.amount))}` : th("btn.buy1", { price: money(sel.amount) })) + `</a>`;
    const yes = "__yes__", no = "—";
    const cv = (v) => (v === yes ? icon("check", "yes") : v === "__yes_ai__" ? icon("check", "yes") + " AI" : esc(v));
    const cmp = [
      ["cmp.rules", yes, yes, yes], ["cmp.basic_online", yes, yes, yes],
      ["cmp.full_online", no, String(me.free_limit), String(me.premium_limit)], ["cmp.content", no, no, yes],
      ["cmp.qr", no, no, yes], ["cmp.ai", t("cmp.basic_ai"), "__yes_ai__", "__yes_ai__"],
      ["cmp.history", no, yes, yes], ["cmp.email", no, yes, yes],
    ].map((r) => `<tr><td>${th(r[0])}</td><td>${cv(r[1])}</td><td>${cv(r[2])}</td><td><b>${cv(r[3])}</b></td></tr>`).join("");
    html(body,
      `<div class="plans plans-2">` +
      `<div class="card plan"><h2>${th("plan.basic")}</h2><div class="price">${esc(money(0))}</div><p class="muted">${th("plan.free")}</p><ul>` +
        li("pb.1") + li("pb.2") + li("pb.3", { free: me.free_limit }) + li("pb.ai") + li("pb.4") + li("pb.5") + li("pb.no1", 0, 1) + li("pb.no3", 0, 1) +
        `</ul><div class="actions">${basicBtn}</div></div>` +
      `<div class="card plan plan-pro"><span class="ribbon">${th("plan.ribbon")}</span><h2>${th("plan.premium")}</h2>` +
        `<div class="seg period" role="group" aria-label="${esc(t("co.plan"))}">${seg}</div>` +
        `<div class="price">${esc(money(sel.amount))} <small>${th("plan.per_" + sel.code)}</small></div>` +
        `<p class="muted">${esc(daysText(sel.days))} · ${th("plan.per_day", { price: perDay(sel) })}</p><ul>` +
        li("pp.1") + li("pp.2", { premium: me.premium_limit }) + li("pp.3") + li("pp.4") + li("pp.6") +
        `</ul><div class="actions">${proBtn}</div></div></div>` +
      `<div class="card"><h3>${th("cmp.title")}</h3><div class="table-wrap"><table class="table compare"><thead><tr><th>${th("cmp.feature")}</th>` +
        `<th>${th("cmp.guest")}</th><th>Basic</th><th>Premium</th></tr></thead><tbody>${cmp}</tbody></table></div></div>`);
  }

  /* ---------- Оплата: заказ с кодом → перевод на карту → чек → проверка администратором ---------- */
  let coPlan = "m1", coOrder = null, coChoosing = false, coMethod = "qr";
  const isOpen = (x) => x.status === "awaiting" && (!x.expires_at || new Date(x.expires_at).getTime() > Date.now());

  async function renderCheckout(params) {
    const body = $("#checkoutBody");
    const want = params && params.get("plan");
    if (want) { coPlan = want; if (coOrder && coOrder.plan !== want) { coOrder = null; coChoosing = true; } }
    if (B.mode === "local") { html(body, notice("", th("co.demo"))); return; }
    if (!B.user) { html(body, `<div class="card">${notice("", th("co.login"))}<p><a class="btn btn-primary" href="#account?next=checkout">${th("top.login")}</a></p></div>`); return; }
    const me = B.me;
    if (me.banned) { html(body, `<div class="card">${notice("danger", th("co.banned"))}</div>`); return; }
    if (!me.email_verified) {
      html(body, `<div class="card">${notice("warning", th("co.verify_first"))}<p><button class="btn btn-secondary" type="button" data-action="resend-confirm">${icon("mail")}${th("co.resend")}</button></p></div>`);
      return;
    }
    if (!body.innerHTML) html(body, spinner(th("common.loading")));
    const [, pays] = await Promise.all([loadPlans(), B.myPayments()]);
    if (current !== "checkout") return;
    if (!planOf(coPlan)) coPlan = (planOf("m1") || planList[0]).code;
    const pending = pays.find((x) => x.status === "pending");
    const open = pays.find(isOpen);
    if (coOrder && !(open && String(open.id) === String(coOrder.id))) coOrder = null; // заказ закрыт или истёк
    if (!coOrder && open && !coChoosing && (!want || open.plan === want)) coOrder = open;
    const premiumNote = me.is_premium ? notice("safe", th("co.premium_active", { date: I.fmtDate(me.premium_until) })) : "";

    if (!coOrder && pending && !coChoosing) {
      html(body, `<div class="card co-status"><span class="co-status-icon">${icon("clock")}</span><div>` +
        `<h3>${th("co.pending_title")}</h3><p>${th("co.pending_exists", { code: pending.code || "#" + pending.id, date: I.fmtDateTime(pending.submitted_at || pending.created_at) })}</p>` +
        `<p class="muted small">${esc(planName(pending.plan))} · ${esc(money(pending.amount))}</p>` +
        `<div class="row"><a class="btn btn-secondary btn-sm" href="#account">${th("nav.account")}</a></div></div></div>`);
      return;
    }

    if (!coOrder) {
      const save = yearSave();
      const sel = planOf(coPlan);
      const picks = PLAN_ORDER.map(planOf).filter(Boolean).map((x) =>
        `<button type="button" class="pick${x.code === coPlan ? " on" : ""}" data-action="co-plan" data-arg="${esc(x.code)}" role="radio" aria-checked="${x.code === coPlan}">` +
        `<span class="pick-name">${th("plan.p_" + x.code)}${x.code === "y1" && save ? ` <em>−${save}%</em>` : ""}</span>` +
        `<span class="pick-price">${esc(money(x.amount))}</span>` +
        `<span class="pick-sub">${esc(daysText(x.days))} · ${th("plan.per_day", { price: perDay(x) })}</span></button>`).join("");
      html(body, premiumNote +
        `<div class="card co"><h3>${th("co.choose")}</h3><div class="plan-pick" role="radiogroup" aria-label="${esc(t("co.plan"))}">${picks}</div>` +
        `<div class="co-total"><span>${th("co.total")}</span><b>${esc(money(sel.amount))}</b></div>` +
        `<button class="btn btn-primary" type="button" data-action="co-create">${th("co.continue")}${icon("arrow-right")}</button>` +
        `<p class="muted small">${th("co.note")}</p></div>`);
      return;
    }

    const o = coOrder;
    const amount = money(o.amount);
    const card = CFG.CARD
      ? `<div class="card-number"><span class="mono">${esc(CFG.CARD)}</span><button class="btn btn-ghost btn-sm" type="button" data-action="copy-card">${icon("copy")}${th("co.copy")}</button></div>` +
        (CFG.CARD_OWNER ? `<p class="muted small">${th("co.card_owner", { name: CFG.CARD_OWNER })}</p>` : "")
      : notice("warning", th("co.no_card"));
    const payLink = /^https:\/\//i.test(CFG.PAY_LINK || "") && !/^https:\/\/(www\.)?kaspi\.kz\/?$/i.test(CFG.PAY_LINK)
      ? `<p><a class="btn btn-secondary btn-sm" href="${esc(CFG.PAY_LINK)}" target="_blank" rel="noopener noreferrer">${icon("external-link")}${th("co.paylink")}</a></p>` : "";
    // Два способа: Kaspi QR ИП или перевод по реквизитам (карта + код заказа в комментарии)
    const hasQr = /^https:\/\/qr\.kaspi\.kz\//i.test(CFG.KASPI_QR_URL || "");
    const hasCard = !!CFG.CARD;
    if (!hasQr) coMethod = "card"; else if (!hasCard) coMethod = "qr";
    const kaspi = hasQr && coMethod === "qr";
    const methods = hasQr && hasCard
      ? `<div class="seg co-methods" role="group">` + ["qr", "card"].map((m) =>
        `<button type="button" data-action="co-method" data-arg="${m}" class="${m === coMethod ? "on" : ""}" aria-pressed="${m === coMethod}">${th("co.method_" + m)}</button>`).join("") + `</div>`
      : "";
    const steps = kaspi
      ? `<div class="pay-step kaspi-step"><img class="kaspi-qr" src="kaspi-qr.svg" width="168" height="168" alt="Kaspi QR">` +
        `<div><b>${th("co.kaspi_scan")}</b><p class="muted small">${th("co.kaspi_hint")}</p>` +
        (CFG.PAY_RECIPIENT ? `<p class="muted small">${th("co.card_owner", { name: CFG.PAY_RECIPIENT })}</p>` : "") + `</div></div>` +
        `<div class="pay-step"><b>${th("co.kaspi_amount", { amount })}</b>` +
        `<div class="pay-amount"><span>${esc(amount)}</span><button class="btn btn-ghost btn-sm" type="button" data-action="co-copy" data-arg="amount">${icon("copy")}${th("co.copy")}</button></div>` +
        `<p class="muted small">${th("co.kaspi_check")}</p></div>`
      : `<div class="pay-step"><b>${th("co.step1", { amount })}</b>` +
        `<div class="pay-amount"><span>${esc(amount)}</span><button class="btn btn-ghost btn-sm" type="button" data-action="co-copy" data-arg="amount">${icon("copy")}${th("co.copy")}</button></div>${card}${payLink}</div>` +
        `<div class="pay-step"><b>${th("co.step_code")}</b><div class="order-code sm mono">${esc(o.code)}</div><p class="muted small">${th("co.code_hint")}</p></div>`;
    html(body, premiumNote +
      `<div class="card co-order">` +
      `<div class="order-head"><div><span class="order-label">${th("co.order")}</span><div class="order-code mono">${esc(o.code)}</div>` +
      `<p class="muted small">${esc(planName(o.plan))} · ${esc(daysText(o.days || (planOf(o.plan) || { days: 30 }).days))} · ${th("co.expires", { date: I.fmtDateTime(o.expires_at) })}</p></div>` +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="co-copy" data-arg="code">${icon("copy")}${th("co.copy")}</button></div>` +
      `<h3>${th("co.how_choose")}</h3>${methods}<div class="pay-steps">${steps}</div>` +
      `<h3>${th("co.receipt_title")}</h3><form data-form="pay" novalidate>` +
      `<label class="field" for="receiptNo">${th("co.step2")}<input id="receiptNo" maxlength="64" autocomplete="off" inputmode="text" placeholder="${esc(t("co.receipt_ph"))}"></label>` +
      `<label class="field" for="receiptFile">${th("co.step3")}<input id="receiptFile" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"></label>` +
      `<button class="btn btn-primary" type="submit">${th("co.submit")} — ${esc(amount)}</button>` +
      `<p class="muted small">${th("co.note")}</p><div id="payMsg" aria-live="polite"></div></form>` +
      `<div class="row co-links"><button class="btn btn-ghost btn-sm" type="button" data-action="co-change">${th("co.change_plan")}</button>` +
      `<button class="btn btn-ghost btn-sm" type="button" data-action="co-cancel">${th("co.cancel")}</button></div></div>`);
  }

  async function submitPay(form) {
    if (!coOrder) { renderCheckout(); return; }
    const msg = $("#payMsg"), btn = $("button[type=submit]", form);
    const receipt = $("#receiptNo").value.trim();
    const file = $("#receiptFile").files[0];
    if (receipt.length < 4 || receipt.length > 64) { html(msg, notice("warning", th("co.err_receipt"))); return; }
    if (!file) { html(msg, notice("warning", th("co.err_file_missing"))); return; }
    if (!B.receiptOk(file)) { html(msg, notice("warning", th("co.err_file"))); return; }
    btn.disabled = true;
    html(msg, spinner(th("common.loading")));
    try {
      const r = await B.submitReceipt({ order: coOrder.id, receipt, file });
      coOrder = null;
      coChoosing = false;
      toast(t("co.sent", { code: r.code }), "safe");
      renderCheckout();
    } catch (e) {
      html(msg, notice("danger", esc(errText(e))));
      if (e && (e.key === "co.err_expired" || e.key === "co.err_closed")) { coOrder = null; setTimeout(renderCheckout, 1800); }
    } finally { btn.disabled = false; }
  }

  /* ---------- Аккаунт ---------- */
  let authMode = "up";
  function passScore(p, email) {
    let s = 0;
    const classes = [/[a-zа-яё]/, /[A-ZА-ЯЁ]/, /\d/, /[^\p{L}\d]/u].filter((r) => r.test(p)).length;
    if (p.length >= 8) s++;
    if (p.length >= 12) s++;
    if (classes >= 2) s++;
    if (classes >= 3) s++;
    const low = p.toLowerCase(), name = String(email || "").split("@")[0].toLowerCase();
    if (/(password|parol|пароль|qwerty|йцукен|123456|111111|abc123|fraudshield|qalqan|kaspi)/.test(low) || (name.length >= 4 && low.includes(name)) || /^(.)\1+$/.test(p)) s = Math.min(s, 1);
    return s; // 0–1 слабый, 2–3 средний, 4 надёжный
  }
  function passMeter() {
    const p = $("#authPass").value, s = passScore(p, $("#authEmail").value);
    const i = $("#passMeter");
    i.className = p ? (s <= 1 ? "pm-weak" : s <= 3 ? "pm-medium" : "pm-strong") : "";
    i.dataset.w = p ? String([15, 30, 60, 80, 100][s]) : "0";
    i.parentElement.setAttribute("aria-label", p ? t(s <= 1 ? "pass.weak" : s <= 3 ? "pass.medium" : "pass.strong") : "");
    sizes(i.parentElement);
  }
  function normPhone(v) {
    let d = String(v || "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1);
    if (d.length === 10) d = "7" + d;
    return /^7\d{10}$/.test(d) ? "+" + d : null;
  }
  const authMsg = (kind, text) => html($("#authMsg"), text ? notice(kind, esc(text)) : "");

  function setAuthMode(m) {
    authMode = m;
    const f = $("#authForm");
    f.classList.toggle("signup", m === "up");
    $$("[data-action=auth-tab]").forEach((b) => { const on = b.dataset.arg === m; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    $("#authSubmit").textContent = t(m === "up" ? "btn.signup" : "btn.signin");
    $("#authPass").autocomplete = m === "up" ? "new-password" : "current-password";
    authMsg();
  }

  async function checkNewPassword(p, p2, email) {
    if (p.length < 8) return "err.pass_short";
    if (p2 !== undefined && p !== p2) return "err.pass_match";
    if (passScore(p, email) <= 1) return "err.pass_weak";
    return null;
  }

  async function submitAuth(form) {
    const btn = $("#authSubmit");
    const email = $("#authEmail").value.trim().toLowerCase(), pass = $("#authPass").value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return authMsg("warning", t("err.email"));
    btn.disabled = true;
    try {
      if (authMode === "up") {
        const name = $("#authName").value.trim();
        const phone = normPhone($("#authPhone").value);
        if (!name || name.length > 60) return authMsg("warning", t("err.name"));
        if (!phone) return authMsg("warning", t("err.phone"));
        const bad = await checkNewPassword(pass, $("#authPass2").value, email);
        if (bad) return authMsg("warning", t(bad));
        authMsg("", t("acc.checking_pass"));
        const pwned = await B.pwnedCount(pass);
        if (pwned) return authMsg("danger", t("err.pwned", { n: I.fmtNum(pwned) }));
        const r = await B.signUp({ email, password: pass, name, phone });
        form.reset();
        passMeter();
        if (r.needsConfirm) html($("#authMsg"), notice("safe", th("acc.check_email", { email }) +
          `<br><button class="btn btn-secondary btn-sm" type="button" data-action="resend-confirm" data-arg="${esc(email)}">${icon("mail")}${th("co.resend")}</button>`));
        else authMsg();
      } else {
        if (!pass) return authMsg("warning", t("err.pass_short"));
        await B.signIn(email, pass);
        form.reset();
        authMsg();
      }
    } catch (e) {
      if (e && e.key === "err.not_confirmed") html($("#authMsg"), notice("warning", esc(errText(e)) +
        `<br><button class="btn btn-secondary btn-sm" type="button" data-action="resend-confirm" data-arg="${esc(email)}">${icon("mail")}${th("co.resend")}</button>`));
      else authMsg("danger", errText(e));
    } finally { btn.disabled = false; }
  }

  async function submitReset(form) {
    const email = $("#resetEmail").value.trim().toLowerCase();
    const msg = $("#resetMsg");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { html(msg, notice("warning", th("err.email"))); return; }
    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try { await B.resetPassword(email); html(msg, notice("safe", th("acc.reset_sent", { email }))); }
    catch (e) { html(msg, notice("danger", esc(errText(e)))); }
    finally { btn.disabled = false; }
  }

  async function submitNewPass(form) {
    const input = $("input[type=password]", form), msg = $(".form-msg", form), btn = $("button[type=submit]", form);
    const p = input.value;
    const bad = await checkNewPassword(p, undefined, B.user && B.user.email);
    if (bad) { html(msg, notice("warning", th(bad))); return; }
    btn.disabled = true;
    try {
      html(msg, spinner(th("acc.checking_pass")));
      const pwned = await B.pwnedCount(p);
      if (pwned) { html(msg, notice("danger", th("err.pwned", { n: I.fmtNum(pwned) }))); return; }
      await B.updatePassword(p);
      form.reset();
      html(msg, notice("safe", th("acc.pass_changed")));
      if (recovery) { recovery = false; setTimeout(rerender, 1500); }
    } catch (e) { html(msg, notice("danger", esc(errText(e)))); }
    finally { btn.disabled = false; }
  }

  const newPassForm = (titleKey) => `<form data-form="newpass" class="newpass" novalidate><h3>${th(titleKey)}</h3>` +
    `<div class="pass"><input type="password" autocomplete="new-password" maxlength="72" placeholder="${esc(t("ph.newpass"))}" aria-label="${esc(t("ph.newpass"))}" id="newPass">` +
    `<button type="button" data-action="eye" data-arg="newPass" aria-label="${esc(t("btn.show_pass"))}">${icon("eye")}</button></div>` +
    `<button class="btn btn-primary" type="submit">${th("btn.save_pass")}</button><div class="form-msg" aria-live="polite"></div></form>`;

  function renderAccount(params) {
    const next = params && params.get("next");
    if (next && PAGES.includes(next) && next !== "account") afterLogin = next;
    const authBox = $("#authBox"), accBox = $("#accountBox");
    if (B.mode === "local") {
      authBox.hidden = true; accBox.hidden = false;
      html(accBox, `<div class="card">${notice("", th("acc.server_off"))}</div>`);
      return;
    }
    if (!B.user) {
      authBox.hidden = false; accBox.hidden = true;
      // со страницы входа: #account?mode=up — регистрация, #account?forgot=1 — сброс пароля
      const mode = params && params.get("mode");
      if (mode === "up" || mode === "in") setAuthMode(mode);
      const forgot = !!(params && params.get("forgot") === "1");
      $("#authForm").hidden = forgot;
      $("#resetForm").hidden = !forgot;
      return;
    }
    authBox.hidden = true; accBox.hidden = false;
    const me = B.me, u = B.user;
    if (recovery) { html(accBox, `<div class="card">${newPassForm("acc.new_pass_title")}</div>`); return; }
    const daysLeft = me.premium_until ? Math.max(0, Math.ceil((new Date(me.premium_until) - Date.now()) / 86400000)) : 0;
    const planHtml = me.is_premium
      ? `<p class="price-line">${icon("star")}<b>${th("acc.plan_premium", { date: I.fmtDate(me.premium_until) })}</b> <span class="badge b-gold">${th("acc.days_left", { n: daysText(daysLeft) })}</span></p>` +
        `<a class="btn btn-secondary btn-sm" href="#pricing">${th("btn.extend")}</a>`
      : `<p><b>${th("acc.plan_basic")}</b></p>` +
        (me.banned ? "" : `<div class="row"><a class="btn btn-primary btn-sm" href="#pricing">${icon("star")}${th("acc.upgrade")}</a></div>`);
    const flags = (me.banned ? notice("danger", th("acc.banned") + (me.ban_reason ? "<br>" + th("acc.ban_reason", { reason: me.ban_reason }) : "")) : "") +
      (!me.email_verified && !me.banned ? notice("warning", th("acc.unverified") +
        `<br><button class="btn btn-secondary btn-sm" type="button" data-action="resend-confirm">${icon("mail")}${th("co.resend")}</button>`) : "");
    const pct = Math.round((me.web_checks_today / Math.max(1, me.daily_limit)) * 100);
    const setup = B.setupProblem ? notice("warning", "Supabase: SQL-миграция не выполнена (supabase/migrations). Часть функций недоступна.") : "";
    html(accBox,
      `<h1 tabindex="-1">${th("acc.title")}</h1>${setup}${flags ? `<div class="acc-flags">${flags}</div>` : ""}<div class="grid-2">` +
      `<div class="card"><h3>${th("acc.profile")}</h3><table class="src-table"><tbody>` +
      `<tr><td>${th("acc.name")}</td><td>${esc(u.name || "—")}</td></tr><tr><td>${th("acc.email")}</td><td>${esc(u.email)}</td></tr>` +
      `<tr><td>${th("acc.phone")}</td><td>${esc(u.phone || "—")}</td></tr></tbody></table>` +
      `<div class="row"><button class="btn btn-ghost btn-sm" type="button" data-action="toggle-pass">${th("acc.change_pass")}</button>` +
      `<button class="btn btn-danger btn-sm" type="button" data-action="signout">${th("btn.signout")}</button>` +
      (me.is_admin ? `<a class="btn btn-secondary btn-sm" href="#admin">${icon("tool")}${th("acc.admin_link")}</a>` : "") + `</div>` +
      `<div id="passBox" hidden>${newPassForm("acc.change_pass")}</div></div>` +
      `<div class="card"><h3>${th("acc.plan")}</h3>${planHtml}<h3 class="mt">${th("acc.usage")}</h3>` +
      `<div class="progress${pct >= 100 ? " full" : ""}"><i data-w="${pct}"></i></div>` +
      `<p class="small">${th("quota.line", { used: me.web_checks_today, limit: me.daily_limit })} · ${th("quota.left", { n: Math.max(0, me.daily_limit - me.web_checks_today) })}</p></div></div>` +
      `<div class="card"><h3>${th("acc.orders")}</h3><div id="myPayments">${spinner(th("common.loading"))}</div></div>`);
    B.myPayments().then((list) => {
      const el = $("#myPayments");
      if (!el) return;
      html(el, list.length ? list.map((p) => {
        let st = String(p.status || "pending");
        if (st === "awaiting" && !isOpen(p)) st = "expired";
        const cls = st === "approved" ? "b-safe" : st === "rejected" ? "b-danger" : st === "awaiting" ? "b-warning" : st === "pending" ? "b-gold" : "b-pending";
        return `<div class="pay-row"><div class="row"><span class="who">${p.code ? `<span class="mono">${esc(p.code)}</span> · ` : ""}${esc(planName(p.plan))} · ${esc(money(p.amount))}</span>` +
          `<span class="badge ${cls}">${th("pay." + (I.has("pay." + st) ? st : "pending"))}</span></div>` +
          `<div class="meta">${esc(I.fmtDateTime(p.created_at))}${p.receipt_no ? " · " + th("pay.receipt", { n: p.receipt_no }) : ""}` +
          (st === "approved" && p.granted_until ? " · " + th("pay.until", { date: I.fmtDate(p.granted_until) }) : "") + `</div>` +
          (p.admin_note ? `<div class="meta">${th("pay.note", { note: p.admin_note })}</div>` : "") +
          (st === "awaiting" ? `<div class="row"><a class="btn btn-primary btn-sm" href="#checkout?plan=${esc(p.plan)}">${th("pay.continue")}</a></div>` : "") + `</div>`;
      }).join("") : `<p class="muted">${th("acc.no_payments")}</p>`);
    });
  }

  /* ---------- Действия ---------- */
  const EXAMPLES = {
    ru: {
      sms: "Kaspi Bank: ваша карта заблокирована из-за подозрительной операции. Срочно подтвердите данные по ссылке kaspi-bonus.xyz/verify в течение 2 часов, иначе средства будут списаны.",
      phish: "https://kaspi-kz.secure-login.top/auth?bonus=1", test: "phishing.testcategory.com", safe: "https://kaspi.kz",
    },
    en: {
      sms: "Kaspi Bank: your card has been blocked due to unusual activity. Confirm your details at kaspi-bonus.xyz/verify within 2 hours or your funds will be debited.",
      phish: "https://kaspi-kz.secure-login.top/auth?bonus=1", test: "phishing.testcategory.com", safe: "https://kaspi.kz",
    },
  };
  const resultState = (el) => { const box = el.closest("[data-result]"); return box && box.fsState; };

  Object.assign(actions, {
    check: () => runCheck($("#checkInput").value),
    paste: async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text) { $("#checkInput").value = text.slice(0, 6000); runCheck(text); }
      } catch (e) { toast(t("check.paste_denied"), "warning"); $("#checkInput").focus(); }
    },
    clear: () => { $("#checkInput").value = ""; const r = $("#result"); r.fsState = null; r.dataset.seq = String(++seq); html(r, ""); $("#checkInput").focus(); },
    example: (el) => { const v = (EXAMPLES[I.lang] || EXAMPLES.ru)[el.dataset.arg]; $("#checkInput").value = v; runCheck(v); },
    "copy-report": (el) => copyText(summary(resultState(el)), "result.copied"),
    "ask-ai": (el) => {
      if (window.FSAssistant) window.FSAssistant.discuss(resultState(el));
      go("assistant");
    },
    recheck: (el) => { go("home"); $("#checkInput").value = el.dataset.arg; runCheck(el.dataset.arg); },
    "export-csv": exportCsv,
    "clear-history": async () => {
      if (!confirm(t("hist.clear_confirm"))) return;
      try { await B.clearChecks(); toast(t("hist.cleared"), "safe"); renderHistory(); } catch (e) { toast(errText(e), "danger"); }
    },
    trial: () => go("pricing"),
    period: (el) => { pricingPeriod = el.dataset.arg; renderPricing(); },
    "co-plan": (el) => { coPlan = el.dataset.arg; renderCheckout(); },
    "co-method": (el) => { coMethod = el.dataset.arg === "card" ? "card" : "qr"; renderCheckout(); },
    "co-create": async (el) => {
      el.disabled = true;
      try { coOrder = await B.createOrder(coPlan); coChoosing = false; renderCheckout(); }
      catch (e) { toast(errText(e), "danger"); el.disabled = false; }
    },
    "co-copy": (el) => {
      if (!coOrder) return;
      if (el.dataset.arg === "amount") copyText(String(coOrder.amount), "co.copied_amount");
      else copyText(coOrder.code, "co.copied_code");
    },
    "co-change": () => { coChoosing = true; coOrder = null; renderCheckout(); },
    "co-cancel": async () => {
      if (!coOrder || !confirm(t("co.cancel_confirm", { code: coOrder.code }))) return;
      try { await B.cancelOrder(coOrder.id); coOrder = null; coChoosing = true; toast(t("co.cancelled")); renderCheckout(); }
      catch (e) { toast(errText(e), "danger"); }
    },
    "copy-card": () => copyText(String(CFG.CARD || "").replace(/\s/g, ""), "co.copied"),
    "resend-confirm": async (el) => {
      const email = (el && el.dataset.arg) || (B.user && B.user.email);
      if (!email) return;
      if (el) el.disabled = true;
      try { await B.resendConfirm(email); toast(t("co.resent", { email }), "safe"); }
      catch (e) { toast(errText(e), "danger"); if (el) el.disabled = false; }
    },
    google: async () => {
      try { await B.signInWithGoogle(afterLogin || ""); }
      catch (e) { authMsg("warning", errText(e)); toast(errText(e), "warning"); }
    },
    signout: async () => { await B.signOut(); toast(t("signed_out")); go("home"); },
    "auth-tab": (el) => setAuthMode(el.dataset.arg),
    forgot: () => { $("#authForm").hidden = true; $("#resetForm").hidden = false; $("#resetEmail").value = $("#authEmail").value; html($("#resetMsg"), ""); $("#resetEmail").focus(); },
    "forgot-back": () => { $("#resetForm").hidden = true; $("#authForm").hidden = false; },
    eye: (el) => { const i = document.getElementById(el.dataset.arg); if (i) i.type = i.type === "password" ? "text" : "password"; },
    "toggle-pass": () => { const b = $("#passBox"); b.hidden = !b.hidden; if (!b.hidden) $("#newPass").focus(); },
  });
  Object.assign(forms, { auth: submitAuth, reset: submitReset, newpass: submitNewPass, pay: submitPay });
  Object.assign(hooks, { history: renderHistory, pricing: renderPricing, checkout: renderCheckout, account: renderAccount });

  function bind() {
    document.addEventListener("click", (e) => {
      const lang = e.target.closest("[data-lang]");
      if (lang) { I.setLang(lang.dataset.lang); return; }
      const el = e.target.closest("[data-action]");
      if (!el || el.disabled) return;
      const fn = actions[el.dataset.action];
      if (fn) { e.preventDefault(); fn(el, e); }
    });
    document.addEventListener("submit", (e) => {
      const fn = forms[e.target.dataset.form];
      if (fn) { e.preventDefault(); fn(e.target, e); }
    });
    $("#checkInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); actions.check(); }
    });
    $("#authPass").addEventListener("input", passMeter);
    window.addEventListener("hashchange", route);
    I.onChange(() => {
      updateChrome();
      setAuthMode(authMode);
      $$("[data-result]").forEach(renderState);
      document.title = "Qalqan — " + t(TITLES[current] || "nav." + current);
      rerender();
      loadGlobal();
    });
    B.on((type, data) => {
      if (type === "offline") { offline = true; updateChrome(); }
      if (type === "me" || type === "auth") { updateChrome(); if (ready) rerender(); }
      if (type === "auth" && ready) {
        toast(data ? t("signed_in", { email: data.email }) : t("signed_out"));
        if (data && afterLogin) { const n = afterLogin; afterLogin = null; go(n); }
        else if (data && current === "account" && !recovery) rerender();
      }
      if (type === "recovery") { recovery = true; go("account"); rerender(); }
      if (type === "history" && current === "history") renderHistory();
    });
  }

  // Ссылка, которой поделились из другого приложения (Web Share Target): ?text=…&url=…
  function handleShare() {
    const q = new URLSearchParams(location.search);
    const shared = [q.get("title"), q.get("text"), q.get("url")].filter(Boolean).join(" ").trim().slice(0, 6000);
    if (!shared) return "";
    history.replaceState(null, "", location.pathname + "#home");
    $("#checkInput").value = shared;
    show("home");
    return shared;
  }

  async function start() {
    I.apply();
    bind();
    setAuthMode("up");
    updateChrome();
    route();
    const shared = handleShare();
    const init = B.init();
    // Проверку из «Поделиться» запускаем после подключения к серверу (вошедшим — полная проверка), но не ждём дольше 3 с
    if (shared) Promise.race([init, new Promise((r) => setTimeout(r, 3000))]).then(() => runCheck(shared));
    await init;
    ready = true;
    let next = null;
    try { next = sessionStorage.getItem("fs_after_login"); if (next) sessionStorage.removeItem("fs_after_login"); } catch (e) { /* нет sessionStorage */ }
    if (B.user && next && PAGES.includes(next) && next !== current) go(next);
    updateChrome();
    rerender();
    loadGlobal();
    loadPlans().then(updateChrome).catch(() => {});
    // Кнопку «Войти через Google» показываем, только когда вход через Google включён в Supabase
    B.googleEnabled().then((on) => {
      document.querySelectorAll(".google-btn, #authForm .or").forEach((el) => { el.hidden = !on; });
    }).catch(() => {});
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  window.FSApp = {
    toast, go, runCheck, summary, lockCard, renderState, sizes, html, notice, spinner, errText,
    price: (code) => money((planOf(code) || FALLBACK_PLANS[1]).amount),
    reloadPlans: () => loadPlans(true).then(() => { updateChrome(); if (current === "pricing") renderPricing(); }),
    get currentPage() { return current; },
    action: (name, fn) => { actions[name] = fn; },
    form: (name, fn) => { forms[name] = fn; },
    page: (name, fn) => { hooks[name] = fn; },
    onPage: (fn) => pageListeners.push(fn),
  };
  document.addEventListener("DOMContentLoaded", start);
})();
