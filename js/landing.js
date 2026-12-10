/* Qalqan — главная страница.
   Тексты RU/EN (русские берутся из разметки, английские — здесь), примеры проверки,
   появление блоков при прокрутке и живые цифры из базы. Без внешних библиотек. */
(function () {
  "use strict";
  const I = window.FSI18n, CFG = window.FS_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── Тексты RU / EN ─────────────────────────────────────────────────────── */
  const EN = {
    "ld.meta_title": "Qalqan — check the link before you tap",
    "ld.skip": "Skip to content",
    "ld.nav_how": "How it works",
    "ld.nav_checks": "What we check",
    "ld.nav_pricing": "Pricing",
    "ld.nav_faq": "FAQ",
    "ld.login": "Sign in",
    "ld.open_app": "Open the app",
    "ld.open_short": "Open app",
    "ld.eyebrow": "9 online threat sources in one check",
    "ld.h1_a": "Check the link",
    "ld.h1_b": "before you tap",
    "ld.lead": "Qalqan tells you in seconds whether a link from an SMS, email or QR code is safe to open — and explains why. Free, no sign-up.",
    "ld.input_label": "Link or message text",
    "ld.input_ph": "Paste a link or SMS text",
    "ld.check": "Check",
    "ld.try": "Try:",
    "ld.ex_sms": "“Bank” SMS",
    "ld.ex_fake": "Fake Kaspi site",
    "ld.ex_test": "Test dangerous domain",
    "ld.trust1": "No sign-up",
    "ld.trust2": "SMS text is never stored",
    "ld.trust3": "Phone and computer",
    "ld.sc_label": "Message",
    "ld.sc_sms": "Kaspi Bank: your card has been <mark>blocked</mark> due to <mark>unusual activity</mark>. <mark>Confirm your details</mark> at <b>kaspi-bonus.xyz/verify</b> <mark>within 2 hours</mark>",
    "ld.sc_verdict": "This looks like a scam",
    "ld.sc_verdict_sub": "Do not open the link and never share codes",
    "ld.sc_risk": "Risk",
    "ld.sc_signs": "Scam signs in the text",
    "ld.sc_s1": "Asks to confirm your details",
    "ld.sc_s2": "Threatens to block your card",
    "ld.sc_s3": "Rushes you: “within 2 hours”",
    "ld.sc_s4": "Pretends to be a bank",
    "ld.sc_link": "Link in the message",
    "ld.sc_danger": "dangerous",
    "ld.sc_r1": "Imitates the Kaspi brand",
    "ld.sc_r2": "Risky .xyz domain zone",
    "ld.sc_r3": "Phishing words in the address",
    "ld.fc_title": "QR code from a parking lot",
    "ld.fc_text": "leads to <code>almaty-parking.pay24.top</code>",
    "ld.fc_badge": "check it",
    "ld.sc_caption": "Example of an SMS check result in the Qalqan app",
    "ld.sources_title": "Every link is checked against threat databases and network data",
    "ld.tr_kicker": "Why it matters",
    "ld.tr_title": "Three tricks people lose money to",
    "ld.tr_lead": "In 2025 Kazakhstan registered 28.9K internet fraud cases — almost one in four crimes.",
    "ld.tr_src": "Source: Finprom.kz, Legal Statistics Committee data",
    "ld.tr1_sms": "Your card has been blocked. Confirm your details urgently: <u>kaspi-bonus.xyz/verify</u>",
    "ld.tr1_badge": "Dangerous · 100/100",
    "ld.tr1_t": "An SMS “from the bank”",
    "ld.tr1_d": "Paste the whole message: Qalqan finds the link even without http and highlights pressure phrases — “urgent”, “card blocked”, “SMS code”.",
    "ld.tr2_badge": "Brand imitation",
    "ld.tr2_t": "A look-alike site",
    "ld.tr2_d": "We catch typos and swapped letters (kaspi with a Cyrillic “а”), look-alike domains of 30 brands — Kaspi, Halyk, eGov, Kazpost, OLX — and risky domain zones.",
    "ld.tr3_pay": "Parking payment · ₸500",
    "ld.tr3_badge": "Check before paying",
    "ld.tr3_t": "A QR code at a parking lot",
    "ld.tr3_d": "Scammers stick their own code over the real one. The Qalqan scanner shows where the QR really leads before you enter your card details.",
    "ld.how_kicker": "How it works",
    "ld.how_title": "Three steps to know whether it is safe to tap",
    "ld.s1_t": "Paste",
    "ld.s1_d": "A link, a whole SMS or a photo of a QR code. On a phone you can “Share” a message straight to Qalqan.",
    "ld.s2_t": "We check",
    "ld.s2_d": "16 phishing rules and 9 online sources run at the same time — without opening the link itself.",
    "ld.s3_t": "You decide",
    "ld.s3_d": "A 0–100 risk score, a plain-language explanation and a clear plan of what to do next.",
    "ld.ch_kicker": "What we check",
    "ld.ch_title": "16 checks for one second of your attention",
    "ld.ch_lead": "Rules spot an imitation instantly; online sources know the sites already caught in fraud.",
    "ld.ch_online": "Online sources",
    "ld.c1": "Whether the domain actually exists",
    "ld.c2_t": "Cloudflare filter",
    "ld.c2": "Whether the site is on malware and phishing lists",
    "ld.c3_t": "Quad9 filter",
    "ld.c3": "A second independent threat database",
    "ld.c4_t": "Domain age",
    "ld.c4": "RDAP registry: was the site registered yesterday?",
    "ld.c5_t": "Redirects",
    "ld.c5": "Where a short link really leads",
    "ld.c6": "Google's database of dangerous sites",
    "ld.c7": "The opinion of dozens of antivirus engines",
    "ld.c8": "Links to malicious files",
    "ld.c9_t": "Page content",
    "ld.c9": "Password and card forms, brand imitation, file downloads",
    "ld.ch_rules": "Detection rules",
    "ld.r1_t": "Brand imitation",
    "ld.r1": "Kaspi, Halyk, eGov, Kazpost, OLX and 25 more brands",
    "ld.r2_t": "Look-alike sites",
    "ld.r2": "Typos in the address: kaspl.kz instead of kaspi.kz",
    "ld.r3_t": "Swapped letters",
    "ld.r3": "Punycode and Cyrillic letters in a Latin address",
    "ld.r4_t": "Risky domain zones",
    "ld.r4": ".xyz, .top and other zones full of phishing",
    "ld.r5_t": "IP instead of a domain",
    "ld.r5": "Sites with no name, just a numeric address",
    "ld.r6_t": "Short links",
    "ld.r6": "bit.ly and other shorteners are expanded to the end",
    "ld.r7_t": "Scam phrases",
    "ld.r7": "“SMS code”, “card blocked”, “you have won”",
    "ld.f1": "checks in one",
    "ld.f2": "online threat sources",
    "ld.f3": "a clear risk score",
    "ld.f4": "formats: links, SMS and QR",
    "ld.live": "Live data: <b>{n}</b> checks, <b>{d}</b> dangerous found, <b>{u}</b> users",
    "ld.pv_kicker": "Privacy",
    "ld.pv_title": "Your data stays yours",
    "ld.pv_lead": "A service that protects you from scammers should not collect more than it needs. So we keep the minimum.",
    "ld.pv1_t": "We don't store SMS text",
    "ld.pv1_d": "History keeps only the link, the domain and the score — and only you can see them.",
    "ld.pv2_t": "Card numbers are hidden",
    "ld.pv2_d": "Card numbers are replaced with asterisks before a question goes to the AI assistant.",
    "ld.pv3_t": "Passwords are checked anonymously",
    "ld.pv3_d": "Only the first 5 characters of the hash go to the breach database — the password never leaves your device.",
    "ld.pv4_t": "Access is locked in the database",
    "ld.pv4_d": "Row Level Security: everyone sees only their own checks and receipts; limits are counted by the server.",
    "ld.pr_kicker": "Pricing",
    "ld.pr_title": "Pay for the amount of protection, not for features",
    "ld.pr_lead": "The main unit is full online checks per day against threat databases.",
    "ld.pb_sub": "free forever",
    "ld.per_day": "full checks per day",
    "ld.pb1": "Rule-based and basic online checks with no limits",
    "ld.pb2": "History and statistics in your account",
    "ld.pb3": "Works without installation",
    "ld.pb_btn": "Start for free",
    "ld.pp_popular": "Popular",
    "ld.per_month": "/ mo",
    "ld.pp_sub": "or ₸4,990 for 3 months — save 16%",
    "ld.pp1": "QR scanner: camera and photo",
    "ld.pp2": "AI assistant powered by Google Gemini",
    "ld.pp3": "Page content analysis",
    "ld.pp4": "First 3 days free",
    "ld.pp_btn": "Try free for 3 days",
    "ld.pc_name": "Business",
    "ld.pc_from": "from",
    "ld.per_year": "/ yr",
    "ld.pc_sub": "for companies",
    "ld.pc_metric": "Limits by contract",
    "ld.pc1": "Phishing protection for employees",
    "ld.pc2": "Many accounts and a shared admin panel",
    "ld.pc3": "Link monitoring and security reports",
    "ld.pc_btn": "Contact us",
    "ld.faq_kicker": "Questions and answers",
    "ld.faq_title": "The short version",
    "ld.q1": "Is Qalqan free?",
    "ld.a1": "Yes. Rule-based and basic online checks are unlimited and need no sign-up. After signing in you get 10 full checks a day against threat databases. Premium adds 300 checks a day, the QR scanner and the AI assistant.",
    "ld.q2": "Do you read or store my SMS?",
    "ld.a2": "No. The text is analysed but never stored: history keeps only the link, the domain and the final score.",
    "ld.q3": "How accurate is the check?",
    "ld.a3": "We check the link against 16 rules and 9 sources, but nobody can give a 100% guarantee: brand-new sites may not be in the databases yet. If in doubt, don't enter any data or share codes.",
    "ld.q4": "I have already opened the link. What now?",
    "ld.a4": "Block your card in your bank's app right away, change your passwords and call your bank. Report fraud: police — 102, KZ-CERT — 1400.",
    "ld.q5": "Do I need to install anything?",
    "ld.a5": "No, Qalqan works in the browser. On a phone you can add it to your home screen as an app and send suspicious SMS to it with “Share”.",
    "ld.cta_title": "In doubt? Check it",
    "ld.cta_sub": "It takes a few seconds and can save your money.",
    "ld.cta_btn": "Check a link",
    "ld.cta_login": "Sign in",
    "ld.foot_tag": "Checks links, SMS and QR codes for fraud.",
    "ld.foot_product": "Product",
    "ld.foot_check": "Link check",
    "ld.foot_qr": "QR scanner",
    "ld.foot_pricing": "Pricing",
    "ld.foot_account": "Account",
    "ld.foot_login": "Sign in",
    "ld.foot_signup": "Sign up",
    "ld.foot_help": "Help",
    "ld.foot_about": "About",
    "ld.foot_ai": "AI assistant",
    "ld.foot_cert": "KZ-CERT: 1400",
    "ld.copy": "© 2026 Qalqan · a student project at Narxoz University",
    "ld.foot_note": "The score is automatic and gives no 100% guarantee.",
  };
  // Строки, которых нет в разметке
  const RU_DYN = {
    "ld.live": "Живые данные: проверок — <b>{n}</b>, опасных найдено — <b>{d}</b>, пользователей — <b>{u}</b>",
  };

  function harvest() {
    const ru = {};
    const put = (k, v) => { if (k && k.startsWith("ld.") && !(k in ru)) ru[k] = v; };
    $$("[data-i18n]").forEach((el) => put(el.dataset.i18n, el.textContent.trim()));
    $$("[data-i18n-html]").forEach((el) => put(el.dataset.i18nHtml, el.innerHTML.trim()));
    $$("[data-i18n-ph]").forEach((el) => put(el.dataset.i18nPh, el.getAttribute("placeholder") || ""));
    $$("[data-i18n-aria]").forEach((el) => put(el.dataset.i18nAria, el.getAttribute("aria-label") || ""));
    return ru;
  }
  if (I) {
    I.extend({ ru: Object.assign(harvest(), RU_DYN), en: EN });
    I.apply();
    $$("[data-lang]").forEach((b) => b.addEventListener("click", () => I.setLang(b.dataset.lang)));
    I.onChange(() => renderLive());
  }

  /* ── Примеры: подставляем текст и открываем проверку в приложении ────────── */
  const EXAMPLES = {
    ru: {
      sms: "Kaspi Bank: ваша карта заблокирована из-за подозрительной операции. Срочно подтвердите данные по ссылке kaspi-bonus.xyz/verify в течение 2 часов, иначе средства будут списаны.",
      fake: "https://kaspi-kz.secure-login.top/auth?bonus=1",
      test: "phishing.testcategory.com",
    },
    en: {
      sms: "Kaspi Bank: your card has been blocked due to unusual activity. Confirm your details at kaspi-bonus.xyz/verify within 2 hours or your funds will be debited.",
      fake: "https://kaspi-kz.secure-login.top/auth?bonus=1",
      test: "phishing.testcategory.com",
    },
  };
  const form = $("#checkbar"), input = $("#heroInput");
  $$("[data-example]").forEach((a) => a.addEventListener("click", (e) => {
    if (!form || !input) return;
    e.preventDefault();
    const set = EXAMPLES[I && I.lang === "en" ? "en" : "ru"];
    input.value = set[a.dataset.example] || "";
    form.submit();
  }));
  if (form && input) form.addEventListener("submit", (e) => {
    if (!input.value.trim()) { e.preventDefault(); input.focus(); }
  });

  /* ── Шапка: тонкая линия после прокрутки ─────────────────────────────────── */
  const nav = $("#nav");
  const onScroll = () => { if (nav) nav.classList.toggle("scrolled", window.scrollY > 8); };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ── Появление блоков при прокрутке ───────────────────────────────────────── */
  const items = $$(".reveal");
  if (!REDUCED && "IntersectionObserver" in window && items.length) {
    document.documentElement.classList.add("reveal-on");
    // соседние блоки появляются по очереди
    items.forEach((el) => {
      const sibs = Array.from(el.parentElement.children).filter((c) => c.classList.contains("reveal"));
      const i = sibs.indexOf(el);
      if (i > 0) el.style.transitionDelay = Math.min(i, 4) * 80 + "ms";
    });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add("in");
        io.unobserve(en.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    items.forEach((el) => io.observe(el));
  }

  /* ── Живые цифры из базы (публичная статистика без личных данных) ────────── */
  let live = null;
  async function loadStats() {
    const url = String(CFG.SUPABASE_URL || "").replace(/\/+$/, ""), key = CFG.SUPABASE_ANON_KEY;
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !key) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(url + "/rest/v1/rpc/fs_public_stats", {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: "{}",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: ctl.signal,
      });
      if (!r.ok) return null;
      const d = await r.json();
      const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : null);
      const s = { checks: n(d && d.checks_total), danger: n(d && d.danger_total), users: n(d && d.users) };
      return s.checks == null || s.danger == null || s.users == null ? null : s;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  function renderLive() {
    const el = $("#factsLive");
    if (!el || !live || !live.checks || !I) return; // пока проверок нет — строку не показываем
    el.innerHTML = I.t("ld.live", { n: I.fmtNum(live.checks), d: I.fmtNum(live.danger), u: I.fmtNum(live.users) });
    el.hidden = false;
  }
  loadStats().then((s) => { live = s; renderLive(); });
})();
