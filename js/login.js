/* Qalqan — страница входа: фон с частицами, показ пароля, вход и сброс пароля через Supabase.
   После входа открывается приложение (app.html) на нужной странице (?next=pricing и т. п.). */
(function () {
  "use strict";

  // Ссылки из писем (подтверждение почты, сброс пароля) обрабатывает приложение
  if (/(^#|&)(access_token|refresh_token|error_description|error_code)=/.test(location.hash)) {
    location.replace("app.html" + location.search + location.hash);
    return;
  }

  const I = window.FSI18n, B = window.FSBackend;
  const $ = (id) => document.getElementById(id);
  const PAGES = ["home", "qr", "history", "pricing", "checkout", "account", "assistant", "admin", "about"];

  /* ---------- Тексты: русские берём из разметки, английские — здесь ---------- */
  function harvest() {
    const ru = {};
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.dataset.i18n;
      if (k.startsWith("lg.") && !(k in ru)) ru[k] = el.textContent.trim();
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => { ru[el.dataset.i18nPh] = el.getAttribute("placeholder") || ""; });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => { if (!(el.dataset.i18nAria in ru)) ru[el.dataset.i18nAria] = el.getAttribute("aria-label") || ""; });
    return ru;
  }
  const RU_DYN = {
    "lg.hide_pass": "Скрыть пароль",
    "lg.need_email": "Введите корректный email.",
    "lg.need_pass": "Введите пароль.",
    "lg.resent": "Письмо отправлено на {email}. Откройте его и нажмите ссылку.",
    "lg.reset_need_email": "Введите email выше — и мы пришлём ссылку для смены пароля.",
    "lg.demo": "Демо-режим: сервер не подключён, вход не нужен. Открываем приложение…",
    "lg.already": "Вы уже вошли — открываем приложение…",
  };
  const EN = {
    "lg.title": "Qalqan — Sign in",
    "lg.or": "or",
    "lg.google": "Continue with Google",
    "lg.resend": "Resend the confirmation email",
    "lg.resent": "Email sent to {email}. Open it and click the link.",
    "lg.runner": "Check before you click",
    "lg.header": "SIGN IN",
    "lg.home": "Qalqan — home page",
    "lg.subtitle": "Link, SMS and QR checks",
    "lg.mini": "Protection from online fraud",
    "lg.email_label": "Email",
    "lg.email_ph": "Enter your email",
    "lg.pass_label": "Password",
    "lg.pass_ph": "Enter your password",
    "lg.show_pass": "Show password",
    "lg.hide_pass": "Hide password",
    "lg.forgot": "Forgot your password?",
    "lg.btn": "Sign in",
    "lg.no_account": "No account yet?",
    "lg.signup": "Sign up",
    "lg.footer": "© 2026 Qalqan. All rights reserved.",
    "lg.help": "Help",
    "lg.need_email": "Enter a valid email.",
    "lg.need_pass": "Enter your password.",
    "lg.reset_need_email": "Enter your email above and we will send you a password reset link.",
    "lg.demo": "Demo mode: no server is connected, so no sign-in is needed. Opening the app…",
    "lg.already": "You are already signed in — opening the app…",
  };
  I.extend({ ru: Object.assign(harvest(), RU_DYN), en: EN });
  I.apply();

  /* ---------- Куда вернуться после входа ---------- */
  const next = new URLSearchParams(location.search).get("next");
  const target = "app.html#" + (next && PAGES.includes(next) && next !== "account" ? next : "home");

  /* ---------- Сообщения в карточке ---------- */
  const box = $("loginMsg");
  function say(text, ok) {
    box.textContent = text;
    box.classList.toggle("ok", !!ok);
    box.hidden = !text;
  }
  const errText = (e) => (e && e.key && I.has(e.key) ? I.t(e.key, e.extra || undefined) : I.t("common.error"));
  const validEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);

  /* ---------- Показать / скрыть пароль ---------- */
  const pass = $("password"), eye = $("eyeBtn");
  eye.addEventListener("click", () => {
    const show = pass.type === "password";
    pass.type = show ? "text" : "password";
    eye.setAttribute("aria-pressed", String(show));
    eye.setAttribute("aria-label", I.t(show ? "lg.hide_pass" : "lg.show_pass"));
  });

  /* ---------- Вход ---------- */
  const form = $("loginForm"), email = $("username"), btn = $("loginBtn");
  let busy = false;
  const ready = B.init().catch(() => {});

  ready.then(() => {
    if (B.mode !== "cloud") return;
    if (B.user) { say(I.t("lg.already"), true); location.replace(target); }
  });

  const resendBtn = $("resendBtn"), googleBtn = $("googleBtn");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    resendBtn.hidden = true;
    const mail = email.value.trim().toLowerCase();
    if (B.mode !== "cloud") { say(I.t("lg.demo"), true); setTimeout(() => location.assign(target), 900); return; }
    if (!validEmail(mail)) { say(I.t("lg.need_email")); email.focus(); return; }
    if (!pass.value) { say(I.t("lg.need_pass")); pass.focus(); return; }
    busy = true;
    btn.disabled = true;
    say("");
    try {
      await ready;
      await B.signIn(mail, pass.value);
      location.replace(target);
    } catch (err) {
      say(errText(err));
      resendBtn.hidden = !(err && err.key === "err.not_confirmed");
      pass.select();
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });

  /* ---------- Письмо с подтверждением почты ещё раз ---------- */
  resendBtn.addEventListener("click", async () => {
    const mail = email.value.trim().toLowerCase();
    if (!validEmail(mail)) { say(I.t("lg.need_email")); email.focus(); return; }
    resendBtn.disabled = true;
    try {
      await ready;
      await B.resendConfirm(mail);
      say(I.t("lg.resent", { email: mail }), true);
      resendBtn.hidden = true;
    } catch (err) {
      say(errText(err));
    } finally {
      resendBtn.disabled = false;
    }
  });

  /* ---------- Вход через Google: Google подтверждает, что почта настоящая ---------- */
  // Кнопка появляется, только когда вход через Google включён в Supabase
  if (B.mode === "cloud") ready.then(() => B.googleEnabled()).then((on) => {
    googleBtn.hidden = !on;
    document.querySelector(".login-or").hidden = !on;
  }).catch(() => {});
  googleBtn.addEventListener("click", async () => {
    if (B.mode !== "cloud") { say(I.t("acc.server_off")); return; }
    googleBtn.disabled = true;
    try {
      await ready;
      await B.signInWithGoogle(next && PAGES.includes(next) && next !== "account" ? next : "");
    } catch (err) {
      say(errText(err));
      googleBtn.disabled = false;
    }
  });

  /* ---------- Забыли пароль: письмо со ссылкой на введённую почту ---------- */
  $("forgotLink").addEventListener("click", async (e) => {
    e.preventDefault();
    if (B.mode !== "cloud") { say(I.t("acc.server_off")); return; }
    const mail = email.value.trim().toLowerCase();
    if (!validEmail(mail)) { say(I.t("lg.reset_need_email")); email.focus(); return; }
    try {
      await ready;
      await B.resetPassword(mail);
      say(I.t("acc.reset_sent", { email: mail }), true);
    } catch (err) {
      say(errText(err));
    }
  });

  /* ---------- Фон: частицы, соединённые тонкими линиями ---------- */
  (function () {
    const canvas = $("login-particles");
    if (!canvas) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0;

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
    }

    window.addEventListener("resize", resize, { passive: true });
    resize();

    const TAU = Math.PI * 2;
    const rand = (a, b) => a + Math.random() * (b - a);
    const count = Math.max(100, Math.min(260, Math.round(W * H * 0.00013)));
    const ps = [];

    for (let i = 0; i < count; i++) {
      ps.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: rand(.35, 1.5),
        vx: rand(-.06, .06),
        vy: rand(-.22, -.045),
        baseO: rand(.035, .13),
        maxO: rand(.16, .42),
        phase: Math.random() * TAU,
        speed: rand(.003, .01),
        bright: Math.random() < .055,
      });
    }

    const LINK = 120;
    const LINK2 = LINK * LINK;
    let running = true;
    document.addEventListener("visibilitychange", () => {
      running = !document.hidden;
      if (running) requestAnimationFrame(draw);
    });

    function draw() {
      if (!running) return;
      ctx.clearRect(0, 0, W, H);

      ctx.lineWidth = .55;
      ctx.strokeStyle = "rgba(47,163,127,.075)";
      ctx.beginPath();

      for (let i = 0; i < ps.length; i++) {
        const a = ps[i];
        for (let j = i + 1; j < ps.length; j++) {
          const b = ps[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          if (dx * dx + dy * dy < LINK2) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
      }

      ctx.stroke();

      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];

        p.x += p.vx;
        p.y += p.vy;

        if (p.y < -2) { p.y = H + 2; p.x = Math.random() * W; }
        if (p.y > H + 2) { p.y = -2; p.x = Math.random() * W; }
        if (p.x < -2) p.x = W + 2;
        if (p.x > W + 2) p.x = -2;

        p.phase += p.speed;

        const t = (Math.sin(p.phase) + 1) * .5;
        const o = p.baseO + (p.maxO - p.baseO) * t;

        if (p.bright) {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 6);
          g.addColorStop(0, "rgba(47,163,127," + (o * .5) + ")");
          g.addColorStop(1, "rgba(47,163,127,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 6, 0, TAU);
          ctx.fill();
        }

        ctx.fillStyle = "rgba(47,163,127," + o + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
      }

      requestAnimationFrame(draw);
    }

    requestAnimationFrame(draw);
  })();

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
